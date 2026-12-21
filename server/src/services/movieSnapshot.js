import { Movie } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { normalizeDetails } from '../tmdb/normalize.js'

const isoDay = (date) => (date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : undefined)

// Resolves the movie details to store next to a user's list/history entry, so those pages render
// without asking TMDB again and recommendations know each title's genres.
// Prefers the local catalogue; otherwise asks TMDB (cached). Rejects ids that don't exist,
// so users cannot fill the database with junk.
export async function resolveMovieSnapshot(tmdb, tmdbId) {
  const local = await Movie.findOne({ tmdbId }).select('title overview posterPath releaseDate releaseYear rating voteCount genres')
  if (local) {
    return {
      tmdbId,
      movie: local._id,
      title: local.title,
      overview: local.overview,
      posterPath: local.posterPath,
      releaseDate: isoDay(local.releaseDate),
      releaseYear: local.releaseYear,
      rating: local.rating,
      voteCount: local.voteCount,
      genres: local.genres.map((g) => ({ tmdbId: g.tmdbId, name: g.name })),
    }
  }
  const raw = await tmdb.get(`/movie/${tmdbId}`)
  if (!raw?.id) throw new HttpError(404, 'Movie not found.')
  const m = normalizeDetails(raw)
  return {
    tmdbId,
    title: m.title,
    overview: m.overview.slice(0, 5000),
    posterPath: m.posterPath,
    releaseDate: m.releaseDate || undefined,
    releaseYear: m.year,
    rating: m.rating,
    voteCount: m.voteCount,
    genres: m.genres.slice(0, 20).map((g) => ({ tmdbId: g.id, name: g.name })),
  }
}
