import { HttpError } from '../utils/httpError.js'
import { MAX_PAGE, normalizePage } from './normalize.js'

export const SORTS = ['relevance', 'popularity', 'rating', 'newest']
export const REFINE_PAGES = 5 // text search + genre/sort: refine the best 5 x 20 = 100 matches
const PAGE_SIZE = 20
const MIN_VOTES_FOR_RATING_SORT = 200 // keeps one-vote "10/10" obscurities out of "Highest rated"
const MIN_VOTES_RATED = 10

const TMDB_SORT = { popularity: 'popularity.desc', rating: 'vote_average.desc', newest: 'primary_release_date.desc' }
const today = () => new Date().toISOString().slice(0, 10)

// Parses and validates the query string of GET /api/movies/discover.
export function parseDiscoverQuery(query, { now = new Date() } = {}) {
  const q = String(query.q ?? '').trim()
  if (q.length > 100) throw new HttpError(400, '"q" must be 100 characters or fewer.')

  const intParam = (name, { min, max }) => {
    if (query[name] === undefined || query[name] === '') return null
    const n = Number(query[name])
    if (!/^\d{1,9}$/.test(String(query[name])) || n < min || n > max) {
      throw new HttpError(400, `"${name}" must be a whole number from ${min} to ${max}.`)
    }
    return n
  }
  const genre = intParam('genre', { min: 1, max: 999_999 })
  const year = intParam('year', { min: 1888, max: now.getFullYear() + 5 })
  const page = intParam('page', { min: 1, max: MAX_PAGE }) ?? 1

  const sortRaw = query.sort === undefined || query.sort === '' ? null : String(query.sort)
  if (sortRaw !== null && !SORTS.includes(sortRaw)) throw new HttpError(400, `"sort" must be one of: ${SORTS.join(', ')}.`)
  // Without a text query there is no "relevance": the natural default is popularity.
  const sort = !q && (sortRaw === null || sortRaw === 'relevance') ? 'popularity' : (sortRaw ?? 'relevance')

  return { q, genre, year, sort, page }
}

const byDateDesc = (a, b) => (b.release_date || '').localeCompare(a.release_date || '')
const rated = (m) => (m.vote_count ?? 0) >= MIN_VOTES_RATED
const comparators = {
  popularity: (a, b) => (b.popularity ?? 0) - (a.popularity ?? 0),
  rating: (a, b) => Number(rated(b)) - Number(rated(a)) || (b.vote_average ?? 0) - (a.vote_average ?? 0) || (b.vote_count ?? 0) - (a.vote_count ?? 0),
  newest: byDateDesc,
}

// Browsing without text: TMDB discover does genre, year, sort and pagination itself.
function browse(tmdb, { genre, year, sort, page }, region) {
  return tmdb.get('/discover/movie', {
    page,
    include_adult: false,
    region,
    with_genres: genre,
    primary_release_year: year,
    sort_by: TMDB_SORT[sort],
    ...(sort === 'rating' && { 'vote_count.gte': MIN_VOTES_FOR_RATING_SORT }),
    ...(sort === 'newest' && { 'primary_release_date.lte': today(), 'vote_count.gte': 5 }),
  })
}

// Text search. TMDB's search can only narrow by year, so genre filtering and re-sorting happen here
// over the best matches; pagination of that refined list is local.
async function search(tmdb, { q, genre, year, sort, page }) {
  const params = { query: q, include_adult: false, primary_release_year: year }
  if (!genre && sort === 'relevance') return { raw: await tmdb.get('/search/movie', { ...params, page }) }

  const first = await tmdb.get('/search/movie', { ...params, page: 1 })
  const pages = Math.min(first.total_pages ?? 1, REFINE_PAGES)
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => tmdb.get('/search/movie', { ...params, page: i + 2 })))

  let matches = [first, ...rest].flatMap((p) => p.results ?? [])
  if (genre) matches = matches.filter((m) => (m.genre_ids ?? []).includes(genre))
  if (sort !== 'relevance') matches = [...matches].sort(comparators[sort]) // stable: ties keep TMDB's relevance order

  return {
    raw: {
      page,
      total_results: matches.length,
      total_pages: Math.max(1, Math.ceil(matches.length / PAGE_SIZE)),
      results: matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    },
    refined: true,
    truncated: (first.total_pages ?? 1) > REFINE_PAGES,
  }
}

// `loadGenres` is only called after the query validated, so bad input is a 400 even if TMDB is down.
export async function discoverMovies(tmdb, loadGenres, query, region) {
  const params = parseDiscoverQuery(query)
  if (!params.q) {
    const [raw, genres] = await Promise.all([browse(tmdb, params, region), loadGenres()])
    return normalizePage(raw, genres)
  }
  const [{ raw, refined, truncated }, genres] = await Promise.all([search(tmdb, params), loadGenres()])
  return { ...normalizePage(raw, genres), ...(refined && { refined: true, truncated }) }
}
