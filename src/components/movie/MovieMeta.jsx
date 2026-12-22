import { Star } from 'lucide-react'
import { formatRating, formatRelease, formatRuntime, hasRating } from '../../lib/format'

export default function MovieMeta({ movie, className = '' }) {
  const runtime = formatRuntime(movie.runtime)
  return (
    <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted ${className}`}>
      {hasRating(movie) && <span className="flex items-center gap-1 font-bold text-amber"><Star size={15} fill="currentColor" />{formatRating(movie)}</span>}
      <span>{formatRelease(movie)}</span>
      {runtime && <span>{runtime}</span>}
      {movie.genres?.length > 0 && <span>{movie.genres.map((g) => g.name).join(' · ')}</span>}
    </p>
  )
}
