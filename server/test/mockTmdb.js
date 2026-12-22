// A stand-in for api.themoviedb.org, used ONLY by tests and local UI verification.
// Titles are obviously synthetic so test fixtures are never mistaken for app data.
import http from 'node:http'

const GENRES = [
  { id: 28, name: 'Action' }, { id: 35, name: 'Comedy' }, { id: 18, name: 'Drama' },
  { id: 878, name: 'Science Fiction' }, { id: 27, name: 'Horror' },
]
const PAGE_SIZE = 20
const keywordOf = (id) => 500 + (id % 4) // one synthetic keyword per movie
const TOTAL_PAGES = 3

// Release years cycle through these. 2024 is deliberately absent: db.test.js owns that year for its own fixtures.
const YEARS = [2026, 2025, 2023, 2022, 2021, 2020, 2019]

const movie = (i) => ({
  id: 1000 + i,
  title: `Mock Movie ${i}`,
  overview: `Synthetic overview for mock movie ${i}.`,
  poster_path: i % 7 === 0 ? null : `/poster${i}.jpg`,
  backdrop_path: `/backdrop${i}.jpg`,
  release_date: `${YEARS[i % YEARS.length]}-${String((i % 12) + 1).padStart(2, '0')}-15`, // spread of years, so year filters have something to do
  vote_average: ((i * 37) % 100) / 10,
  vote_count: 150 + i * 5, // 155..450: a vote_count.gte=200 filter drops the first nine
  popularity: ((i * 53) % 97) + 1, // deterministic but not monotonic in i
  genre_ids: [GENRES[i % GENRES.length].id, GENRES[(i + 1) % GENRES.length].id],
})

const page = (n, filter = () => true, offset = 0, order = null) => {
  let all = Array.from({ length: PAGE_SIZE * TOTAL_PAGES }, (_, i) => movie(i + 1 + offset)).filter(filter)
  if (order) all = all.sort(order)
  const totalPages = Math.max(1, Math.ceil(all.length / PAGE_SIZE))
  return { page: n, total_pages: totalPages, total_results: all.length, results: all.slice((n - 1) * PAGE_SIZE, n * PAGE_SIZE) }
}

export function startMockTmdb({ port = 0 } = {}) {
  const requests = []

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://mock')
    const p = url.pathname
    const q = url.searchParams
    requests.push({ path: p, query: Object.fromEntries(q), headers: req.headers })

    const json = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(JSON.stringify(body))
    }

    const authed = req.headers.authorization === 'Bearer test-token' || q.get('api_key') === 'test-key'
    if (!authed) return json(401, { status_code: 7, status_message: 'Invalid API key' })

    const n = Number(q.get('page') || 1)
    if (p === '/configuration') {
      return json(200, { images: {
        secure_base_url: 'https://image.tmdb.org/t/p/',
        poster_sizes: ['w92', 'w154', 'w185', 'w342', 'w500', 'w780', 'original'],
        backdrop_sizes: ['w300', 'w780', 'w1280', 'original'],
        profile_sizes: ['w45', 'w185', 'h632', 'original'],
      } })
    }
    if (p === '/genre/movie/list') return json(200, { genres: GENRES })
    if (/^\/trending\/movie\/(day|week)$/.test(p)) return json(200, page(n))
    if (p === '/movie/popular') return json(200, page(n))
    if (p === '/movie/top_rated') return json(200, page(n, () => true, 100))
    if (p === '/movie/upcoming') return json(200, page(n, () => true, 200))
    if (p === '/discover/movie') {
      // with_genres: "28,35" = all of them (AND), "28|35" = any of them (OR), like TMDB.
      const raw = q.get('with_genres') || ''
      const wanted = raw.split(/[,|]/).filter(Boolean).map(Number)
      const matchesGenre = (m) => !wanted.length || (raw.includes('|') ? wanted.some((g) => m.genre_ids.includes(g)) : wanted.every((g) => m.genre_ids.includes(g)))
      const keywords = (q.get('with_keywords') || '').split('|').filter(Boolean).map(Number) // OR, like TMDB
      const matchesKeyword = (m) => !keywords.length || keywords.includes(keywordOf(m.id))
      const year = q.get('primary_release_year')
      const minVotes = Number(q.get('vote_count.gte') || 0)
      const latest = q.get('primary_release_date.lte')
      const sort = q.get('sort_by')
      const order = {
        'popularity.desc': (a, b) => b.popularity - a.popularity,
        'vote_average.desc': (a, b) => b.vote_average - a.vote_average,
        'primary_release_date.desc': (a, b) => b.release_date.localeCompare(a.release_date),
      }[sort] ?? null
      return json(200, page(n, (m) => matchesGenre(m) && matchesKeyword(m) && (!year || m.release_date.startsWith(year)) && m.vote_count >= minVotes && (!latest || m.release_date <= latest), 0, order))
    }
    if (p === '/search/keyword') return json(200, { results: q.get('query') === 'dream' ? [{ id: 500, name: 'dream' }] : [] })
    if (p === '/search/movie') {
      const term = (q.get('query') || '').toLowerCase()
      const year = q.get('primary_release_year')
      return json(200, page(n, (m) => m.title.toLowerCase().includes(term) && (!year || m.release_date.startsWith(year))))
    }
    let m = p.match(/^\/movie\/(\d+)\/images$/)
    if (m) {
      const id = Number(m[1])
      if (id === 999999) return json(404, { status_code: 34, status_message: 'The resource you requested could not be found.' })
      const img = (kind, i, extra = {}) => ({ file_path: `/${kind}${id}x${i}.jpg`, width: 1000 + i, height: 1500, iso_639_1: 'en', vote_average: 10 - i, ...extra })
      return json(200, {
        id,
        posters: [img('poster', 1), img('poster', 2), { file_path: '/not a valid path.jpg', vote_average: 99 }],
        backdrops: [img('backdrop', 1, { iso_639_1: null })],
      })
    }
    if (/^\/person\/\d+\/movie_credits$/.test(p)) {
      const films = page(1).results.slice(0, 4)
      return json(200, { cast: films.map((f) => ({ ...f, character: 'Role' })), crew: films.map((f) => ({ ...f, job: 'Director' })) })
    }
    m = p.match(/^\/movie\/(\d+)\/similar$/)
    if (m) return json(200, page(n, (x) => x.id !== Number(m[1])))
    m = p.match(/^\/movie\/(\d+)\/recommendations$/)
    if (m) return json(200, page(n, (x) => x.id !== Number(m[1]) && (x.id + Number(m[1])) % 3 === 0)) // differs per seed, like real recommendations
    m = p.match(/^\/movie\/(\d+)$/)
    if (m) {
      const id = Number(m[1])
      if (id === 429) return json(429, { status_message: 'rate limited' }, { 'retry-after': '7' })
      if (id === 500) return json(500, { status_message: 'boom' })
      if (id === 999) return setTimeout(() => json(200, {}), 3000) // exercises the timeout
      if (id < 1000 || id > 1400) return json(404, { status_message: 'The resource you requested could not be found.' })
      const base = movie(id - 1000)
      const { genre_ids, ...rest } = base
      return json(200, {
        ...rest,
        genres: genre_ids.map((g) => GENRES.find((x) => x.id === g)),
        tagline: 'A synthetic tagline.',
        runtime: 125,
        status: 'Released',
        ...(q.get('append_to_response')?.includes('keywords') && { keywords: { keywords: [{ id: keywordOf(id), name: `keyword ${keywordOf(id)}` }] } }),
        credits: {
          cast: Array.from({ length: 15 }, (_, i) => ({ id: i + 1, name: `Actor ${i + 1}`, character: `Role ${i + 1}`, profile_path: i === 0 ? null : `/actor${i}.jpg` })),
          crew: [{ id: 99, name: 'Dana Director', job: 'Director' }, { id: 98, name: 'Pat Producer', job: 'Producer' }],
        },
      })
    }
    json(404, { status_message: 'not found' })
  })

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: () => new Promise((r) => { server.closeAllConnections(); server.close(r) }),
      })
    })
  })
}

// `node test/mockTmdb.js 4010` runs it standalone (used for browser verification).
if (import.meta.url === `file://${process.argv[1]}`) {
  const { url } = await startMockTmdb({ port: Number(process.argv[2]) || 4010 })
  console.log(`Mock TMDB on ${url} (token: test-token)`)
}
