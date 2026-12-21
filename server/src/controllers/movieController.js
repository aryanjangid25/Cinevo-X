import { Movie, VideoAsset } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { escapeRegex } from '../utils/text.js'
import { normalizeDetails } from '../tmdb/normalize.js'
import { hasPlayableVideo } from '../services/availability.js'
import { bodyOf, pageOf, paginationOf, paramsOf, queryOf } from '../validators/common.js'

const SORTS = {
  recent: { createdAt: -1, _id: -1 },
  newest: { releaseDate: -1, _id: -1 },
  oldest: { releaseDate: 1, _id: 1 },
  rating: { rating: -1, _id: -1 },
  title: { title: 1, _id: 1 },
}

// Storage details (video record ids) and the approving admin's id never leave the server for non-admins.
export const projection = (req) => (req.user?.role === 'admin' ? '' : '-videoAssets -availability.approvedBy')

const yearOf = (date) => (date ? new Date(date).getUTCFullYear() : undefined)

export async function listMovies(req, res) {
  const { q, genre, year, availability, featured, sort = 'recent' } = queryOf(req)
  const filter = {}
  if (q) filter.title = { $regex: escapeRegex(q), $options: 'i' }
  if (genre) filter['genres.tmdbId'] = genre
  if (year) filter.releaseYear = year
  if (availability) filter['availability.status'] = availability
  if (featured !== undefined) filter.featured = featured

  const paging = paginationOf(req)
  const [results, total] = await Promise.all([
    Movie.find(filter).select(projection(req)).sort(SORTS[sort]).skip(paging.skip).limit(paging.limit),
    Movie.countDocuments(filter),
  ])
  res.json(pageOf(results, total, paging))
}

export async function getMovie(req, res) {
  const movie = await Movie.findById(paramsOf(req).id).select(projection(req))
  if (!movie) throw new HttpError(404, 'Movie not found.')
  res.json(movie)
}

export async function getMovieByTmdbId(req, res) {
  const movie = await Movie.findOne({ tmdbId: paramsOf(req).tmdbId }).select(projection(req))
  if (!movie) throw new HttpError(404, 'Movie not found.')
  res.json(movie)
}

export async function createMovie(req, res) {
  const data = bodyOf(req)
  if (data.releaseDate && !data.releaseYear) data.releaseYear = yearOf(data.releaseDate)
  const movie = await Movie.create(data)
  res.status(201).json(movie)
}

// Create the movie from TMDB data, or refresh its TMDB fields if it already exists.
// Availability, featured flag and video references are never touched by a refresh.
export const importMovie = (tmdb) => async (req, res) => {
  const { tmdbId } = bodyOf(req)
  const raw = await tmdb.get(`/movie/${tmdbId}`)
  const m = normalizeDetails(raw)
  const fields = {
    title: m.title,
    tagline: m.tagline,
    overview: m.overview,
    posterPath: m.posterPath ?? undefined,
    backdropPath: m.backdropPath ?? undefined,
    releaseDate: m.releaseDate || undefined,
    releaseYear: m.year ?? undefined,
    runtime: m.runtime ?? undefined,
    genres: m.genres.map((g) => ({ tmdbId: g.id, name: g.name })),
    rating: m.rating,
    voteCount: m.voteCount,
  }
  const existing = await Movie.findOne({ tmdbId })
  if (existing) {
    existing.set(fields)
    await existing.save()
    return res.json(existing)
  }
  res.status(201).json(await Movie.create({ tmdbId, ...fields }))
}

export async function updateMovie(req, res) {
  const movie = await Movie.findById(paramsOf(req).id)
  if (!movie) throw new HttpError(404, 'Movie not found.')
  const data = bodyOf(req)
  if (data.releaseDate && !data.releaseYear) data.releaseYear = yearOf(data.releaseDate)
  movie.set(data)
  await movie.save()
  res.json(movie)
}

// Setting a movie "available" requires a verified, active video; metadata alone is not enough.
export async function setAvailability(req, res) {
  const movie = await Movie.findById(paramsOf(req).id)
  if (!movie) throw new HttpError(404, 'Movie not found.')
  const { status } = bodyOf(req)

  if (status === 'available') {
    if (!(await hasPlayableVideo(movie._id))) {
      throw new HttpError(409, 'This movie has no verified, active video, so it cannot be made available.')
    }
    movie.availability = { status: 'available', approvedBy: req.user._id, approvedAt: new Date() }
  } else {
    movie.availability = { status: 'unavailable' }
  }
  await movie.save()
  res.json(movie)
}

export async function deleteMovie(req, res) {
  const { id } = paramsOf(req)
  const movie = await Movie.findById(id)
  if (!movie) throw new HttpError(404, 'Movie not found.')
  if (await VideoAsset.exists({ movie: id })) {
    throw new HttpError(409, 'Delete this movie’s videos first.')
  }
  await movie.deleteOne()
  res.status(204).end()
}
