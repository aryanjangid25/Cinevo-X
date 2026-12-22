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

// Saved entries from older versions may only know the year, so fall back to it rather than printing "TBA".
export const formatRelease = (movie) => (movie.releaseDate ? formatDate(movie.releaseDate) : movie.year ? String(movie.year) : 'TBA')

export const formatYear = (movie) => movie.releaseDate?.slice(0, 4) || (movie.year ? String(movie.year) : 'TBA')

// 3725 -> "1:02:05", 605 -> "10:05"
export function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

const UNITS = [['day', 86_400], ['hour', 3_600], ['minute', 60]]
// "just now", "5 minutes ago", "yesterday", "3 days ago"; older than a month falls back to the date.
export function timeAgo(iso, now = Date.now()) {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ''
  const seconds = Math.round((now - then) / 1000)
  if (seconds < 45) return 'just now'
  if (seconds >= 30 * 86_400) return new Date(then).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  for (const [unit, size] of UNITS) {
    if (seconds >= size) return formatter.format(-Math.floor(seconds / size), unit)
  }
  return formatter.format(-Math.max(1, Math.floor(seconds / 60)), 'minute')
}

// 1536 -> "1.5 KB", 5368709120 -> "5 GB"
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '-'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes
  let i = -1
  do { value /= 1024; i += 1 } while (value >= 1024 && i < units.length - 1)
  return `${value >= 100 || Number.isInteger(value) ? Math.round(value) : value.toFixed(1)} ${units[i]}`
}

// 125 -> "2m 5s", 3700 -> "1h 1m"; null when unknown.
export function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return null
  const s = Math.round(seconds)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
