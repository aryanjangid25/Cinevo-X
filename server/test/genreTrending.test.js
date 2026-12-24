// The allocation test always runs; the API tests need a real MongoDB (TEST_MONGODB_URI).
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { User, WatchHistory, Watchlist } from '../src/models/index.js'
import { signSessionToken } from '../src/services/auth.js'
import { allocate } from '../src/services/genreTrending.js'
import { startMockTmdb } from './mockTmdb.js'

const URI = process.env.TEST_MONGODB_URI

describe('row allocation', () => {
  it('never repeats a title and shares overlapping ones in turns', () => {
    const m = (...ids) => ids.map((id) => ({ id }))
    const rows = allocate([m(1, 2, 3, 4), m(1, 2, 3, 4), []])
    assert.deepEqual(rows.map((r) => r.map((x) => x.id)), [[1, 3], [2, 4], []])
  })
})

describe('GET /api/recommendations/trending-genres', { skip: URI ? false : 'TEST_MONGODB_URI is not set' }, () => {
  let mock, server, base, cfg
  let n = 0
  const newUser = (favouriteGenres = []) => User.create({ name: `T ${++n}`, email: `t${n}@trend.test`, avatar: 'violet', favouriteGenres })
  const get = async (user, query = '') => {
    const headers = user ? { authorization: `Bearer ${signSessionToken(user, cfg)}` } : {}
    const res = await fetch(`${base}${query}`, { headers })
    return { status: res.status, body: await res.json(), res }
  }
  const ids = (body) => body.rows.flatMap((r) => r.results.map((m) => m.id))

  before(async () => {
    mock = await startMockTmdb()
    cfg = loadConfig({
      TMDB_BASE_URL: mock.url, TMDB_READ_ACCESS_TOKEN: 'test-token', CLIENT_ORIGIN: 'http://app.test', MONGODB_URI: URI,
      MONGODB_DB_NAME: `cineverse_trend_${Date.now()}`, JWT_SECRET: 'trend-secret-'.repeat(4), RATE_LIMIT_PER_MINUTE: '10000',
    })
    await connectDb(cfg)
    server = await new Promise((r) => { const s = createApp(cfg).listen(0, () => r(s)) })
    base = `http://127.0.0.1:${server.address().port}/api/recommendations/trending-genres`
  })
  after(async () => {
    server?.close()
    await mongoose.connection.dropDatabase()
    await disconnectDb()
    await mock?.close()
  })

  it('requires sign-in and validates input', async () => {
    assert.equal((await get()).status, 401)
    const u = await newUser()
    assert.equal((await get(u, '?page=9')).status, 400)
    assert.equal((await get(u, '?genre=abc')).status, 400)
  })
  it('gives a new user fallback rows without repeats', async () => {
    const { body, res } = await get(await newUser())
    assert.equal(body.personalized, false)
    assert.equal(body.rows.length, 3)
    assert.equal(new Set(ids(body)).size, ids(body).length)
    assert.equal(res.headers.get('cache-control'), 'private, no-store')
  })
  it('gives every chosen favourite its own row, even when activity points elsewhere', async () => {
    const u = await newUser([35, 18, 27, 878])
    await WatchHistory.create({ user: u._id, tmdbId: 999_001, title: 'Seen', genres: [{ tmdbId: 28, name: 'Action' }], completed: true, positionSeconds: 100, durationSeconds: 100 })
    const shown = (await get(u)).body.rows.map((r) => r.genre.id)
    assert.ok(shown.every((id) => [35, 18, 27, 878].includes(id)))
    assert.equal((await get(u, '?genre=878')).body.rows[0].genre.id, 878)
  })
  it('follows each user’s favourites, hides watched titles and pages without repeats', async () => {
    const [action, comedy] = [await newUser([28]), await newUser([35])]
    const first = (await get(action)).body
    assert.equal(first.rows[0].genre.id, 28)
    assert.equal((await get(comedy)).body.rows[0].genre.id, 35)
    const watched = first.rows[0].results[0].id
    await WatchHistory.create({ user: action._id, tmdbId: watched, title: 'Seen', genres: [{ tmdbId: 28, name: 'Action' }], completed: true, positionSeconds: 100, durationSeconds: 100 })
    const saved = first.rows[0].results[1].id
    await Watchlist.create({ user: action._id, tmdbId: saved, title: 'Saved', genres: [{ tmdbId: 28, name: 'Action' }] })
    const after = (await get(action)).body
    assert.ok(!ids(after).includes(watched) && !ids(after).includes(saved))
    const next = (await get(action, '?genre=28&page=2')).body
    assert.ok(next.rows[0].results.length > 0)
    assert.ok(next.rows[0].results.every((m) => !ids(after).includes(m.id)))
  })
})
