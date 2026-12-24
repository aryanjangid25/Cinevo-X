// Content-based similarity: each film is turned into feature vectors (genres, keywords, people, synopsis
// words) and compared with cosine similarity. Pure functions, no I/O.

// How much each kind of feature counts (sums to 1).
export const FIELD_WEIGHTS = { genres: 0.35, keywords: 0.3, people: 0.2, overview: 0.15 }
const MAX_CAST = 5
const STOP_WORDS = new Set(('a an and are as at be been but by for from has have he her him his in into is it its of on or she that ' +
  'the their them they this to was were when where which who will with after before about over must can one two new').split(' '))

const words = (text = '') => (text.toLowerCase().match(/[a-z']{3,}/g) ?? []).filter((w) => !STOP_WORDS.has(w))

// TMDB details (with credits and keywords) or a list entry -> the terms of each field.
export function featuresOf(movie) {
  const director = (movie.credits?.crew ?? []).filter((p) => p.job === 'Director')
  return {
    genres: (movie.genres?.map((g) => g.id) ?? movie.genre_ids ?? []).map(String),
    keywords: (movie.keywords?.keywords ?? []).map((k) => String(k.id)),
    people: [...director, ...(movie.credits?.cast ?? []).slice(0, MAX_CAST)].map((p) => String(p.id)),
    overview: words(movie.overview),
  }
}

export function cosine(a, b) {
  let dot = 0
  for (const [term, weight] of a) dot += weight * (b.get(term) ?? 0)
  const length = (v) => Math.hypot(...v.values())
  return dot ? Math.min(1, dot / (length(a) * length(b))) : 0
}

// TF-IDF for keywords and synopsis words, so rare shared terms say more than common ones. Genres and people
// are plain presence: every candidate sharing the source's genre must not make that genre count for nothing.
function vectorize(terms, idf) {
  const vector = new Map()
  for (const t of terms) vector.set(t, (vector.get(t) ?? 0) + 1)
  if (idf) for (const [t, count] of vector) vector.set(t, count * idf(t))
  return vector
}

// Similarity (0..1) of every candidate to the source. A field the source has no data for is left out.
export function similarities(source, candidates) {
  const all = [source, ...candidates].map(featuresOf)
  const scores = candidates.map(() => 0)
  let total = 0
  for (const [field, weight] of Object.entries(FIELD_WEIGHTS)) {
    if (!all[0][field].length) continue
    total += weight
    let idf
    if (field === 'keywords' || field === 'overview') {
      const df = new Map()
      for (const f of all) for (const t of new Set(f[field])) df.set(t, (df.get(t) ?? 0) + 1)
      idf = (t) => Math.log((1 + all.length) / (1 + df.get(t))) + 1
    }
    const [from, ...to] = all.map((f) => vectorize(f[field], idf))
    to.forEach((vector, i) => { scores[i] += weight * cosine(from, vector) })
  }
  return scores.map((s) => (total ? s / total : 0))
}
