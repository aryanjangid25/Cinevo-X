// "Trending in Your Favourite Genres": this week's trending titles, one row per genre the person prefers.
import { normalizeMovie } from '../tmdb/normalize.js'
import { collectSignals, fillGenres } from './recommendations.js'
import { buildTasteProfile, genreScores } from './taste.js'

const DAY = 24 * 60 * 60 * 1000
export const PAGE_SIZE = 12
export const MAX_ROW_PAGES = 3
const ROWS = 3
const RECENT_DAYS = 180
const isoDate = (now, offsetDays = 0) => new Date(now + offsetDays * DAY).toISOString().slice(0, 10)

// Shares the rows out in turns, so no title is shown twice and the first row cannot take everything.
export function allocate(pools, limit = PAGE_SIZE * MAX_ROW_PAGES) {
  const used = new Set()
  const rows = pools.map(() => [])
  const cursor = pools.map(() => 0)
  let added = true
  while (added) {
    added = false
    pools.forEach((pool, i) => {
      if (rows[i].length >= limit) return
      while (cursor[i] < pool.length && used.has(pool[cursor[i]].id)) cursor[i] += 1
      const movie = pool[cursor[i]]
      if (!movie) return
      used.add(movie.id)
      rows[i].push(movie)
      added = true
    })
  }
  return rows
}

// People with no preferences yet get the genres that are most common in this week's trending list.
function commonGenres(movies, names, scores) {
  const counts = new Map()
  for (const m of movies) for (const id of m.genre_ids ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
  return [...counts]
    .filter(([id]) => names.has(id) && (scores.get(id)?.score ?? 0) >= 0)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, ROWS)
    .map(([id]) => ({ id, name: names.get(id) }))
}

async function fulfilled(promises) {
  const settled = await Promise.allSettled(promises)
  return { results: settled.flatMap((r) => (r.status === 'fulfilled' ? r.value.results ?? [] : [])), errors: settled.filter((r) => r.status === 'rejected').map((r) => r.reason) }
}

export async function trendingByGenre({ user, tmdb, region, genre = null, page = 1, now = Date.now() }) {
  // Always scoped to the signed-in user; saved, watched and rated titles are left out.
  const [{ signals, seen }, genreList] = await Promise.all([
    collectSignals(user._id, { includeSaved: false }),
    tmdb.get('/genre/movie/list', {}, DAY),
  ])
  await fillGenres(tmdb, signals)
  const names = new Map(genreList.genres.map((g) => [g.id, g.name]))
  const favourites = (user.favouriteGenres ?? []).filter((id) => names.has(id)).map((id) => ({ id, name: names.get(id) }))
  const scores = genreScores(signals, favourites)
  // Chosen favourites each get their own row, strongest first. Activity only picks the genres when none are chosen.
  let topGenres = favourites.length
    ? [...favourites].sort((a, b) => scores.get(b.id).score - scores.get(a.id).score)
    : buildTasteProfile(signals).topGenres
  const personalized = topGenres.length > 0

  const trending = await fulfilled([1, 2, 3].map((p) => tmdb.get('/trending/movie/week', { page: p })))
  if (!personalized) topGenres = commonGenres(trending.results, names, scores)

  const recent = await Promise.all(topGenres.map((g) => fulfilled([1, 2].map((p) => tmdb.get('/discover/movie', {
    page: p, region, include_adult: false, with_genres: g.id, sort_by: 'popularity.desc', 'vote_count.gte': 20,
    'primary_release_date.gte': isoDate(now, -RECENT_DAYS), 'primary_release_date.lte': isoDate(now),
  })))))

  const errors = [...trending.errors, ...recent.flatMap((r) => r.errors)]
  // Trending titles first, then recent popular ones to fill the row.
  const pools = topGenres.map((g, i) => [...trending.results.filter((m) => (m.genre_ids ?? []).includes(g.id)), ...recent[i].results]
    .filter((m) => !m.adult && !seen.has(m.id)))
  if (errors.length && !pools.some((p) => p.length)) throw errors[0]

  const rows = allocate(pools).map((list, i) => ({
    genre: { id: topGenres[i].id, name: topGenres[i].name },
    page,
    totalPages: Math.max(1, Math.ceil(list.length / PAGE_SIZE)),
    results: list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((m) => normalizeMovie(m, names)),
  }))
  return { personalized, rows: rows.filter((r) => (genre ? r.genre.id === genre : r.results.length)) }
}
