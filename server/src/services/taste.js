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
export const FAVOURITE_WEIGHT = 4 // a chosen favourite genre counts as much as one five-star rating

// How much each part of a candidate's match counts towards its rank in "Made For You" (sums to 1).
export const RANK_WEIGHTS = { genre: 0.4, seed: 0.25, theme: 0.15, quality: 0.15, popularity: 0.05 }
export const MAX_PER_SEED = 8 // one title must not fill the whole row
// Widely voted-on films below this average are not worth recommending, however well they match.
const POOR = { minVotes: 100, below: 5 }
const isPoor = (m) => (m.vote_count ?? 0) >= POOR.minVotes && (m.vote_average ?? 0) < POOR.below

export function watchWeight({ completed, positionSeconds = 0, durationSeconds = 0 }) {
  if (completed) return WEIGHTS.watchedFinished
  return durationSeconds > 0 && positionSeconds / durationSeconds >= 0.1 ? WEIGHTS.watchedMostly : WEIGHTS.watchedBriefly
}

// Why a title is a seed, in priority order. Used for the section heading ("Because you watched ...").
const REASON_RANK = { watched: 3, liked: 2, saved: 1 }

// Several actions can concern the same movie (saved *and* watched *and* rated): combine them into one signal.
// `entries` are {tmdbId, title, weight, reason, genres?, enjoyed?, veto?}, most recent first.
// `veto` marks a low rating: it replaces the other weights, so having finished a film never outweighs disliking it.
export function mergeSignals(entries) {
  const byId = new Map()
  for (const e of entries) {
    const cur = byId.get(e.tmdbId)
    if (!cur) {
      byId.set(e.tmdbId, { tmdbId: e.tmdbId, title: e.title, weight: e.weight, reason: e.reason, genres: e.genres ?? [], ...(e.enjoyed && { enjoyed: true }), ...(e.veto && { veto: true }) })
      continue
    }
    if (e.veto) Object.assign(cur, { weight: e.weight, veto: true, enjoyed: false })
    else if (!cur.veto) {
      cur.weight += e.weight
      if (e.enjoyed) cur.enjoyed = true
    }
    if (REASON_RANK[e.reason] > REASON_RANK[cur.reason]) cur.reason = e.reason
    if (!cur.genres.length && e.genres?.length) cur.genres = e.genres
    if (!cur.title) cur.title = e.title
  }
  return [...byId.values()]
}

// Every genre's score (negative = disliked), from activity plus chosen favourites `[{id, name}]`.
export function genreScores(signals, favourites = []) {
  const scores = new Map()
  const add = (g, weight) => {
    const cur = scores.get(g.id) ?? { id: g.id, name: g.name, score: 0 }
    cur.score += weight
    scores.set(g.id, cur)
  }
  for (const s of signals) for (const g of s.genres ?? []) add(g, s.weight)
  for (const g of favourites) add(g, FAVOURITE_WEIGHT)
  return scores
}

// signals: merged signals with `genres: [{id, name}]`, most recent first.
export function buildTasteProfile(signals, favourites = []) {
  const scores = genreScores(signals, favourites)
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

const clamp = (n) => Math.max(-1, Math.min(1, n))
const QUALITY_PRIOR = { votes: 200, rating: 6.5 } // films with few votes are pulled towards an average score

// Ranks TMDB movies for one person. Each candidate is `{ raw, seeds, themes }`, where `seeds` are the person's
// titles TMDB recommends it from and `themes` the titles it shares keywords with. Poorly rated candidates and those
// whose genres are on balance disliked are dropped. Returns a new, sorted array of the same candidates with `score` added.
export function rankCandidates(candidates, { scores }) {
  const maxGenre = Math.max(1, ...[...scores.values()].map((g) => g.score))
  const maxSeed = Math.max(1, ...candidates.flatMap((c) => [...c.seeds, ...c.themes].map((s) => s.weight)))
  const maxPopularity = Math.max(1, ...candidates.map((c) => c.raw.popularity ?? 0))
  const strongest = (list) => (list.length ? Math.max(...list.map((s) => s.weight)) / maxSeed : 0)

  return candidates
    .filter((c) => !isPoor(c.raw))
    .map((c) => {
      const ids = c.raw.genre_ids ?? []
      const genre = ids.length ? ids.reduce((sum, id) => sum + clamp((scores.get(id)?.score ?? 0) / maxGenre), 0) / ids.length : 0
      const seed = Math.min(1, strongest(c.seeds) + (c.seeds.length > 1 ? 0.25 : 0))
      const votes = c.raw.vote_count ?? 0
      const quality = (votes * (c.raw.vote_average ?? 0) + QUALITY_PRIOR.votes * QUALITY_PRIOR.rating) / (votes + QUALITY_PRIOR.votes) / 10
      const popularity = Math.log1p(c.raw.popularity ?? 0) / Math.log1p(maxPopularity)
      const score = RANK_WEIGHTS.genre * genre + RANK_WEIGHTS.seed * seed + RANK_WEIGHTS.theme * strongest(c.themes)
        + RANK_WEIGHTS.quality * quality + RANK_WEIGHTS.popularity * popularity
      return { ...c, genre, score }
    })
    .filter((c) => c.genre >= 0)
    .sort((a, b) => b.score - a.score || a.raw.id - b.raw.id)
}

// The best `size` candidates, without letting any single seed title take over.
export function pickTop(ranked, size, maxPerSeed = MAX_PER_SEED) {
  const used = new Map()
  const picked = []
  for (const c of ranked) {
    if (picked.length >= size) break
    const only = c.seeds.length === 1 ? c.seeds[0].tmdbId : null
    if (only !== null) {
      if ((used.get(only) ?? 0) >= maxPerSeed) continue
      used.set(only, (used.get(only) ?? 0) + 1)
    }
    picked.push(c)
  }
  return picked
}

const SEED_VERB = { liked: 'enjoyed', watched: 'watched', saved: 'saved' }
const because = (seed) => `Because you ${seed.enjoyed ? 'enjoyed' : SEED_VERB[seed.reason]} ${seed.title}`

// One short, truthful sentence for why a candidate is here.
export function explain(candidate, { scores, favouriteIds }) {
  if (candidate.seeds.length) return because(candidate.seeds[0])
  if (candidate.themes.length) return `Shares themes with ${candidate.themes[0].title}`
  const ids = candidate.raw.genre_ids ?? []
  const favourites = ids.filter((id) => favouriteIds.has(id) && scores.has(id)).slice(0, 2).map((id) => scores.get(id).name)
  if (favourites.length) return `Based on your favourite genres: ${favourites.join(', ')}`
  const liked = ids.map((id) => scores.get(id)).filter((g) => g?.score > 0).sort((a, b) => b.score - a.score).slice(0, 2)
  if (liked.length) return `Because you like ${liked.map((g) => g.name).join(' & ')}`
  return 'Trending this week'
}
