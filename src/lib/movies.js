import { timeAgo } from './format.js'
import { progressFraction } from './progress.js'

// My List and watch-history entries come back in the server's storage shape (TMDB id in `tmdbId`,
// `genres: [{tmdbId, name}]`). The movie components all expect the TMDB-style shape used everywhere else.
export const savedToMovie = (item) => ({
  id: item.tmdbId,
  title: item.title,
  overview: item.overview ?? '',
  posterPath: item.posterPath ?? null,
  backdropPath: null,
  releaseDate: item.releaseDate ?? null,
  year: item.releaseYear ?? null,
  rating: item.rating ?? 0,
  voteCount: item.voteCount ?? 0,
  genres: (item.genres ?? []).map((g) => ({ id: g.tmdbId, name: g.name })),
})

// History entry -> a movie that also carries what the card needs to show playback progress.
export const historyToMovie = (entry) => ({
  ...savedToMovie(entry),
  progress: entry.completed ? 1 : progressFraction(entry),
  caption: `${entry.completed ? 'Finished' : 'Watched'} ${timeAgo(entry.lastWatchedAt)}`,
})

export const GRID_CLASS = 'grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
