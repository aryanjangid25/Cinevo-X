// Phase 5: GET /api/movies/discover (search + genre + year + sort). Runs against the mock TMDB; no database needed.
import { after, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { discoverMovies, parseDiscoverQuery, REFINE_PAGES } from '../src/tmdb/discover.js'
import { startMockTmdb } from './mockTmdb.js'

let mock, server, base
const get = async (path) => {
  const res = await fetch(`${base}${path}`)
  return { res, body: await res.json() }
}
const popularityOf = (id) => (((id - 1000) * 53) % 97) + 1 // the mock's formula
const ids = (body) => body.results.map((m) => m.id)
const nonIncreasing = (values) => values.every((v, i) => i === 0 || values[i - 1] >= v)

before(async () => {
  mock = await startMockTmdb()
  server = createApp(loadConfig({ TMDB_BASE_URL: mock.url, TMDB_READ_ACCESS_TOKEN: 'test-token', CLIENT_ORIGIN: 'http://app.test' })).listen(0)
  await new Promise((r) => server.once('listening', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => { server.close(); await mock.close() })
beforeEach(() => { mock.requests.length = 0 })

describe('browsing without text (TMDB discover does the work)', () => {
  it('defaults to most popular first', async () => {
    const { res, body } = await get('/api/movies/discover')
    assert.equal(res.status, 200)
    assert.equal(body.results.length, 20)
    assert.ok(nonIncreasing(ids(body).map(popularityOf)), 'ordered by popularity')
    assert.equal(body.refined, undefined, 'plain browsing is not a refined search')
  })

  it('"relevance" has no meaning without text and falls back to popularity', async () => {
    const { body } = await get('/api/movies/discover?sort=relevance')
    assert.ok(nonIncreasing(ids(body).map(popularityOf)))
  })

  it('filters by genre', async () => {
    const { body } = await get('/api/movies/discover?genre=27')
    assert.ok(body.results.length > 0)
    assert.ok(body.results.every((m) => m.genres.some((g) => g.id === 27)))
  })

  it('filters by release year', async () => {
    const { body } = await get('/api/movies/discover?year=2025')
    assert.ok(body.results.length > 0)
    assert.ok(body.results.every((m) => m.year === 2025))
  })

  it('combines genre, year and sort', async () => {
    const { body } = await get('/api/movies/discover?genre=18&year=2023&sort=rating')
    assert.ok(body.results.length > 0)
    assert.ok(body.results.every((m) => m.year === 2023 && m.genres.some((g) => g.id === 18)))
    assert.ok(nonIncreasing(body.results.map((m) => m.rating)))
  })

  it('sorts by rating while asking TMDB for a minimum vote count (no one-vote 10/10s)', async () => {
    const { body } = await get('/api/movies/discover?sort=rating')
    assert.ok(nonIncreasing(body.results.map((m) => m.rating)))
    const sent = mock.requests.find((r) => r.path === '/discover/movie').query
    assert.equal(sent.sort_by, 'vote_average.desc')
    assert.equal(sent['vote_count.gte'], '200')
    assert.ok(body.results.every((m) => m.voteCount >= 200), 'the mock honoured the filter')
  })

  it('sorts newest first and never includes unreleased titles', async () => {
    const { body } = await get('/api/movies/discover?sort=newest')
    const dates = body.results.map((m) => m.releaseDate)
    assert.ok(nonIncreasing(dates.map((d) => Date.parse(d))))
    const sent = mock.requests.find((r) => r.path === '/discover/movie').query
    assert.match(sent['primary_release_date.lte'], /^\d{4}-\d{2}-\d{2}$/)
  })

  it('paginates', async () => {
    const p1 = await get('/api/movies/discover?genre=35')
    const p2 = await get('/api/movies/discover?genre=35&page=2')
    assert.equal(p1.body.page, 1)
    assert.equal(p2.body.page, 2)
    assert.equal(p1.body.totalPages, 2)
    assert.equal(new Set([...ids(p1.body), ...ids(p2.body)]).size, p1.body.results.length + p2.body.results.length, 'no overlap')
  })
})

describe('searching by title', () => {
  it('plain text search passes straight through to TMDB (native pagination)', async () => {
    const { body } = await get('/api/movies/discover?q=mock%20movie')
    assert.equal(body.totalResults, 60)
    assert.equal(body.totalPages, 3)
    assert.equal(body.refined, undefined)
    assert.equal(mock.requests.filter((r) => r.path === '/search/movie').length, 1)
  })

  it('narrows a text search by year using TMDB itself', async () => {
    const { body } = await get('/api/movies/discover?q=mock%20movie&year=2022')
    assert.ok(body.results.length > 0 && body.results.every((m) => m.year === 2022))
    assert.equal(mock.requests.find((r) => r.path === '/search/movie').query.primary_release_year, '2022')
    assert.equal(body.refined, undefined)
  })

  it('filters a text search by genre and keeps relevance order', async () => {
    const { body } = await get('/api/movies/discover?q=mock%20movie&genre=35')
    assert.equal(body.refined, true)
    assert.equal(body.truncated, false, 'the mock has 60 matches, well under the refine window')
    assert.equal(body.totalResults, 24)
    assert.equal(body.totalPages, 2)
    assert.ok(body.results.every((m) => m.genres.some((g) => g.id === 35)))
    assert.ok(ids(body).every((id, i, a) => i === 0 || a[i - 1] < id), 'relevance order (the mock returns ascending ids) is preserved')
  })

  it('paginates the refined list locally', async () => {
    const p1 = await get('/api/movies/discover?q=mock%20movie&genre=35')
    const p2 = await get('/api/movies/discover?q=mock%20movie&genre=35&page=2')
    assert.equal(p1.body.results.length, 20)
    assert.equal(p2.body.results.length, 4)
    assert.equal(p2.body.page, 2)
    const beyond = await get('/api/movies/discover?q=mock%20movie&genre=35&page=9')
    assert.equal(beyond.res.status, 200)
    assert.deepEqual(beyond.body.results, [])
  })

  it('re-sorts a text search by popularity, rating and newest', async () => {
    const pop = await get('/api/movies/discover?q=mock%20movie&sort=popularity')
    assert.ok(nonIncreasing(ids(pop.body).map(popularityOf)))
    const rating = await get('/api/movies/discover?q=mock%20movie&sort=rating')
    assert.ok(nonIncreasing(rating.body.results.map((m) => m.rating)))
    const newest = await get('/api/movies/discover?q=mock%20movie&sort=newest')
    assert.ok(nonIncreasing(newest.body.results.map((m) => Date.parse(m.releaseDate))))
  })

  it('combines text, genre, year and sort', async () => {
    const { body } = await get('/api/movies/discover?q=mock&genre=18&year=2021&sort=rating')
    assert.ok(body.results.length > 0)
    assert.ok(body.results.every((m) => m.year === 2021 && m.genres.some((g) => g.id === 18)))
    assert.ok(nonIncreasing(body.results.map((m) => m.rating)))
  })

  it('returns an empty page (not an error) when nothing matches', async () => {
    const { res, body } = await get('/api/movies/discover?q=zzzzzz&genre=35')
    assert.equal(res.status, 200)
    assert.deepEqual(body.results, [])
    assert.equal(body.totalPages, 1)
  })
})

describe('validation', () => {
  for (const [name, query] of [
    ['non-numeric genre', 'genre=abc'],
    ['negative genre', 'genre=-1'],
    ['year before cinema existed', 'year=1500'],
    ['year far in the future', 'year=3000'],
    ['fractional year', 'year=2020.5'],
    ['unknown sort', 'sort=bogus'],
    ['page 0', 'page=0'],
    ['page beyond TMDB limit', 'page=501'],
    ['overlong query', `q=${'x'.repeat(101)}`],
    ['repeated genre', 'genre=1&genre=2'],
    ['repeated sort', 'sort=rating&sort=newest'],
  ]) {
    it(`rejects ${name} with 400, before calling TMDB`, async () => {
      const { res, body } = await get(`/api/movies/discover?${query}`)
      assert.equal(res.status, 400)
      assert.ok(body.error.message)
      assert.equal(mock.requests.filter((r) => r.path.startsWith('/search') || r.path.startsWith('/discover')).length, 0)
    })
  }

  it('ignores operator-style keys: they never reach TMDB as filters', async () => {
    const { res } = await get('/api/movies/discover?year=2019&genre[$ne]=1&q[$gt]=a')
    assert.equal(res.status, 200)
    const sent = mock.requests.find((r) => r.path === '/discover/movie').query
    assert.equal(sent.with_genres, undefined)
  })

  it('does not let the route shadow movie ids or other lists', async () => {
    assert.equal((await get('/api/movies/1005')).res.status, 200)
    assert.equal((await get('/api/movies/popular')).res.status, 200)
  })
})

describe('refinement window (unit, with a fake TMDB client)', () => {
  const fake = (totalPages, calls) => ({
    get: async (path, params) => {
      calls.push({ path, params })
      return {
        page: params.page, total_pages: totalPages, total_results: totalPages * 2,
        results: [{ id: params.page * 10, genre_ids: [1], vote_count: 50, vote_average: 5, popularity: 1, release_date: '2020-01-01' }, { id: params.page * 10 + 1, genre_ids: [2], vote_count: 50, vote_average: 5, popularity: 1, release_date: '2020-01-01' }],
      }
    },
  })
  const genres = async () => new Map()

  it('looks at no more than the first few pages and says when it did not see everything', async () => {
    const calls = []
    const out = await discoverMovies(fake(40, calls), genres, { q: 'x', genre: '1' })
    assert.equal(calls.length, REFINE_PAGES)
    assert.equal(out.truncated, true)
    assert.equal(out.totalResults, REFINE_PAGES, 'one genre-1 title per fetched page')
  })

  it('is not marked truncated when it saw every result', async () => {
    const calls = []
    const out = await discoverMovies(fake(2, calls), genres, { q: 'x', genre: '1' })
    assert.equal(calls.length, 2)
    assert.equal(out.truncated, false)
  })

  it('parses defaults and the no-text sort fallback', () => {
    assert.deepEqual(parseDiscoverQuery({}), { q: '', genre: null, year: null, sort: 'popularity', page: 1 })
    assert.equal(parseDiscoverQuery({ q: ' hi ' }).sort, 'relevance')
    assert.equal(parseDiscoverQuery({ q: 'hi', sort: 'rating' }).sort, 'rating')
    assert.equal(parseDiscoverQuery({ year: '2030' }, { now: new Date('2026-06-01') }).year, 2030)
    assert.throws(() => parseDiscoverQuery({ year: '2032' }, { now: new Date('2026-06-01') }), /year/)
  })
})
