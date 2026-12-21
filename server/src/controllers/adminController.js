import { Movie, VideoAsset } from '../models/index.js'
import { TMDB_IMAGE_PATH } from '../models/plugins.js'
import { buildAnalytics, buildOverview } from '../services/adminStats.js'
import { escapeRegex } from '../utils/text.js'
import { pageOf, paginationOf, paramsOf, queryOf } from '../validators/common.js'

export const overview = (storage) => async (_req, res) => res.json(await buildOverview(storage))
export const analytics = async (_req, res) => res.json(await buildAnalytics())

const SORTS = {
  recent: { createdAt: -1, _id: -1 },
  title: { title: 1, _id: 1 },
  plays: { playCount: -1, _id: -1 },
  rating: { rating: -1, _id: -1 },
  newest: { releaseDate: -1, _id: -1 },
}

// The admin's movie table: every catalogue movie (published or not) with how many videos it has.
export async function listMovies(req, res) {
  const { q, availability, featured, sort = 'recent' } = queryOf(req)
  const filter = {}
  if (q) filter.title = { $regex: escapeRegex(q), $options: 'i' }
  if (availability) filter['availability.status'] = availability
  if (featured !== undefined) filter.featured = featured

  const paging = paginationOf(req)
  const [movies, total] = await Promise.all([
    Movie.find(filter).select('-videoAssets').sort(SORTS[sort]).skip(paging.skip).limit(paging.limit),
    Movie.countDocuments(filter),
  ])
  const counts = await VideoAsset.aggregate([
    { $match: { movie: { $in: movies.map((m) => m._id) } } },
    { $group: {
      _id: '$movie',
      videos: { $sum: 1 },
      playable: { $sum: { $cond: [{ $and: [{ $eq: ['$isActive', true] }, { $eq: ['$verification.status', 'verified'] }, { $ne: ['$upload.status', 'uploading'] }] }, 1, 0] } },
    } },
  ])
  const byMovie = new Map(counts.map((c) => [String(c._id), c]))
  const results = movies.map((m) => ({
    ...m.toJSON(),
    videoCount: byMovie.get(String(m._id))?.videos ?? 0,
    playableVideoCount: byMovie.get(String(m._id))?.playable ?? 0,
  }))
  res.json(pageOf(results, total, paging))
}

// Poster and backdrop choices for the movie editor, straight from TMDB's own image list for that film.
// Only paths that pass the same check the Movie model applies are returned.
export const tmdbImages = (tmdb) => async (req, res) => {
  const { tmdbId } = paramsOf(req)
  const data = await tmdb.get(`/movie/${tmdbId}/images`, { include_image_language: 'en,null' })
  const pick = (list) => (list ?? [])
    .filter((i) => typeof i.file_path === 'string' && TMDB_IMAGE_PATH.test(i.file_path))
    .sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0))
    .slice(0, 24)
    .map((i) => ({ path: i.file_path, width: i.width ?? null, height: i.height ?? null, language: i.iso_639_1 ?? null }))
  res.set('Cache-Control', 'private, max-age=300')
  res.json({ posters: pick(data.posters), backdrops: pick(data.backdrops) })
}

