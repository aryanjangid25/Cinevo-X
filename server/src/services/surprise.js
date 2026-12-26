// "Surprise me": new films chosen from several titles the person watched or saved, not from just one.
import { Review, WatchHistory, Watchlist } from '../models/index.js'
import { normalizeMovie } from '../tmdb/normalize.js'
import { similarities } from './contentSimilarity.js'

const DAY = 24 * 60 * 60 * 1000
export const SEEDS = 5 // films each suggestion is based on (fewer only when the person has fewer)
const COMPARED = 40 // best candidates that get a content similarity score: enough for several hands of five
const DETAILS = { append_to_response: 'credits,keywords' }

const SAVED_SLOTS = 3 // of the five, this many go to My List first
const RECENT = 15 // how far back each list is read
// My List says the most about what someone wants next, then a good rating, then what was merely watched.
const WEIGHT = { saved: 2, liked: 1.5, finished: 1, started: 0.6 }

// Up to five films to base suggestions on. Anything rated 1 or 2 stars is never used.
export function chooseSeeds(watched, saved, rated = []) {
  const disliked = new Set(rated.filter((r) => r.rating <= 2).map((r) => r.tmdbId))
  const liked = rated.filter((r) => r.rating >= 4)
  const likedIds = new Set(liked.map((r) => r.tmdbId))
  const entry = (tmdbId, title, source, weight) => (likedIds.has(tmdbId) ? { tmdbId, title, source, weight: Math.max(weight, WEIGHT.liked) + 0.5 } : { tmdbId, title, source, weight })

  const mine = saved.filter((d) => !disliked.has(d.tmdbId)).map((d) => entry(d.tmdbId, d.title, 'saved', WEIGHT.saved))
  const others = [
    ...liked.map((r) => ({ tmdbId: r.tmdbId, title: r.movieTitle, source: 'liked', weight: WEIGHT.liked })),
    ...watched.filter((d) => !disliked.has(d.tmdbId)).map((d) => entry(d.tmdbId, d.title, 'watched', d.completed ? WEIGHT.finished : WEIGHT.started)),
  ].sort((a, b) => b.weight - a.weight) // stable: the newest stays first among equals

  const seeds = new Map()
  const take = (list, limit) => {
    for (const s of list) {
      if (seeds.size >= limit) return
      if (!seeds.has(s.tmdbId)) seeds.set(s.tmdbId, s)
    }
  }
  take(mine, SAVED_SLOTS)
  take(others, SEEDS)
  take(mine, SEEDS) // too little else: the rest comes from My List too
  return [...seeds.values()]
}

// Candidates recommended for more of the seeds (and higher up) come first; the best of them are then
// compared with every seed by content. `match` is the similarity to the closest one.
export async function rankSurprise({ tmdb, seeds, seen }) {
  const lists = await Promise.allSettled(seeds.map((s) => tmdb.get(`/movie/${s.tmdbId}/recommendations`, { page: 1 })))
  if (seeds.length && lists.every((l) => l.status === 'rejected')) throw lists[0].reason

  const pool = new Map()
  lists.forEach((list, i) => {
    if (list.status !== 'fulfilled') return
    list.value.results.forEach((raw, index) => {
      if (raw.adult || seen.has(raw.id)) return
      const c = pool.get(raw.id) ?? { raw, score: 0, seed: seeds[i] }
      c.score += (seeds[i].weight ?? 1) * (1 - Math.min(index, 19) / 40)
      pool.set(raw.id, c)
    })
  })
  const top = [...pool.values()].sort((a, b) => b.score - a.score || (b.raw.popularity ?? 0) - (a.raw.popularity ?? 0)).slice(0, COMPARED)

  // A title whose details cannot be loaded stays in the list, just without a percentage.
  const details = (id) => tmdb.get(`/movie/${id}`, DETAILS, DAY).catch(() => null)
  const [from, to] = await Promise.all([
    Promise.all(seeds.map((s) => details(s.tmdbId))),
    Promise.all(top.map((c) => details(c.raw.id))),
  ])
  const loaded = top.filter((_, i) => to[i])
  from.forEach((source, i) => {
    if (!source) return
    similarities(source, to.filter(Boolean)).forEach((value, n) => {
      const match = Math.round(value * 100)
      // The percentage shown is the plain similarity; for ranking, closeness to a weightier film counts for more.
      loaded[n].pull = Math.max(loaded[n].pull ?? 0, (value * (seeds[i].weight ?? 1)) / WEIGHT.saved)
      if (match > (loaded[n].match ?? 0)) Object.assign(loaded[n], { match, seed: seeds[i] })
    })
  })

  const best = Math.max(...top.map((c) => c.score), 1)
  const blended = (c) => c.score / best + (c.pull ?? 0)
  return top.sort((a, b) => blended(b) - blended(a))
}

export async function surpriseFor({ user, tmdb }) {
  const mine = { user: user._id }
  const [watched, saved, rated, ...seenLists] = await Promise.all([
    WatchHistory.find(mine).sort({ lastWatchedAt: -1 }).limit(RECENT).select('tmdbId title completed').lean(),
    Watchlist.find(mine).sort({ addedAt: -1 }).limit(RECENT).select('tmdbId title').lean(),
    Review.find(mine).sort({ createdAt: -1 }).limit(RECENT * 2).select('tmdbId movieTitle rating').lean(),
    // "New" means not watched, rated or already saved.
    WatchHistory.distinct('tmdbId', mine),
    Watchlist.distinct('tmdbId', mine),
    Review.distinct('tmdbId', mine),
  ])
  const seeds = chooseSeeds(watched, saved, rated)
  if (!seeds.length) return { basedOn: [], results: [] }

  const [ranked, genreList] = await Promise.all([
    rankSurprise({ tmdb, seeds, seen: new Set(seenLists.flat()) }),
    tmdb.get('/genre/movie/list', {}, DAY),
  ])
  const names = new Map(genreList.genres.map((g) => [g.id, g.name]))
  return {
    basedOn: seeds,
    results: ranked.map((c) => ({
      ...normalizeMovie(c.raw, names),
      reason: `Because you ${c.seed.source} ${c.seed.title}`,
      ...(c.match > 0 && { match: c.match }),
    })),
  }
}
