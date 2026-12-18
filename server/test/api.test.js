import { after, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { startMockTmdb } from './mockTmdb.js'

let mock
let api
let baseUrl

const get = async (path, init) => {
  const res = await fetch(`${baseUrl}${path}`, init)
  return { res, body: await res.json() }
}

const boot = (env) => new Promise((resolve) => {
  const config = loadConfig({ TMDB_BASE_URL: mock.url, CLIENT_ORIGIN: 'http://app.test', TMDB_TIMEOUT_MS: '500', ...env })
  const server = createApp(config).listen(0, () => resolve(server))
})

before(async () => {
  mock = await startMockTmdb()
  api = await boot({ TMDB_READ_ACCESS_TOKEN: 'test-token' })
  baseUrl = `http://127.0.0.1:${api.address().port}`
})
after(async () => {
  api.close()
  await mock.close()
})
beforeEach(() => { mock.requests.length = 0 })

describe('lists', () => {
  for (const category of ['trending', 'popular', 'top-rated', 'upcoming']) {
    it(`GET /api/movies/${category} returns normalized movies`, async () => {
      const { res, body } = await get(`/api/movies/${category}`)
      assert.equal(res.status, 200)
      assert.equal(body.page, 1)
      assert.equal(body.totalPages, 3)
      assert.equal(body.results.length, 20)
      const m = body.results[0]
      assert.deepEqual(Object.keys(m).sort(), ['backdropPath', 'genres', 'id', 'overview', 'posterPath', 'rating', 'releaseDate', 'title', 'voteCount', 'year'])
      assert.ok(m.genres.every((g) => typeof g.name === 'string'), 'genre ids are mapped to names')
      assert.equal(typeof m.year, 'number')
    })
  }

  it('supports pagination', async () => {
    const p1 = await get('/api/movies/popular?page=1')
    const p3 = await get('/api/movies/popular?page=3')
    assert.equal(p3.body.page, 3)
    assert.notEqual(p1.body.results[0].id, p3.body.results[0].id)
  })

  it('uses /discover when a genre is given', async () => {
    const { body } = await get('/api/movies/popular?genre=28')
    assert.ok(body.results.length > 0)
    assert.ok(body.results.every((m) => m.genres.some((g) => g.id === 28)))
    assert.ok(mock.requests.some((r) => r.path === '/discover/movie' && r.query.with_genres === '28' && r.query.include_adult === 'false'))
  })

  it('maps trending window', async () => {
    await get('/api/movies/trending?window=day')
    assert.ok(mock.requests.some((r) => r.path === '/trending/movie/day'))
  })

  it('rejects bad paging and genre input', async () => {
    for (const path of ['/api/movies/popular?page=0', '/api/movies/popular?page=501', '/api/movies/popular?page=abc', '/api/movies/popular?genre=x']) {
      const { res, body } = await get(path)
      assert.equal(res.status, 400, path)
      assert.equal(typeof body.error.message, 'string')
    }
  })
})

describe('search, genres, config', () => {
  it('searches and flags empty results', async () => {
    const hit = await get('/api/movies/search?q=mock movie 1')
    assert.equal(hit.res.status, 200)
    assert.ok(hit.body.results.length > 0)
    const miss = await get('/api/movies/search?q=zzzz')
    assert.deepEqual(miss.body.results, [])
  })

  it('requires a query', async () => {
    assert.equal((await get('/api/movies/search')).res.status, 400)
    assert.equal((await get('/api/movies/search?q=%20%20')).res.status, 400)
    assert.equal((await get(`/api/movies/search?q=${'a'.repeat(101)}`)).res.status, 400)
  })

  it('lists genres', async () => {
    const { body } = await get('/api/movies/genres')
    assert.ok(body.genres.some((g) => g.name === 'Action'))
  })

  it('serves TMDB image configuration', async () => {
    const { body } = await get('/api/movies/config')
    assert.equal(body.baseUrl, 'https://image.tmdb.org/t/p/')
    assert.ok(body.posterSizes.includes('w342'))
    assert.ok(body.backdropSizes.includes('w1280'))
  })
})

describe('details and similar', () => {
  it('returns details with cast and director', async () => {
    const { res, body } = await get('/api/movies/1005')
    assert.equal(res.status, 200)
    assert.equal(body.id, 1005)
    assert.equal(body.runtime, 125)
    assert.deepEqual(body.directors, ['Dana Director'])
    assert.equal(body.cast.length, 12)
    assert.ok(body.genres.length > 0)
  })

  it('returns similar movies', async () => {
    const { res, body } = await get('/api/movies/1005/similar')
    assert.equal(res.status, 200)
    assert.ok(body.results.every((m) => m.id !== 1005))
  })

  it('maps a TMDB 404 to 404', async () => {
    assert.equal((await get('/api/movies/42')).res.status, 404)
  })

  it('rejects non-numeric ids', async () => {
    assert.equal((await get('/api/movies/abc')).res.status, 400)
    assert.equal((await get('/api/movies/abc/similar')).res.status, 400)
  })
})

describe('upstream failures', () => {
  it('turns upstream 500 into 502 without leaking details', async () => {
    const { res, body } = await get('/api/movies/500')
    assert.equal(res.status, 502)
    assert.ok(!JSON.stringify(body).includes('boom'))
  })

  it('turns upstream 429 into 503 with Retry-After', async () => {
    const { res } = await get('/api/movies/429')
    assert.equal(res.status, 503)
    assert.equal(res.headers.get('retry-after'), '7')
  })

  it('times out slow upstream calls with 504', async () => {
    assert.equal((await get('/api/movies/999')).res.status, 504)
  })

  it('returns JSON 404 for unknown routes', async () => {
    const { res, body } = await get('/api/nope')
    assert.equal(res.status, 404)
    assert.equal(body.error.status, 404)
  })
})

describe('security', () => {
  it('sends the read token upstream as a Bearer header and never in a query', async () => {
    const server = await boot({ TMDB_READ_ACCESS_TOKEN: 'test-token' }) // fresh cache
    await fetch(`http://127.0.0.1:${server.address().port}/api/movies/popular`)
    server.close()
    const call = mock.requests.find((r) => r.path === '/movie/popular')
    assert.equal(call.headers.authorization, 'Bearer test-token')
    assert.equal(call.query.api_key, undefined)
  })

  it('never leaks credentials to the browser', async () => {
    for (const path of ['/api/movies/popular', '/api/movies/1005', '/api/movies/config', '/api/health']) {
      const { res, body } = await get(path)
      const dump = JSON.stringify(body) + JSON.stringify([...res.headers])
      assert.ok(!dump.includes('test-token') && !dump.includes('test-key'), path)
    }
  })

  it('supports the v3 api_key mode', async () => {
    const server = await boot({ TMDB_API_KEY: 'test-key' })
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/movies/popular`)
    assert.equal(r.status, 200)
    assert.equal(mock.requests.at(-1).query.api_key, 'test-key')
    server.close()
  })

  it('answers 503 (not a crash) when credentials are missing', async () => {
    const server = await boot({})
    const base = `http://127.0.0.1:${server.address().port}`
    assert.equal((await fetch(`${base}/api/movies/popular`)).status, 503)
    const health = await (await fetch(`${base}/api/health`)).json()
    assert.equal(health.ok, true)
    assert.equal(health.tmdbConfigured, false)
    assert.equal(health.database, 'not_configured')
    server.close()
  })

  it('answers 503 for database routes (and readiness) when MongoDB is not connected', async () => {
    for (const path of ['/api/catalog/movies', '/api/categories', '/api/watchlist', '/api/health/ready']) {
      assert.equal((await fetch(`${baseUrl}${path}`)).status, 503, path)
    }
    // TMDB-backed routes keep working without a database.
    assert.equal((await fetch(`${baseUrl}/api/movies/popular`)).status, 200)
  })

  it('reports bad credentials as a generic 502', async () => {
    const server = await boot({ TMDB_READ_ACCESS_TOKEN: 'wrong' })
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/movies/popular`)
    assert.equal(r.status, 502)
    assert.ok(!(await r.text()).includes('wrong'))
    server.close()
  })

  it('applies CORS only to the configured origin', async () => {
    const ok = await fetch(`${baseUrl}/api/health`, { headers: { Origin: 'http://app.test' } })
    assert.equal(ok.headers.get('access-control-allow-origin'), 'http://app.test')
    const other = await fetch(`${baseUrl}/api/health`, { headers: { Origin: 'http://evil.test' } })
    assert.equal(other.headers.get('access-control-allow-origin'), null)
  })

  it('rate limits per IP', async () => {
    const server = await boot({ TMDB_READ_ACCESS_TOKEN: 'test-token', RATE_LIMIT_PER_MINUTE: '3' })
    const base = `http://127.0.0.1:${server.address().port}`
    const statuses = []
    for (let i = 0; i < 5; i++) statuses.push((await fetch(`${base}/api/health`)).status)
    assert.deepEqual(statuses, [200, 200, 200, 429, 429])
    server.close()
  })
})

describe('caching', () => {
  it('serves repeated requests from cache and de-duplicates concurrent ones', async () => {
    const server = await boot({ TMDB_READ_ACCESS_TOKEN: 'test-token' })
    const base = `http://127.0.0.1:${server.address().port}`
    mock.requests.length = 0
    await Promise.all(Array.from({ length: 5 }, () => fetch(`${base}/api/movies/popular?page=2`)))
    await fetch(`${base}/api/movies/popular?page=2`)
    assert.equal(mock.requests.filter((r) => r.path === '/movie/popular').length, 1)
    server.close()
  })
})
