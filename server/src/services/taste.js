// Turns what a user has done (saved, watched, rated) into a taste profile. Pure functions, no I/O,
// so the scoring rules can be tested on their own.
//
// Weights express how strongly each action says "I like this kind of movie":
export const WEIGHTS = {
  saved: 2, // added to My List
  watchedFinished: 3,
  watchedMostly: 2, // at least 10% played
  watchedBriefly: 1,
  rated: { 5: 4, 4: 3, 3: 1, 2: -2, 1: -3 }, // low ratings count *against* that movie's genres
}
export const MAX_TOP_GENRES = 3
export const MAX_SEEDS = 2

export function watchWeight({ completed, positionSeconds = 0, durationSeconds = 0 }) {
  if (completed) return WEIGHTS.watchedFinished
  return durationSeconds > 0 && positionSeconds / durationSeconds >= 0.1 ? WEIGHTS.watchedMostly : WEIGHTS.watchedBriefly
}

// Why a title is a seed, in priority order. Used for the section heading ("Because you watched ...").
const REASON_RANK = { watched: 3, liked: 2, saved: 1 }

// Several actions can concern the same movie (saved *and* watched *and* rated): combine them into one signal.
// `entries` are {tmdbId, title, weight, reason, genres?}, most recent first.
export function mergeSignals(entries) {
  const byId = new Map()
  for (const e of entries) {
    const cur = byId.get(e.tmdbId)
    if (!cur) {
      byId.set(e.tmdbId, { tmdbId: e.tmdbId, title: e.title, weight: e.weight, reason: e.reason, genres: e.genres ?? [] })
      continue
    }
    cur.weight += e.weight
    if (REASON_RANK[e.reason] > REASON_RANK[cur.reason]) cur.reason = e.reason
    if (!cur.genres.length && e.genres?.length) cur.genres = e.genres
    if (!cur.title) cur.title = e.title
  }
  return [...byId.values()]
}

// signals: merged signals with `genres: [{id, name}]`, most recent first.
export function buildTasteProfile(signals) {
  const scores = new Map()
  for (const s of signals) {
    for (const g of s.genres ?? []) {
      const cur = scores.get(g.id) ?? { id: g.id, name: g.name, score: 0 }
      cur.score += s.weight
      scores.set(g.id, cur)
    }
  }
  const topGenres = [...scores.values()]
    .filter((g) => g.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, MAX_TOP_GENRES)

  // Seeds for "because you watched X": the strongest positive signals; Array.sort is stable,
  // so equally weighted titles keep their recency order.
  const seeds = signals
    .filter((s) => s.weight >= WEIGHTS.saved)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MAX_SEEDS)

  return { topGenres, seeds }
}
