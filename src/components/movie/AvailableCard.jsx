import { Link } from 'react-router-dom'
import { Captions, Play, Star } from 'lucide-react'
import Poster from './Poster'
import ListButton from './ListButton'
import AvailableBadge from './AvailableBadge'
import { formatRating, formatYear } from '../../lib/format'

// A card in the "Currently available" section: poster, title, genre, year, the VERIFIED quality, an Available badge
// and a Watch now button. Takes the shape returned by GET /api/available (same fields as every other movie card).
export default function AvailableCard({ movie }) {
  const watch = `/watch/${movie.id}`
  const genres = movie.genres.slice(0, 2).map((g) => g.name).join(' · ')

  return (
    <article className="group relative min-w-0">
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-surface ring-1 ring-white/10 transition duration-200 group-hover:shadow-lg group-hover:shadow-black/60 group-hover:ring-white/35">
        <Link to={`/movie/${movie.id}`} aria-label={`${movie.title}, open details`} className="block h-full">
          <Poster movie={movie} className="transition duration-300 group-hover:scale-[1.03]" />
        </Link>
        <AvailableBadge className="pointer-events-none absolute left-2 top-2" />
        <div className="absolute right-2 top-2 transition [@media(hover:hover)]:opacity-0 group-hover:opacity-100! group-focus-within:opacity-100!">
          <ListButton movie={movie} compact />
        </div>
        <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5">
          <span className="rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-extrabold text-amber backdrop-blur" title="Verified video quality">{movie.quality}</span>
          {movie.hasSubtitles && <span className="grid h-5 place-items-center rounded bg-black/75 px-1 text-cream backdrop-blur" title="Subtitles available"><Captions size={13} aria-label="Subtitles available" /></span>}
        </div>
      </div>
      <h3 className="mt-2.5 truncate font-sans text-sm font-bold" title={movie.title}>
        <Link to={`/movie/${movie.id}`} className="hover:text-amber">{movie.title}</Link>
      </h3>
      <p className="flex items-center gap-1 text-xs text-muted">
        <Star size={12} className="shrink-0 text-amber" fill="currentColor" />
        <span className="truncate">{[formatRating(movie), formatYear(movie), genres].filter(Boolean).join(' · ')}</span>
      </p>
      <Link to={watch} aria-label={`Watch now: ${movie.title}`} className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-amber text-sm font-bold text-ink transition hover:brightness-110 active:scale-95">
        <Play size={14} fill="currentColor" aria-hidden="true" /> Watch now
      </Link>
    </article>
  )
}
