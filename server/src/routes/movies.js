import { Router } from 'express'
import { HttpError } from '../utils/httpError.js'
import { findSimilar } from '../services/similar.js'
import { moodMovies } from '../tmdb/moods.js'
import { discoverMovies } from '../tmdb/discover.js'
import { MAX_PAGE, normalizeDetails, normalizeImageConfig, normalizePage } from '../tmdb/normalize.js'

const DAY = 24 * 60 * 60 * 1000
const CATEGORIES = ['trending', 'popular', 'top-rated', 'upcoming']
const TMDB_PATHS = { popular: '/movie/popular', 'top-rated': '/movie/top_rated', upcoming: '/movie/upcoming' }

// With a genre filter TMDB's list endpoints can't be used, so we approximate each
// category with /discover/movie.
const isoDate = (offsetDays = 0) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10)
const discoverParams = {
  trending: () => ({ sort_by: 'popularity.desc', 'primary_release_date.gte': isoDate(-120), 'primary_release_date.lte': isoDate() }),
  popular: () => ({ sort_by: 'popularity.desc' }),
  'top-rated': () => ({ sort_by: 'vote_average.desc', 'vote_count.gte': 300 }),
  upcoming: () => ({ sort_by: 'popularity.desc', 'primary_release_date.gte': isoDate(1) }),
}

function parsePage(value) {
  if (value === undefined) return 1
  const page = Number(value)
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    throw new HttpError(400, `"page" must be a whole number from 1 to ${MAX_PAGE}.`)
  }
  return page
}

function parseId(value, name = 'id') {
  if (!/^\d{1,9}$/.test(value)) throw new HttpError(400, `"${name}" must be a numeric id.`)
  return Number(value)
}

export function createMoviesRouter({ tmdb, config }) {
  const router = Router()
  const region = config.tmdb.region || undefined

  const genreMap = async () => {
    const data = await tmdb.get('/genre/movie/list', {}, DAY)
    return new Map(data.genres.map((g) => [g.id, g.name]))
  }

  // Short browser/CDN caching on top of the server cache.
  const send = (res, body, maxAge = 60) => {
    res.set('Cache-Control', `public, max-age=${maxAge}`)
    res.json(body)
  }

  // TMDB image configuration: lets the client build correct image URLs.
  router.get('/config', async (_req, res) => {
    send(res, normalizeImageConfig(await tmdb.get('/configuration', {}, DAY)), 3600)
  })

  router.get('/genres', async (_req, res) => {
    const data = await tmdb.get('/genre/movie/list', {}, DAY)
    send(res, { genres: data.genres.map(({ id, name }) => ({ id, name })) }, 3600)
  })

  router.get('/search', async (req, res) => {
    const q = String(req.query.q ?? '').trim()
    if (!q) throw new HttpError(400, 'Query parameter "q" is required.')
    if (q.length > 100) throw new HttpError(400, '"q" must be 100 characters or fewer.')
    const page = parsePage(req.query.page)
    const [raw, genres] = await Promise.all([
      tmdb.get('/search/movie', { query: q, page, include_adult: false }),
      genreMap(),
    ])
    send(res, normalizePage(raw, genres))
  })

  // Search + filters + sort in one endpoint (?q=&genre=&year=&sort=popularity|rating|newest|relevance&page=).
  // `q` is optional: without it this browses the whole catalogue with the chosen filters.
  router.get('/discover', async (req, res) => {
    send(res, await discoverMovies(tmdb, genreMap, req.query, region))
  })

  router.get('/mood/:mood', async (req, res) => {
    send(res, await moodMovies({ tmdb, mood: req.params.mood, page: req.query.page, loadGenres: genreMap, region }), 300)
  })

  router.get('/:id/similar', async (req, res) => {
    const id = parseId(req.params.id)
    const page = parsePage(req.query.page)
    // ?explain=true: the ranked, explained list behind "Find Similar Movies". Without it: TMDB's plain list.
    if (req.query.explain === 'true') {
      const body = await findSimilar({ tmdb, id, page, genreNames: await genreMap(), region })
      return send(res, body, body.partial ? 0 : 300)
    }
    const [raw, genres] = await Promise.all([tmdb.get(`/movie/${id}/similar`, { page }), genreMap()])
    send(res, normalizePage(raw, genres))
  })

  // /api/movies/:id (numeric) or /api/movies/:category (trending, popular, ...).
  router.get('/:key', async (req, res) => {
    const { key } = req.params

    if (CATEGORIES.includes(key)) {
      const page = parsePage(req.query.page)
      const genre = req.query.genre === undefined ? null : parseId(String(req.query.genre), 'genre')
      let raw
      if (genre) {
        raw = await tmdb.get('/discover/movie', {
          page, with_genres: genre, include_adult: false, region, ...discoverParams[key](),
        })
      } else if (key === 'trending') {
        const window = req.query.window === 'day' ? 'day' : 'week'
        raw = await tmdb.get(`/trending/movie/${window}`, { page })
      } else {
        raw = await tmdb.get(TMDB_PATHS[key], { page, region })
      }
      return send(res, normalizePage(raw, await genreMap()))
    }

    const id = parseId(key)
    const raw = await tmdb.get(`/movie/${id}`, { append_to_response: 'credits' })
    send(res, normalizeDetails(raw), 300)
  })

  return router
}
