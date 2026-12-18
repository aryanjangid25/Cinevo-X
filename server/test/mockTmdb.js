// A stand-in for api.themoviedb.org, used ONLY by tests and local UI verification.
// Titles are obviously synthetic so test fixtures are never mistaken for app data.
import http from 'node:http'

const GENRES = [
  { id: 28, name: 'Action' }, { id: 35, name: 'Comedy' }, { id: 18, name: 'Drama' },
  { id: 878, name: 'Science Fiction' }, { id: 27, name: 'Horror' },
]
const PAGE_SIZE = 20
const TOTAL_PAGES = 3

const movie = (i) => ({
  id: 1000 + i,
  title: `Mock Movie ${i}`,
  overview: `Synthetic overview for mock movie ${i}.`,
  poster_path: i % 7 === 0 ? null : `/poster${i}.jpg`,
  backdrop_path: `/backdrop${i}.jpg`,
  release_date: `2026-${String((i % 12) + 1).padStart(2, '0')}-15`,
  vote_average: ((i * 37) % 100) / 10,
  vote_count: 100 + i,
  genre_ids: [GENRES[i % GENRES.length].id, GENRES[(i + 1) % GENRES.length].id],
})

const page = (n, filter = () => true, offset = 0) => {
  const all = Array.from({ length: PAGE_SIZE * TOTAL_PAGES }, (_, i) => movie(i + 1 + offset)).filter(filter)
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
      const genre = Number(q.get('with_genres'))
      return json(200, page(n, (m) => m.genre_ids.includes(genre)))
    }
    if (p === '/search/movie') {
      const term = (q.get('query') || '').toLowerCase()
      return json(200, page(n, (m) => m.title.toLowerCase().includes(term)))
    }
    let m = p.match(/^\/movie\/(\d+)\/similar$/)
    if (m) return json(200, page(n, (x) => x.id !== Number(m[1])))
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
