import { Movie, Subtitle, VideoAsset } from '../models/index.js'
import { qualityRank } from '../media/evaluate.js'
import { PLAYABLE_ASSET } from '../services/availability.js'
import { AVAILABLE_MOVIE } from '../services/playback.js'
import { escapeRegex } from '../utils/text.js'
import { pageOf, paginationOf, paramsOf, queryOf } from '../validators/common.js'

const SORTS = {
  recent: { 'availability.approvedAt': -1, _id: -1 },
  rating: { rating: -1, _id: -1 },
  newest: { releaseDate: -1, _id: -1 },
  title: { title: 1, _id: 1 },
}

// The best playable video of each movie, in one query: [{ movie, quality, durationSeconds, assets }]
async function playableSummary(movieIds) {
  const rows = await VideoAsset.aggregate([
    { $match: { ...PLAYABLE_ASSET, ...(movieIds ? { movie: { $in: movieIds } } : {}) } },
    { $group: { _id: '$movie', qualities: { $addToSet: '$quality' }, assets: { $push: { id: '$_id', quality: '$quality', duration: '$durationSeconds' } } } },
  ])
  return new Map(rows.map((r) => {
    const best = [...r.assets].sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality))[0]
    return [String(r._id), { quality: best.quality, durationSeconds: best.duration ?? null, assetIds: r.assets.map((a) => a.id) }]
  }))
}

// TMDB-shaped, so every existing movie component (cards, carousels, grids) can show it unchanged.
const toCard = (movie, summary, subtitled) => ({
  id: movie.tmdbId,
  title: movie.title,
  overview: movie.overview,
  posterPath: movie.posterPath ?? null,
  backdropPath: movie.backdropPath ?? null,
  releaseDate: movie.releaseDate ? movie.releaseDate.toISOString().slice(0, 10) : null,
  year: movie.releaseYear ?? null,
  rating: movie.rating,
  voteCount: movie.voteCount,
  runtime: movie.runtime ?? null,
  genres: movie.genres.map((g) => ({ id: g.tmdbId, name: g.name })),
  available: true,
  quality: summary.quality, // only ever a verified quality label
  durationSeconds: summary.durationSeconds,
  hasSubtitles: subtitled,
  credit: movie.credit || null,
})

const subtitledAssets = async (assetIds) => new Set((await Subtitle.distinct('videoAsset', { videoAsset: { $in: assetIds } })).map(String))

// Public: the "Currently available" catalogue.
export async function listAvailable(req, res) {
  const { q, genre, year, sort = 'recent' } = queryOf(req)
  const playable = await playableSummary()
  const filter = { ...AVAILABLE_MOVIE, _id: { $in: [...playable.keys()] } }
  if (q) filter.title = { $regex: escapeRegex(q), $options: 'i' }
  if (genre) filter['genres.tmdbId'] = genre
  if (year) filter.releaseYear = year

  const paging = paginationOf(req)
  const [movies, total] = await Promise.all([
    Movie.find(filter).select('-videoAssets').sort(SORTS[sort]).skip(paging.skip).limit(paging.limit),
    Movie.countDocuments(filter),
  ])
  const subtitled = await subtitledAssets(movies.flatMap((m) => playable.get(String(m._id)).assetIds))
  const results = movies.map((m) => {
    const summary = playable.get(String(m._id))
    return toCard(m, summary, summary.assetIds.some((id) => subtitled.has(String(id))))
  })
  res.set('Cache-Control', 'public, max-age=30')
  res.json(pageOf(results, total, paging))
}

// Public: just the TMDB ids, so any movie card in the app can show an "Available" badge.
export async function availableIds(_req, res) {
  const playable = await playableSummary()
  const movies = await Movie.find({ ...AVAILABLE_MOVIE, _id: { $in: [...playable.keys()] } }).select('tmdbId').limit(5000)
  res.set('Cache-Control', 'public, max-age=30')
  res.json({ ids: movies.map((m) => m.tmdbId) })
}

// Public: is this one movie watchable right now? (Used by the details page.)
export async function availableStatus(req, res) {
  const movie = await Movie.findOne({ tmdbId: paramsOf(req).tmdbId, ...AVAILABLE_MOVIE }).select('-videoAssets')
  const summary = movie && (await playableSummary([movie._id])).get(String(movie._id))
  res.set('Cache-Control', 'public, max-age=15')
  if (!movie || !summary) return res.json({ available: false })
  const subtitled = await subtitledAssets(summary.assetIds)
  res.json(toCard(movie, summary, summary.assetIds.some((id) => subtitled.has(String(id)))))
}
