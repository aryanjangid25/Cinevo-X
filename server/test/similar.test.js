import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { rankSimilar, explainSimilar, findSimilar } from '../src/services/similar.js'
import { startMockTmdb } from './mockTmdb.js'

let mock, server, base
before(async () => {
  mock = await startMockTmdb()
  const config = loadConfig({ TMDB_BASE_URL: mock.url, TMDB_READ_ACCESS_TOKEN: 'test-token', CLIENT_ORIGIN: 'http://app.test' })
  server = await new Promise((r) => { const s = createApp(config).listen(0, () => r(s)) })
  base = `http://127.0.0.1:${server.address().port}/api/movies`
})
after(async () => { server.close(); await mock.close() })
const get = async (path) => { const res = await fetch(base + path); return { res, body: await res.json() } }

const film = (id, extra = {}) => ({ id, title: `F${id}`, genre_ids: [28], release_date: '2020-01-01', vote_count: 100, vote_average: 7, ...extra })
const source = { id: 1, genres: [{ id: 28, name: 'Action' }] }
const names = new Map([[28, 'Action']])

describe('similar ranking', () => {
  it('excludes itself, merges duplicates and ranks stronger matches first', () => {
    const ranked = rankSimilar(source, [
      { kind: 'similar', results: [film(1), film(2), film(3)] },
      { kind: 'director', label: 'Dana', results: [film(3)] },
    ])
    assert.deepEqual(ranked.map((c) => c.raw.id), [3, 2])
    assert.match(explainSimilar(ranked[0], names), /directed by Dana.*Action/)
  })
  it('drops unreleased, unrated and documentary filmography entries, and copes with missing data', () => {
    const results = [film(2, { release_date: '' }), film(3, { vote_count: 1 }), film(4, { genre_ids: [99] }), film(5, { release_date: '2999-01-01' })]
    assert.equal(rankSimilar(source, [{ kind: 'cast', label: 'A', results }]).length, 0)
    const bare = rankSimilar({ id: 1 }, [{ kind: 'similar', results: [{ id: 9 }] }])
    assert.equal(explainSimilar(bare[0], names), 'TMDB lists it as similar')
  })
  it('survives a failing source and reports partial; fails when every source fails', async () => {
    const tmdb = (ok) => ({ get: async (path) => {
      if (path === '/movie/1') return source
      if (ok(path)) return { results: [film(2)] }
      throw new Error('down')
    } })
    const out = await findSimilar({ tmdb: tmdb((p) => p.endsWith('/similar')), id: 1, page: 1, genreNames: names })
    assert.equal(out.partial, true)
    assert.equal(out.results.length, 1)
    await assert.rejects(findSimilar({ tmdb: tmdb(() => false), id: 1, page: 1, genreNames: names }), /down/)
  })
})

describe('GET /api/movies/:id/similar?explain=true', () => {
  it('returns explained, unique, paginated movies', async () => {
    const one = await get('/1005/similar?explain=true')
    assert.equal(one.res.status, 200)
    assert.equal(one.body.results.length, 20)
    assert.ok(one.body.results.every((m) => m.reason && m.id !== 1005))
    const two = await get('/1005/similar?explain=true&page=2')
    const ids = [...one.body.results, ...two.body.results].map((m) => m.id)
    assert.equal(new Set(ids).size, ids.length)
  })
  it('keeps the plain list unchanged', async () => {
    assert.equal((await get('/1005/similar')).body.results[0].reason, undefined)
  })
  it('validates input and passes through TMDB errors', async () => {
    assert.equal((await get('/abc/similar?explain=true')).res.status, 400)
    assert.equal((await get('/1005/similar?explain=true&page=0')).res.status, 400)
    assert.equal((await get('/5/similar?explain=true')).res.status, 404)
    assert.equal((await get('/500/similar?explain=true')).res.status, 502)
  })
})
