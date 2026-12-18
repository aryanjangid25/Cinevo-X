export const formatRuntime = (min) => (min ? `${Math.floor(min / 60)}h ${min % 60}m` : '')

export function formatDate(iso) {
  if (!iso) return 'TBA'
  // Parse as local midnight so the day never shifts with the viewer's timezone.
  const date = new Date(`${iso}T00:00:00`)
  return Number.isNaN(date.getTime()) ? 'TBA' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

// TMDB reports 0 for titles nobody has rated yet (typical for upcoming films).
export const hasRating = (movie) => movie.voteCount > 0 && movie.rating > 0
export const formatRating = (movie) => (hasRating(movie) ? movie.rating.toFixed(1) : 'NR')
