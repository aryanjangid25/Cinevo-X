// Converts TMDB's snake_case payloads into the small, stable shape the frontend uses.
// Image fields are TMDB *paths* (e.g. "/abc.jpg"); the browser builds full URLs from
// the image configuration served by /api/config.

const yearOf = (date) => (date ? Number(date.slice(0, 4)) || null : null)

export function normalizeMovie(raw, genreMap = new Map()) {
  const genres = raw.genres
    ? raw.genres.map(({ id, name }) => ({ id, name }))
    : (raw.genre_ids ?? []).filter((id) => genreMap.has(id)).map((id) => ({ id, name: genreMap.get(id) }))

  return {
    id: raw.id,
    title: raw.title || raw.original_title || 'Untitled',
    overview: raw.overview || '',
    posterPath: raw.poster_path || null,
    backdropPath: raw.backdrop_path || null,
    releaseDate: raw.release_date || null,
    year: yearOf(raw.release_date),
    rating: typeof raw.vote_average === 'number' ? Math.round(raw.vote_average * 10) / 10 : 0,
    voteCount: raw.vote_count ?? 0,
    genres,
  }
}

export function normalizeDetails(raw) {
  const crew = raw.credits?.crew ?? []
  const cast = raw.credits?.cast ?? []
  return {
    ...normalizeMovie(raw),
    tagline: raw.tagline || '',
    runtime: raw.runtime || null,
    status: raw.status || '',
    directors: crew.filter((p) => p.job === 'Director').map((p) => p.name),
    cast: cast.slice(0, 12).map((p) => ({
      id: p.id,
      name: p.name,
      character: p.character || '',
      profilePath: p.profile_path || null,
    })),
  }
}

// TMDB refuses to serve beyond page 500 for list endpoints.
export const MAX_PAGE = 500

export function normalizePage(raw, genreMap) {
  return {
    page: raw.page ?? 1,
    totalPages: Math.min(raw.total_pages ?? 1, MAX_PAGE),
    totalResults: raw.total_results ?? 0,
    results: (raw.results ?? []).map((m) => normalizeMovie(m, genreMap)),
  }
}

export function normalizeImageConfig(raw) {
  const images = raw.images ?? {}
  return {
    baseUrl: images.secure_base_url,
    posterSizes: images.poster_sizes ?? [],
    backdropSizes: images.backdrop_sizes ?? [],
    profileSizes: images.profile_sizes ?? [],
  }
}
