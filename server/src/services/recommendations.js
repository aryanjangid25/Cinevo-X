import { Movie, Review, WatchHistory, Watchlist } from '../models/index.js'
import { normalizeMovie, normalizePage } from '../tmdb/normalize.js'
import { buildTasteProfile, explain, genreScores, mergeSignals, pickTop, rankCandidates, WEIGHTS, watchWeight } from './taste.js'

const DAY = 24 * 60 * 60 * 1000
const RECENT = 15 // how many recent actions of each kind feed the profile
const SECTION_SIZE = 20
const MIN_GENRE_RESULTS = 6
const MAX_KEYWORDS = 6
// Keywords that describe the release rather than the story.
const IGNORED_KEYWORDS = new Set(['aftercreditsstinger', 'duringcreditsstinger', 'sequel', 'woman director'])

const REASON_TITLE = { watched: 'Because you watched', liked: 'Because you liked', saved: 'Because you saved' }
const today = () => new Date().toISOString().slice(0, 10)

// Genres for signals that did not store them (older entries, reviews): local catalogue first, then TMDB (cached).
// Best effort: a title whose genres cannot be found simply doesn't influence the profile.
export async function fillGenres(tmdb, signals) {
  const missing = signals.filter((s) => !s.genres.length)
  if (!missing.length) return
  const local = await Movie.find({ tmdbId: { $in: missing.map((s) => s.tmdbId) } }).select('tmdbId genres').lean()
  const localGenres = new Map(local.filter((m) => m.genres?.length).map((m) => [m.tmdbId, m.genres.map((g) => ({ id: g.tmdbId, name: g.name }))]))
  await Promise.all(missing.map(async (s) => {
    if (localGenres.has(s.tmdbId)) { s.genres = localGenres.get(s.tmdbId); return }
    try {
      const raw = await tmdb.get(`/movie/${s.tmdbId}`, {}, DAY)
      s.genres = (raw.genres ?? []).map((g) => ({ id: g.id, name: g.name }))
    } catch { /* ignore: see above */ }
  }))
}

export async function collectSignals(userId, { includeSaved }) {
  const mine = { user: userId }
  const [saved, watched, rated, ...seenLists] = await Promise.all([
    Watchlist.find(mine).sort({ addedAt: -1 }).limit(RECENT).select('tmdbId title genres').lean(),
    WatchHistory.find(mine).sort({ lastWatchedAt: -1 }).limit(RECENT).select('tmdbId title genres completed positionSeconds durationSeconds').lean(),
    Review.find(mine).sort({ createdAt: -1 }).limit(RECENT).select('tmdbId movieTitle rating').lean(),
    // Everything already watched or rated, and (unless asked for) saved, is never recommended back.
    ...[WatchHistory, Review, ...(includeSaved ? [] : [Watchlist])].map((model) => model.distinct('tmdbId', mine)),
  ])
  const genresOf = (doc) => (doc.genres ?? []).map((g) => ({ id: g.tmdbId, name: g.name }))
  const entries = [
    ...watched.map((w) => ({ tmdbId: w.tmdbId, title: w.title, weight: watchWeight(w), reason: 'watched', enjoyed: w.completed, genres: genresOf(w) })),
    ...rated.map((r) => ({
      tmdbId: r.tmdbId, title: r.movieTitle, weight: WEIGHTS.rated[r.rating], reason: r.rating >= 4 ? 'liked' : 'watched',
      enjoyed: r.rating >= 4, veto: r.rating <= 2, genres: [],
    })),
    ...saved.map((s) => ({ tmdbId: s.tmdbId, title: s.title, weight: WEIGHTS.saved, reason: 'saved', genres: genresOf(s) })),
  ]
  return { signals: mergeSignals(entries), seen: new Set(seenLists.flat()) }
}

// The story keywords of one title; best effort (no keywords just means no theme matching for it).
async function keywordsOf(tmdb, tmdbId) {
  try {
    const raw = await tmdb.get(`/movie/${tmdbId}`, { append_to_response: 'keywords' }, DAY)
    return (raw.keywords?.keywords ?? []).filter((k) => !IGNORED_KEYWORDS.has(k.name)).slice(0, MAX_KEYWORDS).map((k) => k.id)
  } catch {
    return []
  }
}

const trending = (tmdb, page = 1) => tmdb.get('/trending/movie/week', { page })

// TMDB lookups that feed the ranking. Each returns { kind, seed?, results }.
function candidateJobs(tmdb, { topGenres, seeds, seen, region }) {
  const discover = (params) => tmdb.get('/discover/movie', {
    page: 1, region, include_adult: false, sort_by: 'popularity.desc', 'primary_release_date.lte': today(), ...params,
  })
  const jobs = []
  if (topGenres.length) {
    const both = { with_genres: topGenres.slice(0, 2).map((g) => g.id).join(','), 'vote_count.gte': 150 }
    jobs.push({ kind: 'genre', load: async () => {
      const first = await discover(both)
      // Too few unseen on page 1 (heavy users): look one page further.
      if (first.results.filter((m) => !seen.has(m.id)).length >= MIN_GENRE_RESULTS || (first.total_pages ?? 1) < 2) return first.results
      return [...first.results, ...(await discover({ ...both, page: 2 })).results]
    } })
  }
  if (topGenres.length > 1) {
    jobs.push({ kind: 'genre', load: async () => (await discover({ with_genres: topGenres.map((g) => g.id).join('|'), 'vote_count.gte': 150 })).results })
  }
  for (const seed of seeds) {
    jobs.push({ kind: 'seed', seed, load: async () => (await tmdb.get(`/movie/${seed.tmdbId}/recommendations`, { page: 1 })).results })
    jobs.push({ kind: 'theme', seed, load: async () => {
      const keywords = await keywordsOf(tmdb, seed.tmdbId)
      return keywords.length ? (await discover({ with_keywords: keywords.join('|'), 'vote_count.gte': 100 })).results : []
    } })
  }
  return jobs
}

// Merges the lookups into one de-duplicated pool, remembering why each title turned up.
function addToPool(pool, results = [], { kind, seed } = {}, seen) {
  for (const raw of results) {
    if (seen.has(raw.id)) continue
    const c = pool.get(raw.id) ?? { raw, seeds: [], themes: [] }
    if (kind === 'seed') c.seeds.push(seed)
    if (kind === 'theme') c.themes.push(seed)
    pool.set(raw.id, c)
  }
}

// Personalised sections for one user. `region` is TMDB's optional region setting.
export async function recommendFor({ user, tmdb, region, includeSaved = false }) {
  const [{ signals, seen }, genreList] = await Promise.all([
    collectSignals(user._id, { includeSaved }),
    tmdb.get('/genre/movie/list', {}, DAY),
  ])
  await fillGenres(tmdb, signals)
  const names = new Map(genreList.genres.map((g) => [g.id, g.name]))
  const favourites = (user.favouriteGenres ?? []).filter((id) => names.has(id)).map((id) => ({ id, name: names.get(id) }))
  const favouriteIds = new Set(favourites.map((g) => g.id))

  const { topGenres, seeds } = buildTasteProfile(signals, favourites)
  const scores = genreScores(signals, favourites)
  const hasActivity = signals.some((s) => s.weight > 0)
  const basis = !topGenres.length && !seeds.length ? 'trending' : hasActivity ? 'activity' : 'preferences'

  const jobs = basis === 'trending' ? [] : candidateJobs(tmdb, { topGenres, seeds, seen, region })
  const settled = await Promise.allSettled(jobs.map((j) => j.load()))
  const pool = new Map()
  settled.forEach((r, i) => { if (r.status === 'fulfilled') addToPool(pool, r.value, jobs[i], seen) })
  let picked = pickTop(rankCandidates([...pool.values()], { scores }), SECTION_SIZE)

  // New accounts, and thin results, are topped up with this week's trending titles (never disliked genres).
  if (picked.length < SECTION_SIZE) {
    try {
      const extra = new Map()
      const skip = new Set([...seen, ...picked.map((c) => c.raw.id)])
      const first = await trending(tmdb)
      addToPool(extra, first.results, undefined, skip)
      if (extra.size < SECTION_SIZE - picked.length && (first.total_pages ?? 1) > 1) addToPool(extra, (await trending(tmdb, 2)).results, undefined, skip)
      // Keep TMDB's trending order for people we know nothing about; otherwise rank by taste.
      const filler = basis === 'trending'
        ? [...extra.values()].filter((c) => !(c.raw.genre_ids ?? []).some((id) => (scores.get(id)?.score ?? 0) < 0))
        : rankCandidates([...extra.values()], { scores })
      picked = [...picked, ...filler.slice(0, SECTION_SIZE - picked.length)]
    } catch (err) {
      if (!picked.length) throw err // surface TMDB trouble instead of an empty page
    }
  }

  const sections = []
  if (picked.length) {
    sections.push({
      id: 'made-for-you',
      title: 'Made For You',
      results: picked.map((c) => ({ ...normalizeMovie(c.raw, names), reason: explain(c, { scores, favouriteIds }) })),
    })
  }

  // "Because you watched X" rows: the rest of TMDB's recommendations for each seed. A title appears once on the page.
  const shown = new Set([...seen, ...picked.map((c) => c.raw.id)])
  settled.forEach((r, i) => {
    const { kind, seed } = jobs[i]
    if (kind !== 'seed' || r.status !== 'fulfilled') return
    const results = normalizePage({ results: r.value }, names).results.filter((m) => !shown.has(m.id)).slice(0, SECTION_SIZE)
    if (!results.length) return
    results.forEach((m) => shown.add(m.id))
    sections.push({ id: `because-${seed.tmdbId}`, title: `${REASON_TITLE[seed.reason]} ${seed.title}`, seed: { id: seed.tmdbId, title: seed.title }, results })
  })

  return {
    personalized: basis !== 'trending',
    basis,
    genres: topGenres.map(({ id, name }) => ({ id, name })),
    favouriteGenres: favourites,
    sections,
  }
}
