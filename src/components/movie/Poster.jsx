import { Film } from 'lucide-react'
import TmdbImage from '../ui/TmdbImage'

const WIDTHS = [185, 342, 500]

function NoPoster({ title }) {
  return (
    <div role="img" aria-label={`${title} (no poster available)`} className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-b from-raised to-surface p-4 text-center">
      <Film size={28} className="text-amber" />
      <span className="font-display text-sm font-bold leading-tight text-cream/90">{title}</span>
    </div>
  )
}

// `sizes` tells the browser how wide the poster renders, so it downloads the right file.
export default function Poster({ movie, className = '', sizes = '(min-width: 1024px) 200px, (min-width: 640px) 180px, 45vw', priority = false }) {
  return (
    <TmdbImage kind="poster" path={movie.posterPath} widths={WIDTHS} sizes={sizes} alt={`${movie.title} poster`}
      className={className} priority={priority} fallback={<NoPoster title={movie.title} />} />
  )
}
