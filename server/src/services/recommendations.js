import { Movie, Review, WatchHistory, Watchlist } from '../models/index.js'
import { normalizePage } from '../tmdb/normalize.js'
import { buildTasteProfile, mergeSignals, WEIGHTS, watchWeight } from './taste.js'

const DAY = 24 * 60 * 60 * 1000
const RECENT = 15 // how many recent actions of each kind feed the profile
const SECTION_SIZE = 20
const MIN_GENRE_RESULTS = 6

const REASON_TITLE = { watched: 'Because you watched', liked: 'Because you liked', saved: 'Because you saved' }
const joinNames = (names) => (names.length > 2 ? `${names.slice(0, -1).join(', ')} & ${names.at(-1)}` : names.join(' & '))
const today = () => new Date().toISOString().slice(0, 10)

// Genres for signals that did not store them (older entries, reviews): local catalogue first, then TMDB (cached).
// Best effort: a title whose genres cannot be found simply doesn't influence the profile.
async function fillGenres(tmdb, signals) {
  const missing = signals.filter((s) => !s.genres.length)
  if (!missing.length) return
  const local = await Movie.find({ tmdbId: { $in: missing.map((s) => s.tmdbId) } }).select('tmdbId genres')
  const localGenres = new Map(local.filter((m) => m.genres.length).map((m) => [m.tmdbId, m.genres.map((g) => ({ id: g.tmdbId, name: g.name }))]))
  await Promise.all(missing.map(async (s) => {
    if (localGenres.has(s.tmdbId)) { s.genres = localGenres.get(s.tmdbId); return }
    try {
      const raw = await tmdb.get(`/movie/${s.tmdbId}`, {}, DAY)
      s.genres = (raw.genres ?? []).map((g) => ({ id: g.id, name: g.name }))
    } catch { /* ignore: see above */ }
  }))
}

async function collectSignals(userId) {
  const mine = { user: userId }
  const [saved, watched, rated, seenLists] = await Promise.all([
    Watchlist.find(mine).sort({ addedAt: -1 }).limit(RECENT).select('tmdbId title genres'),
    WatchHistory.find(mine).sort({ lastWatchedAt: -1 }).limit(RECENT).select('tmdbId title genres completed positionSeconds durationSeconds'),
    Review.find(mine).sort({ createdAt: -1 }).limit(RECENT).select('tmdbId movieTitle rating'),
    // Everything the person already saved, watched or rated is never recommended back to them.
    Promise.all([Watchlist, WatchHistory, Review].map((model) => model.distinct('tmdbId', mine))),
  ])
  const genresOf = (doc) => doc.genres.map((g) => ({ id: g.tmdbId, name: g.name }))
  const entries = [
    ...watched.map((w) => ({ tmdbId: w.tmdbId, title: w.title, weight: watchWeight(w), reason: 'watched', genres: genresOf(w) })),
    ...rated.map((r) => ({ tmdbId: r.tmdbId, title: r.movieTitle, weight: WEIGHTS.rated[r.rating], reason: r.rating >= 4 ? 'liked' : 'watched', genres: [] })),
    ...saved.map((s) => ({ tmdbId: s.tmdbId, title: s.title, weight: WEIGHTS.saved, reason: 'saved', genres: genresOf(s) })),
  ]
  return { signals: mergeSignals(entries), seen: new Set(seenLists.flat()) }
}

// Personalised sections for one user. `region` is TMDB's optional region setting.
export async function recommendFor({ userId, tmdb, region }) {
  const { signals, seen } = await collectSignals(userId)
  await fillGenres(tmdb, signals)
  const { topGenres, seeds } = buildTasteProfile(signals)
  if (!topGenres.length && !seeds.length) return { personalized: false, genres: [], sections: [] }

  const genreList = await tmdb.get('/genre/movie/list', {}, DAY)
  const names = new Map(genreList.genres.map((g) => [g.id, g.name]))

  const discover = (genreIds, page = 1) => tmdb.get('/discover/movie', {
    page, region, include_adult: false, with_genres: genreIds.join(','), sort_by: 'popularity.desc',
    'vote_count.gte': 150, 'primary_release_date.lte': today(),
  })

  const jobs = []
  if (topGenres.length) {
    const picked = topGenres.slice(0, 2) // both genres together ("Action & Drama") is the most specific match
    jobs.push({
      id: 'genres',
      title: `Because you like ${joinNames(picked.map((g) => g.name))}`,
      genres: picked.map(({ id, name }) => ({ id, name })),
      load: async () => {
        const first = await discover(picked.map((g) => g.id))
        const fresh = first.results.filter((m) => !seen.has(m.id))
        // Too few unseen titles on page 1 (heavy users): look one page further.
        if (fresh.length >= MIN_GENRE_RESULTS || (first.total_pages ?? 1) < 2) return first
        const second = await discover(picked.map((g) => g.id), 2)
        return { ...first, results: [...first.results, ...second.results] }
      },
    })
  }
  for (const seed of seeds) {
    jobs.push({
      id: `because-${seed.tmdbId}`,
      title: `${REASON_TITLE[seed.reason]} ${seed.title}`,
      seed: { id: seed.tmdbId, title: seed.title },
      load: () => tmdb.get(`/movie/${seed.tmdbId}/recommendations`, { page: 1 }),
    })
  }

  const settled = await Promise.allSettled(jobs.map((j) => j.load()))
  if (settled.every((r) => r.status === 'rejected')) throw settled[0].reason // surface TMDB trouble instead of an empty page

  // A title appears in one section only; sections are ordered as above, so the genre section claims first.
  const shown = new Set(seen)
  const sections = []
  settled.forEach((r, i) => {
    if (r.status !== 'fulfilled') return
    const { id, title, genres, seed } = jobs[i]
    const results = normalizePage(r.value, names).results
      .filter((m) => !shown.has(m.id))
      .slice(0, SECTION_SIZE)
    if (!results.length) return
    results.forEach((m) => shown.add(m.id))
    sections.push({ id, title, ...(genres && { genres }), ...(seed && { seed }), results })
  })

  return { personalized: true, genres: topGenres.map(({ id, name }) => ({ id, name })), sections }
}
