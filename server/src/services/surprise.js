// "Surprise me": new films chosen from several titles the person watched or saved, not from just one.
import { WatchHistory, Watchlist } from '../models/index.js'
import { normalizeMovie } from '../tmdb/normalize.js'
import { similarities } from './contentSimilarity.js'

const DAY = 24 * 60 * 60 * 1000
export const SEEDS = 5 // films each suggestion is based on (fewer only when the person has fewer)
const COMPARED = 40 // best candidates that get a content similarity score: enough for several hands of five
const DETAILS = { append_to_response: 'credits,keywords' }

// Recent watches and saves take turns, so both lists count even when one is much busier.
export function chooseSeeds(watched, saved) {
  const seeds = new Map()
  for (let i = 0; i < Math.max(watched.length, saved.length) && seeds.size < SEEDS; i++) {
    for (const [source, doc] of [['watched', watched[i]], ['saved', saved[i]]]) {
      if (doc && !seeds.has(doc.tmdbId) && seeds.size < SEEDS) seeds.set(doc.tmdbId, { tmdbId: doc.tmdbId, title: doc.title, source })
    }
  }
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
      c.score += 1 - Math.min(index, 19) / 40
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
      if (match > (loaded[n].match ?? 0)) Object.assign(loaded[n], { match, seed: seeds[i] })
    })
  })

  const best = Math.max(...top.map((c) => c.score), 1)
  const blended = (c) => c.score / best + (c.match ?? 0) / 100
  return top.sort((a, b) => blended(b) - blended(a))
}

export async function surpriseFor({ user, tmdb }) {
  const mine = { user: user._id }
  const [watched, saved, ...seenLists] = await Promise.all([
    WatchHistory.find(mine).sort({ lastWatchedAt: -1 }).limit(SEEDS).select('tmdbId title').lean(),
    Watchlist.find(mine).sort({ addedAt: -1 }).limit(SEEDS).select('tmdbId title').lean(),
    // "New" means neither watched nor already saved.
    WatchHistory.distinct('tmdbId', mine),
    Watchlist.distinct('tmdbId', mine),
  ])
  const seeds = chooseSeeds(watched, saved)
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
