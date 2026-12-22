// Phase 5 integration tests: My List, Continue Watching / history, reviews and recommendations.
// Needs a real MongoDB (TEST_MONGODB_URI) like db.test.js; uses the mock TMDB server.
//
// Mock movie i has id 1000+i and genres [G[i%5], G[(i+1)%5]] with G = Action, Comedy, Drama, Sci-Fi, Horror, e.g.
//   1001 Comedy+Drama, 1002 Drama+SciFi, 1003 SciFi+Horror, 1004 Horror+Action, 1005 Action+Comedy, 1006 Comedy+Drama.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { Review, User, WatchHistory, Watchlist } from '../src/models/index.js'
import { signSessionToken } from '../src/services/auth.js'
import { startMockTmdb } from './mockTmdb.js'

const URI = process.env.TEST_MONGODB_URI
const skip = URI ? false : 'TEST_MONGODB_URI is not set - skipping database tests'

let mock, server, base, cfg
let n = 0
const newUser = (extra = {}) => User.create({ name: `Person ${++n}`, email: `p${n}@phase5.test`, avatar: 'violet', ...extra })

async function call(method, path, { as, body, raw } = {}) {
  const headers = {}
  if (as) headers.authorization = `Bearer ${signSessionToken(as, cfg)}`
  if (body !== undefined || raw !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${base}${path}`, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null, res }
}
const get = (p, o) => call('GET', p, o)
const post = (p, body, o) => call('POST', p, { ...o, body })
const put = (p, body, o) => call('PUT', p, { ...o, body })
const patch = (p, body, o) => call('PATCH', p, { ...o, body })
const del = (p, o) => call('DELETE', p, o)
const allIds = (rec) => rec.sections.flatMap((s) => s.results.map((m) => m.id))

describe('Phase 5: personalisation', { skip }, () => {
  before(async () => {
    mock = await startMockTmdb()
    cfg = loadConfig({
      TMDB_BASE_URL: mock.url, TMDB_READ_ACCESS_TOKEN: 'test-token', CLIENT_ORIGIN: 'http://app.test', MONGODB_URI: URI,
      MONGODB_DB_NAME: `cineverse_p5_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      JWT_SECRET: 'phase5-secret-'.repeat(4), BCRYPT_ROUNDS: '4', RATE_LIMIT_PER_MINUTE: '10000', WRITE_RATE_LIMIT_PER_MINUTE: '10000',
    })
    await connectDb(cfg)
    server = await new Promise((resolve) => { const s = createApp(cfg).listen(0, () => resolve(s)) })
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => {
    server?.close()
    await mongoose.connection.dropDatabase()
    await disconnectDb()
    await mock?.close()
  })

  describe('My List (MongoDB)', () => {
    it('stores a full snapshot so the list renders without TMDB and recommendations know the genres', async () => {
      const u = await newUser()
      const added = await post('/api/watchlist', { tmdbId: 1001 }, { as: u })
      assert.equal(added.status, 201)
      assert.equal(added.body.title, 'Mock Movie 1')
      assert.match(added.body.overview, /Synthetic overview/)
      assert.match(added.body.releaseDate, /^\d{4}-\d{2}-\d{2}$/)
      assert.equal(typeof added.body.voteCount, 'number')
      assert.deepEqual(added.body.genres, [{ tmdbId: 35, name: 'Comedy' }, { tmdbId: 18, name: 'Drama' }], 'plain genre objects: no stray ids')
      assert.equal(added.body.user, undefined, 'the owner id is not echoed')
      const stored = await Watchlist.findOne({ user: u._id, tmdbId: 1001 }).lean()
      assert.equal(stored.genres.length, 2)
    })

    it('persists across "sessions": a new request from the same user sees the same list', async () => {
      const u = await newUser()
      await post('/api/watchlist', { tmdbId: 1002 }, { as: u })
      await post('/api/watchlist', { tmdbId: 1003 }, { as: u })
      const again = await get('/api/watchlist', { as: u })
      assert.deepEqual(again.body.results.map((i) => i.tmdbId), [1003, 1002], 'newest first')
      assert.deepEqual((await get('/api/watchlist/ids', { as: u })).body.tmdbIds.sort(), [1002, 1003])
    })

    it('keeps every user\'s list private', async () => {
      const a = await newUser(); const b = await newUser()
      await post('/api/watchlist', { tmdbId: 1004 }, { as: a })
      assert.equal((await get('/api/watchlist', { as: b })).body.total, 0)
      assert.equal((await del('/api/watchlist/1004', { as: b })).status, 404, 'cannot remove someone else\'s entry')
      assert.equal((await get('/api/watchlist', { as: a })).body.total, 1)
    })

    describe('import of the old browser-only list', () => {
      it('imports ids, keeps their order (newest first) and skips unknown movies', async () => {
        const u = await newUser()
        const res = await post('/api/watchlist/import', { tmdbIds: [1011, 1, 1012, 1013] }, { as: u })
        assert.equal(res.status, 200)
        assert.deepEqual(res.body, { added: 3, alreadySaved: 0, skipped: 1 })
        const list = (await get('/api/watchlist', { as: u })).body.results
        assert.deepEqual(list.map((i) => i.tmdbId), [1011, 1012, 1013], 'first id given stays the newest')
      })

      it('is idempotent and never duplicates or drops existing entries', async () => {
        const u = await newUser()
        await post('/api/watchlist', { tmdbId: 1021 }, { as: u })
        const first = await post('/api/watchlist/import', { tmdbIds: [1021, 1022, 1022] }, { as: u })
        assert.deepEqual(first.body, { added: 1, alreadySaved: 1, skipped: 0 }, 'duplicates inside the request count once')
        const second = await post('/api/watchlist/import', { tmdbIds: [1021, 1022] }, { as: u })
        assert.deepEqual(second.body, { added: 0, alreadySaved: 2, skipped: 0 })
        assert.equal((await get('/api/watchlist', { as: u })).body.total, 2)
      })

      it('validates input and requires sign-in', async () => {
        const u = await newUser()
        assert.equal((await post('/api/watchlist/import', { tmdbIds: [1011] })).status, 401)
        for (const tmdbIds of [[], 'x', null, [0], ['abc'], [1.5], [{ $ne: 1 }], Array.from({ length: 51 }, (_, i) => 1001 + i)]) {
          assert.equal((await post('/api/watchlist/import', { tmdbIds }, { as: u })).status, 400, JSON.stringify(tmdbIds).slice(0, 40))
        }
        assert.equal((await post('/api/watchlist/import', {}, { as: u })).status, 400)
      })

      it('imports into the caller\'s list only', async () => {
        const a = await newUser(); const b = await newUser()
        await post('/api/watchlist/import', { tmdbIds: [1031] }, { as: a })
        assert.equal((await get('/api/watchlist', { as: b })).body.total, 0)
      })
    })
  })

  describe('Continue Watching & history', () => {
    it('saves position and duration, resumes from them, and updates in place', async () => {
      const u = await newUser()
      const first = await put('/api/history/1041', { positionSeconds: 300, durationSeconds: 7200 }, { as: u })
      assert.equal(first.status, 200)
      assert.equal(first.body.completed, false)
      assert.deepEqual(first.body.genres, [{ tmdbId: 35, name: 'Comedy' }, { tmdbId: 18, name: 'Drama' }], 'genres snapshot stored for recommendations')
      await put('/api/history/1041', { positionSeconds: 900, durationSeconds: 7200 }, { as: u })
      const resume = (await get('/api/history/1041', { as: u })).body
      assert.equal(resume.positionSeconds, 900)
      assert.equal(resume.durationSeconds, 7200)
      assert.equal((await get('/api/history', { as: u })).body.total, 1, 'one entry per movie, not one per save')
    })

    it('lists in-progress movies most recently watched first, and drops finished ones', async () => {
      const u = await newUser()
      await put('/api/history/1042', { positionSeconds: 100, durationSeconds: 5000 }, { as: u })
      await put('/api/history/1043', { positionSeconds: 100, durationSeconds: 5000 }, { as: u })
      await put('/api/history/1044', { positionSeconds: 4900, durationSeconds: 5000 }, { as: u })
      const cont = (await get('/api/history?inProgress=true', { as: u })).body
      assert.deepEqual(cont.results.map((e) => e.tmdbId), [1043, 1042], 'finished 1044 is not "continue watching"')
      await put('/api/history/1042', { positionSeconds: 200, durationSeconds: 5000 }, { as: u })
      assert.deepEqual((await get('/api/history?inProgress=true', { as: u })).body.results.map((e) => e.tmdbId), [1042, 1043], 'watching again moves it to the front')
      const all = (await get('/api/history', { as: u })).body
      assert.equal(all.total, 3, 'history keeps finished movies too')
      assert.ok(all.results.every((e) => !Number.isNaN(Date.parse(e.lastWatchedAt))), 'last watched date is recorded')
    })

    it('treats 95% as finished and un-finishes a movie that is started again', async () => {
      const u = await newUser()
      assert.equal((await put('/api/history/1045', { positionSeconds: 9499, durationSeconds: 10000 }, { as: u })).body.completed, false)
      assert.equal((await put('/api/history/1045', { positionSeconds: 9500, durationSeconds: 10000 }, { as: u })).body.completed, true)
      const again = await put('/api/history/1045', { positionSeconds: 60, durationSeconds: 10000 }, { as: u })
      assert.equal(again.body.completed, false)
      assert.equal((await get('/api/history?inProgress=true', { as: u })).body.total, 1)
    })

    it('removes one entry or everything, only for the caller', async () => {
      const a = await newUser(); const b = await newUser()
      for (const id of [1046, 1047]) await put(`/api/history/${id}`, { positionSeconds: 10, durationSeconds: 100 }, { as: a })
      await put('/api/history/1046', { positionSeconds: 10, durationSeconds: 100 }, { as: b })
      assert.equal((await del('/api/history/1046', { as: a })).status, 204)
      assert.equal((await get('/api/history/1046', { as: a })).status, 404)
      assert.equal((await get('/api/history/1046', { as: b })).status, 200, 'b\'s entry for the same movie is untouched')
      assert.equal((await del('/api/history', { as: a })).status, 204)
      assert.equal((await get('/api/history', { as: a })).body.total, 0)
      assert.equal((await get('/api/history', { as: b })).body.total, 1)
    })

    it('rejects impossible progress values', async () => {
      const u = await newUser()
      for (const body of [
        { positionSeconds: 10 }, { durationSeconds: 100 }, { positionSeconds: 101, durationSeconds: 100 }, { positionSeconds: -1, durationSeconds: 100 },
        { positionSeconds: 'x', durationSeconds: 100 }, { positionSeconds: 0, durationSeconds: 0 }, { positionSeconds: 0, durationSeconds: 90_000 },
        { positionSeconds: { $gt: 0 }, durationSeconds: 100 }, { positionSeconds: null, durationSeconds: 100 },
      ]) {
        assert.equal((await put('/api/history/1048', body, { as: u })).status, 400, JSON.stringify(body))
      }
      assert.equal((await get('/api/history', { as: u })).body.total, 0, 'nothing was saved by the rejected requests')
    })
  })

  describe('reviews', () => {
    it('shows the author\'s name and avatar preset but never their e-mail or id details', async () => {
      const u = await newUser({ name: 'Reviewer One', avatar: 'teal' })
      await post('/api/reviews', { tmdbId: 1051, rating: 5, body: 'Loved it.' }, { as: u })
      const { body } = await get('/api/reviews/movie/1051')
      assert.deepEqual(Object.keys(body.results[0].user).sort(), ['avatar', 'id', 'name'])
      assert.equal(body.results[0].user.avatar, 'teal')
      assert.ok(!JSON.stringify(body).includes('@phase5.test'), 'no e-mail anywhere in the public response')
    })

    it('tells a signed-in caller which review is theirs (and only theirs)', async () => {
      const a = await newUser(); const b = await newUser()
      await post('/api/reviews', { tmdbId: 1052, rating: 4, body: 'A says' }, { as: a })
      await post('/api/reviews', { tmdbId: 1052, rating: 2, body: 'B says' }, { as: b })
      assert.equal((await get('/api/reviews/movie/1052')).body.mine, null, 'guests have none')
      assert.equal((await get('/api/reviews/movie/1052', { as: a })).body.mine.body, 'A says')
      assert.equal((await get('/api/reviews/movie/1052', { as: b })).body.mine.rating, 2)
      const c = await newUser()
      assert.equal((await get('/api/reviews/movie/1052', { as: c })).body.mine, null)
    })

    it('averages ratings and pages through reviews newest first', async () => {
      const people = await Promise.all([newUser(), newUser(), newUser()])
      for (const [i, p] of people.entries()) await post('/api/reviews', { tmdbId: 1053, rating: [5, 4, 3][i], body: `r${i}` }, { as: p })
      const page1 = (await get('/api/reviews/movie/1053?limit=2')).body
      assert.deepEqual(page1.summary, { average: 4, count: 3 })
      assert.deepEqual(page1.results.map((r) => r.body), ['r2', 'r1'])
      assert.equal(page1.totalPages, 2)
      assert.deepEqual((await get('/api/reviews/movie/1053?limit=2&page=2')).body.results.map((r) => r.body), ['r0'])
    })

    it('accepts a rating without text, and cleans control characters from text', async () => {
      const a = await newUser(); const b = await newUser()
      const bare = await post('/api/reviews', { tmdbId: 1054, rating: 3 }, { as: a })
      assert.equal(bare.status, 201)
      assert.equal(bare.body.body, '')
      const dirty = await post('/api/reviews', { tmdbId: 1054, rating: 3, body: 'Line one\r\n\r\n\r\n\r\nLine\u0000 two\u0007' }, { as: b })
      assert.equal(dirty.body.body, 'Line one\n\nLine two')
    })

    it('stores markup as inert text (the UI renders it escaped)', async () => {
      const u = await newUser()
      const res = await post('/api/reviews', { tmdbId: 1055, rating: 1, body: '<img src=x onerror=alert(1)>' }, { as: u })
      assert.equal(res.status, 201)
      assert.equal(res.body.body, '<img src=x onerror=alert(1)>', 'kept verbatim: escaping is the renderer\'s job, double-encoding would corrupt text')
    })

    it('blocks guests, suspended users and other people\'s reviews', async () => {
      const a = await newUser(); const b = await newUser(); const ghost = await newUser({ status: 'suspended' })
      assert.equal((await post('/api/reviews', { tmdbId: 1056, rating: 3 })).status, 401)
      assert.equal((await post('/api/reviews', { tmdbId: 1056, rating: 3 }, { as: ghost })).status, 401)
      const mine = (await post('/api/reviews', { tmdbId: 1056, rating: 3 }, { as: a })).body
      assert.equal((await patch(`/api/reviews/${mine.id}`, { rating: 1 }, { as: b })).status, 403)
      assert.equal((await patch(`/api/reviews/${mine.id}`, { rating: 1 })).status, 401)
      assert.equal((await del(`/api/reviews/${mine.id}`, { as: b })).status, 403)
      assert.equal(await Review.countDocuments({ tmdbId: 1056 }), 1)
      assert.equal((await patch(`/api/reviews/${mine.id}`, { rating: 5, body: 'Better on rewatch' }, { as: a })).body.rating, 5)
      assert.equal((await del(`/api/reviews/${mine.id}`, { as: a })).status, 204)
      assert.equal((await get('/api/reviews/movie/1056', { as: a })).body.mine, null, 'deleted review is gone for its author')
    })

    it('a person can review again after deleting, but only once at a time', async () => {
      const a = await newUser()
      const first = (await post('/api/reviews', { tmdbId: 1057, rating: 2 }, { as: a })).body
      assert.equal((await post('/api/reviews', { tmdbId: 1057, rating: 4 }, { as: a })).status, 409)
      await del(`/api/reviews/${first.id}`, { as: a })
      assert.equal((await post('/api/reviews', { tmdbId: 1057, rating: 4 }, { as: a })).status, 201)
    })
  })

  describe('recommendations', () => {
    it('requires sign-in and is never cached', async () => {
      assert.equal((await get('/api/recommendations')).status, 401)
      const u = await newUser()
      const res = await get('/api/recommendations', { as: u })
      assert.match(res.res.headers.get('cache-control'), /no-store/)
    })

    it('gives a brand-new user trending titles and says they are not personalised', async () => {
      const u = await newUser()
      const { body } = await get('/api/recommendations', { as: u })
      assert.equal(body.personalized, false)
      assert.equal(body.basis, 'trending')
      assert.deepEqual(body.genres, [])
      assert.deepEqual(body.sections.map((s) => s.id), ['made-for-you'])
      assert.equal(body.sections[0].results.length, 20)
      assert.equal(body.sections[0].results[0].id, 1001, 'TMDB trending order is kept')
      assert.ok(body.sections[0].results.every((m) => m.reason === 'Trending this week'))
    })

    it('uses onboarding favourite genres before there is any activity', async () => {
      const u = await newUser()
      const saved = await patch('/api/users/me', { favouriteGenres: [27] }, { as: u })
      assert.equal(saved.status, 200)
      assert.deepEqual(saved.body.user.favouriteGenres, [27])
      const { body } = await get('/api/recommendations', { as: await User.findById(u._id) })
      assert.equal(body.basis, 'preferences')
      assert.equal(body.personalized, true)
      assert.deepEqual(body.favouriteGenres, [{ id: 27, name: 'Horror' }])
      const [main] = body.sections
      const horror = main.results.filter((m) => m.genres.some((g) => g.id === 27))
      assert.ok(horror.length >= 10)
      assert.deepEqual(main.results.slice(0, horror.length).map((m) => m.id), horror.map((m) => m.id), 'matches rank above filler')
      assert.equal(main.results[0].reason, 'Based on your favourite genres: Horror')
    })

    it('validates favourite genres, lets them be cleared, and requires sign-in', async () => {
      const u = await newUser()
      for (const favouriteGenres of ['27', [0], [-1], [1.5], ['27'], [27, 27], [{ $gt: 0 }], [1, 2, 3, 4, 5, 6, 7, 8, 9], null]) {
        assert.equal((await patch('/api/users/me', { favouriteGenres }, { as: u })).status, 400, JSON.stringify(favouriteGenres))
      }
      assert.equal((await patch('/api/users/me', { favouriteGenres: [27] })).status, 401)
      await patch('/api/users/me', { favouriteGenres: [27] }, { as: u })
      const cleared = await patch('/api/users/me', { favouriteGenres: [] }, { as: u })
      assert.deepEqual(cleared.body.user.favouriteGenres, [])
    })

    it('keeps favourite genres out of admin views of other accounts', async () => {
      const admin = await newUser({ role: 'admin' })
      const u = await newUser({ favouriteGenres: [27] })
      assert.equal((await get(`/api/users/${u._id}`, { as: admin })).body.user.favouriteGenres, undefined)
      const list = (await get(`/api/users?q=${encodeURIComponent(u.email)}`, { as: admin })).body.results
      assert.equal(list[0].favouriteGenres, undefined)
      assert.equal((await patch(`/api/users/${u._id}`, { status: 'suspended' }, { as: admin })).body.user.favouriteGenres, undefined)
      assert.deepEqual((await User.findById(u._id)).favouriteGenres.toObject(), [27], 'the stored preference is untouched')
    })

    it('explains picks by what you enjoyed and by shared keywords', async () => {
      const u = await newUser()
      await post('/api/reviews', { tmdbId: 1002, rating: 5 }, { as: u })
      mock.requests.length = 0
      const { body } = await get('/api/recommendations', { as: u })
      const reasons = body.sections[0].results.map((m) => m.reason)
      assert.ok(reasons.includes('Because you enjoyed Mock Movie 2'))
      assert.ok(mock.requests.some((r) => r.path === '/discover/movie' && r.query.with_keywords), 'keywords of the liked film drive a search')
    })

    it('can include saved titles when asked, but never watched ones', async () => {
      const u = await newUser()
      await post('/api/watchlist', { tmdbId: 1001 }, { as: u })
      await post('/api/watchlist', { tmdbId: 1006 }, { as: u })
      await put('/api/history/1011', { positionSeconds: 90, durationSeconds: 100 }, { as: u })
      const without = allIds((await get('/api/recommendations', { as: u })).body)
      const withSaved = allIds((await get('/api/recommendations?includeSaved=true', { as: u })).body)
      assert.ok(![1001, 1006, 1011].some((id) => without.includes(id)))
      assert.ok(withSaved.includes(1001) || withSaved.includes(1006))
      assert.ok(!withSaved.includes(1011))
      assert.equal((await get('/api/recommendations?includeSaved=maybe', { as: u })).status, 400)
    })

    it('ignores any attempt to ask for someone else\'s recommendations', async () => {
      const a = await newUser(); const b = await newUser()
      await post('/api/watchlist', { tmdbId: 1003 }, { as: b })
      const { body } = await get(`/api/recommendations?userId=${b._id}&user=${b._id}`, { as: a })
      assert.equal(body.basis, 'trending', 'the session decides whose data is used')
    })

    it('recommends by the genres of what you saved, never repeating what you already have', async () => {
      const u = await newUser()
      // 1001 and 1006 are both Comedy+Drama; 1003 is SciFi+Horror (should lose out).
      for (const id of [1001, 1006]) await post('/api/watchlist', { tmdbId: id }, { as: u })
      const { body } = await get('/api/recommendations', { as: u })
      assert.equal(body.personalized, true)
      assert.deepEqual(body.genres.map((g) => g.name), ['Comedy', 'Drama'])
      const [main] = body.sections
      assert.equal(main.title, 'Made For You')
      assert.ok(main.results[0].genres.some((g) => g.id === 35 || g.id === 18), 'a liked genre ranks first')
      assert.ok(main.results.every((m) => m.reason), 'every pick says why')
      const ids = allIds(body)
      assert.ok(!ids.includes(1001) && !ids.includes(1006), 'saved movies are not recommended back')
      assert.equal(new Set(ids).size, ids.length, 'a title appears in only one section')
    })

    it('adds "because you ..." rows seeded by the strongest titles, using TMDB recommendations', async () => {
      const u = await newUser()
      await post('/api/watchlist', { tmdbId: 1001 }, { as: u })
      await put('/api/history/1002', { positionSeconds: 6800, durationSeconds: 7000 }, { as: u }) // finished: weight 3 beats saved: 2
      const { body } = await get('/api/recommendations', { as: u })
      const [first, second] = body.sections.filter((s) => s.seed)
      assert.deepEqual(first.seed, { id: 1002, title: 'Mock Movie 2' })
      assert.equal(first.title, 'Because you watched Mock Movie 2')
      assert.equal(second.title, 'Because you saved Mock Movie 1')
      assert.ok(first.results.every((m) => m.id !== 1002))
      assert.ok(mock.requests.some((r) => r.path === '/movie/1002/recommendations'))
    })

    it('uses ratings: a 5-star review counts for its genres even though reviews store no genres', async () => {
      const u = await newUser()
      await post('/api/reviews', { tmdbId: 1003, rating: 5, body: 'Great' }, { as: u }) // SciFi + Horror
      mock.requests.length = 0
      const { body } = await get('/api/recommendations', { as: u })
      assert.equal(body.personalized, true)
      assert.deepEqual(body.genres.map((g) => g.name).sort(), ['Horror', 'Science Fiction'])
      assert.ok(body.sections.some((s) => s.title === 'Because you liked Mock Movie 3'))
      assert.ok(!allIds(body).includes(1003), 'a reviewed movie counts as seen')
    })

    it('does not recommend more of what you rated badly', async () => {
      const u = await newUser()
      await post('/api/watchlist', { tmdbId: 1004 }, { as: u }) // Horror + Action: +2 each
      await post('/api/reviews', { tmdbId: 1003, rating: 1 }, { as: u }) // SciFi + Horror: -3 each
      const { body } = await get('/api/recommendations', { as: u })
      assert.deepEqual(body.genres.map((g) => g.name), ['Action'], 'Horror 2-3 < 0 and SciFi -3 are dropped')
    })

    it('has nothing personal to say when the only signal is a bad review', async () => {
      const u = await newUser()
      await post('/api/reviews', { tmdbId: 1003, rating: 1 }, { as: u })
      assert.equal((await get('/api/recommendations', { as: u })).body.personalized, false)
    })

    it('only looks at the caller\'s own activity', async () => {
      const a = await newUser(); const b = await newUser()
      await post('/api/watchlist', { tmdbId: 1005 }, { as: a }) // Action+Comedy
      await post('/api/watchlist', { tmdbId: 1003 }, { as: b }) // SciFi+Horror
      const forA = (await get('/api/recommendations', { as: a })).body
      const forB = (await get('/api/recommendations', { as: b })).body
      assert.deepEqual(forA.genres.map((g) => g.name), ['Action', 'Comedy'])
      assert.deepEqual(forB.genres.map((g) => g.name), ['Horror', 'Science Fiction'])
    })

    it('reacts as soon as the list changes (nothing stale is served)', async () => {
      const u = await newUser()
      await post('/api/watchlist', { tmdbId: 1005 }, { as: u })
      assert.equal((await get('/api/recommendations', { as: u })).body.personalized, true)
      await del('/api/watchlist/1005', { as: u })
      assert.equal((await get('/api/recommendations', { as: u })).body.personalized, false)
    })

    it('still answers when some TMDB lookups fail, and reports an error only when all of them do', async () => {
      const u = await newUser()
      await post('/api/watchlist', { tmdbId: 1001 }, { as: u })
      // Break TMDB entirely for this server instance by pointing a second app at a dead URL.
      const dead = loadConfig({ ...process.env, TMDB_BASE_URL: 'http://127.0.0.1:1', TMDB_READ_ACCESS_TOKEN: 't', TMDB_TIMEOUT_MS: '300', CLIENT_ORIGIN: 'http://app.test', MONGODB_URI: URI, MONGODB_DB_NAME: cfg.mongo.dbName, JWT_SECRET: 'phase5-secret-'.repeat(4), RATE_LIMIT_PER_MINUTE: '10000' })
      const s = await new Promise((resolve) => { const x = createApp(dead).listen(0, () => resolve(x)) })
      const res = await fetch(`http://127.0.0.1:${s.address().port}/api/recommendations`, { headers: { authorization: `Bearer ${signSessionToken(u, cfg)}` } })
      s.close()
      assert.equal(res.status, 502, 'a clean error, not a crash or a fake empty result')
      assert.ok((await res.json()).error.message)
    })

    it('treats legacy entries without stored genres by looking them up', async () => {
      const u = await newUser()
      // An entry saved before snapshots had genres (Phase 3/4 data).
      await Watchlist.collection.insertOne({ user: u._id, tmdbId: 1002, title: 'Mock Movie 2', addedAt: new Date() })
      await WatchHistory.collection.insertOne({ user: u._id, tmdbId: 1002, title: 'Mock Movie 2', positionSeconds: 5, durationSeconds: 50, completed: false, lastWatchedAt: new Date() })
      const { body } = await get('/api/recommendations', { as: u })
      assert.deepEqual(body.genres.map((g) => g.name).sort(), ['Drama', 'Science Fiction'])
    })
  })
})
