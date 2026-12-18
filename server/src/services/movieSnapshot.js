import { Movie } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { normalizeDetails } from '../tmdb/normalize.js'

// Resolves the title/poster to store next to a user's list/history/review entry.
// Prefers the local catalogue; otherwise asks TMDB (cached). Rejects ids that don't exist,
// so users cannot fill the database with junk.
export async function resolveMovieSnapshot(tmdb, tmdbId) {
  const local = await Movie.findOne({ tmdbId }).select('title posterPath releaseYear rating')
  if (local) {
    return { tmdbId, movie: local._id, title: local.title, posterPath: local.posterPath, releaseYear: local.releaseYear, rating: local.rating }
  }
  const raw = await tmdb.get(`/movie/${tmdbId}`)
  if (!raw?.id) throw new HttpError(404, 'Movie not found.')
  const m = normalizeDetails(raw)
  return { tmdbId, title: m.title, posterPath: m.posterPath, releaseYear: m.year, rating: m.rating }
}
