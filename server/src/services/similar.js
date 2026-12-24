// "Find Similar Movies": merges several TMDB sources into one ranked list and says why each title is there.
import { normalizeMovie } from '../tmdb/normalize.js'
import { similarities } from './contentSimilarity.js'

const DAY = 24 * 60 * 60 * 1000
export const PAGE_SIZE = 20
const MAX_RESULTS = 100
const MAX_KEYWORDS = 4
const MAX_CAST = 3
const MIN_PERSON_VOTES = 20 // keeps obscure shorts and specials out of the cast/director matches
const DOCUMENTARY = 99
const IGNORED_KEYWORDS = new Set(['aftercreditsstinger', 'duringcreditsstinger', 'sequel', 'woman director'])

// The lookups that feed the ranking. Every claim in an explanation comes from the job that found the title.
function jobsFor(tmdb, source, region) {
  const list = (kind, page) => ({
    kind,
    load: async () => (await tmdb.get(`/movie/${source.id}/${kind}`, { page })).results,
  })
  const discover = async (params) => (await tmdb.get('/discover/movie', {
    page: 1, region, include_adult: false, sort_by: 'popularity.desc', 'vote_count.gte': 50, ...params,
  })).results
  const credits = (person) => tmdb.get(`/person/${person.id}/movie_credits`, {}, DAY)

  const jobs = [list('recommendations', 1), list('recommendations', 2), list('similar', 1)]
  for (const k of (source.keywords?.keywords ?? []).filter((k) => !IGNORED_KEYWORDS.has(k.name)).slice(0, MAX_KEYWORDS)) {
    jobs.push({ kind: 'theme', label: k.name, load: () => discover({ with_keywords: k.id }) })
  }
  const genreIds = (source.genres ?? []).slice(0, 2).map((g) => g.id)
  if (genreIds.length) jobs.push({ kind: 'genre', load: () => discover({ with_genres: genreIds.join(',') }) })
  const director = (source.credits?.crew ?? []).find((p) => p.job === 'Director')
  if (director) {
    jobs.push({ kind: 'director', label: director.name, load: async () => ((await credits(director)).crew ?? []).filter((m) => m.job === 'Director') })
  }
  for (const actor of (source.credits?.cast ?? []).slice(0, MAX_CAST)) {
    jobs.push({ kind: 'cast', label: actor.name, load: async () => ((await credits(actor)).cast ?? []).filter((m) => !/\b(self|himself|herself)\b/i.test(m.character ?? '')) })
  }
  return jobs
}

export function rankSimilar(source, found, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const sourceGenres = new Set((source.genres ?? []).map((g) => g.id))
  const pool = new Map()
  for (const { kind, label, results } of found) {
    results.forEach((raw, index) => {
      if (raw.id === source.id || raw.adult) return
      const c = pool.get(raw.id) ?? { raw, rec: 0, similar: false, themes: new Set(), director: null, cast: new Set() }
      if (kind === 'recommendations') c.rec = Math.max(c.rec, 1 - Math.min(index, 19) / 40)
      else if (kind === 'similar') c.similar = true
      else if (kind === 'theme') c.themes.add(label)
      else if (kind === 'director') c.director = label
      else if (kind === 'cast') c.cast.add(label)
      pool.set(raw.id, c)
    })
  }

  return [...pool.values()]
    .filter(({ raw, rec, similar }) => {
      if (rec || similar) return true
      // Filmography and discover hits must be released, rated by some people and not a making-of documentary.
      if (!raw.release_date || raw.release_date > today || (raw.vote_count ?? 0) < MIN_PERSON_VOTES) return false
      return sourceGenres.has(DOCUMENTARY) || !(raw.genre_ids ?? []).includes(DOCUMENTARY)
    })
    .map((c) => {
      const ids = c.raw.genre_ids ?? []
      const shared = ids.filter((id) => sourceGenres.has(id))
      const overlap = shared.length / (new Set([...ids, ...sourceGenres]).size || 1)
      const quality = (c.raw.vote_count ?? 0) >= 50 ? (c.raw.vote_average ?? 0) / 10 : 0
      const score = c.rec * 3 + (c.similar ? 1 : 0) + overlap * 4 + Math.min(c.themes.size, 3) * 2
        + (c.director ? 3 : 0) + Math.min(c.cast.size, 2) * 1.5 + quality * 1.5
      return { ...c, shared, score }
    })
    .sort((a, b) => b.score - a.score || (b.raw.popularity ?? 0) - (a.raw.popularity ?? 0) || a.raw.id - b.raw.id)
    .slice(0, MAX_RESULTS)
}

export function explainSimilar(c, genreNames) {
  const parts = []
  if (c.director) parts.push(`Also directed by ${c.director}`)
  if (c.cast.size) parts.push(`Also features ${[...c.cast].slice(0, 2).join(' and ')}`)
  if (c.themes.size) parts.push(`Shared themes: ${[...c.themes].slice(0, 2).join(', ')}`)
  const genres = c.shared.map((id) => genreNames.get(id)).filter(Boolean).slice(0, 2)
  if (genres.length) parts.push(`Shared genres: ${genres.join(', ')}`)
  if (!parts.length) return c.rec ? 'TMDB recommends it for fans of this title' : 'TMDB lists it as similar'
  return parts.slice(0, 2).join(' · ')
}

// The best rule-based matches are re-ranked together with their content similarity. Each needs its own details
// request (cached for a day), so only the top of the list gets one.
const COMPARED = 40
const AT_ONCE = 8

export async function blend(tmdb, source, ranked) {
  const top = ranked.slice(0, COMPARED)
  const details = []
  for (let i = 0; i < top.length; i += AT_ONCE) {
    details.push(...await Promise.all(top.slice(i, i + AT_ONCE).map((c) => tmdb
      .get(`/movie/${c.raw.id}`, { append_to_response: 'credits,keywords' }, DAY)
      .catch(() => null)))) // that title keeps its rule-based place and shows no percentage
  }
  const loaded = details.flatMap((d, i) => (d?.id === top[i].raw.id ? [i] : []))
  if (!loaded.length) return ranked
  const values = similarities(source, loaded.map((i) => details[i]))
  const similarity = new Map(loaded.map((index, n) => [index, values[n]]))
  const average = values.reduce((a, b) => a + b, 0) / values.length
  const bestRule = Math.max(...top.map((c) => c.score)) || 1
  const bestSimilarity = Math.max(...values) || 1
  const mixed = top.map((c, i) => ({
    ...c,
    match: Math.round((similarity.get(i) ?? 0) * 100),
    blended: 0.5 * (c.score / bestRule) + 0.5 * ((similarity.get(i) ?? average) / bestSimilarity),
  }))
  return [...mixed.sort((a, b) => b.blended - a.blended), ...ranked.slice(COMPARED)]
}

export async function findSimilar({ tmdb, id, page, genreNames, region }) {
  // A failure here (unknown movie, TMDB down) is the caller's error to report.
  const source = await tmdb.get(`/movie/${id}`, { append_to_response: 'credits,keywords' }, DAY)
  const jobs = jobsFor(tmdb, source, region)
  const settled = await Promise.allSettled(jobs.map((j) => j.load()))
  const found = settled.flatMap((r, i) => (r.status === 'fulfilled' ? [{ ...jobs[i], results: r.value ?? [] }] : []))
  if (!found.length) throw settled[0].reason
  const ranked = await blend(tmdb, source, rankSimilar(source, found))
  return {
    page,
    totalPages: Math.max(1, Math.ceil(ranked.length / PAGE_SIZE)),
    totalResults: ranked.length,
    partial: found.length < jobs.length,
    results: ranked.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
      .map((c) => ({ ...normalizeMovie(c.raw, genreNames), reason: explainSimilar(c, genreNames), ...(c.match > 0 && { match: c.match }) })),
  }
}
