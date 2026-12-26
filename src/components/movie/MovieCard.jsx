import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Info, Play, Star, X } from 'lucide-react'
import AvailableBadge from './AvailableBadge'
import { useAvailability } from '../../context/AvailabilityContext'
import Poster from './Poster'
import ListButton from './ListButton'
import MovieMeta from './MovieMeta'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import { formatRating, formatYear, hasRating } from '../../lib/format'

function MatchBar({ value, className }) {
  return (
    <div className={className}>
      <p className="font-bold text-amber">{value}% similar</p>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <div className="bar-grow h-full rounded-full bg-amber" style={{ width: `${value}%` }} />
      </div>
    </div>
  )
}

// Optional extras, used by Continue Watching and Watch History:
//   movie.progress (0..1)  draws a progress bar over the poster
//   movie.caption          replaces the rating/date line (e.g. "Watched yesterday")
//   movie.reason           an extra line saying why it is recommended
//   movie.match            content similarity in percent (Find Similar Movies)
//   watchButton            a visible Watchlist button under the card
//   onRemove(movie)        shows a remove button; `removeLabel` names the action for screen readers
export default function MovieCard({ movie, onRemove, removeLabel = 'Remove', watchButton = false }) {
  const [preview, setPreview] = useState(false)
  const { isAvailable } = useAvailability()
  const available = movie.available ?? isAvailable(movie.id)
  const to = `/movie/${movie.id}`
  const percent = Math.round((movie.progress ?? 0) * 100)

  return (
    <article className="group relative min-w-0">
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-surface ring-1 ring-white/10 transition duration-200 group-hover:shadow-lg group-hover:shadow-black/60 group-hover:ring-white/35">
        <Link to={to} aria-label={`${movie.title}, open details`} className="block h-full">
          <Poster movie={movie} className="transition duration-300 group-hover:scale-[1.03]" />
        </Link>
        {available && <AvailableBadge className="pointer-events-none absolute left-2 top-2" />}
        {movie.progress != null && (
          <div role="progressbar" aria-label={`${movie.title}: ${percent}% watched`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1.5 bg-black/70">
            <div className="h-full bg-amber" style={{ width: `${percent}%` }} />
          </div>
        )}
        {/* Always visible on touch screens; revealed on hover or keyboard focus elsewhere */}
        <div className="absolute right-2 top-2 flex flex-col gap-2 transition [@media(hover:hover)]:opacity-0 group-hover:opacity-100! group-focus-within:opacity-100!">
          {onRemove && (
            <button type="button" onClick={() => onRemove(movie)} aria-label={`${removeLabel}: ${movie.title}`} title={removeLabel}
              className="grid size-9 place-items-center rounded-full bg-black/60 text-white backdrop-blur transition hover:scale-110 hover:bg-red-600">
              <X size={18} />
            </button>
          )}
          <ListButton movie={movie} compact />
          <button type="button" onClick={() => setPreview(true)} aria-label={`Quick view ${movie.title}`} title="Quick view"
            className="grid size-9 place-items-center rounded-full bg-black/60 text-white backdrop-blur transition hover:scale-110">
            <Info size={18} />
          </button>
        </div>
      </div>
      <h3 className="mt-2.5 truncate font-sans text-sm font-bold" title={movie.title}>
        <Link to={to} className="hover:text-amber">{movie.title}</Link>
      </h3>
      {movie.caption ? <p className="truncate text-xs text-muted">{movie.caption}</p> : (
        <p className="flex items-center gap-1 text-xs text-muted">
          {hasRating(movie) && <><Star size={12} className="shrink-0 text-amber" fill="currentColor" aria-label="Rating" /><span className="mr-1">{formatRating(movie)}</span></>}
          <span className="truncate">{[formatYear(movie), movie.genres?.[0]?.name].filter(Boolean).join(' · ')}</span>
        </p>
      )}
      {movie.match > 0 && <MatchBar value={movie.match} className="mt-1 text-xs" />}
      {movie.reason && <p className="mt-0.5 line-clamp-2 text-xs text-cream/70" title={movie.reason}>{movie.reason}</p>}
      {watchButton && <div className="mt-2"><ListButton movie={movie} short /></div>}
      {preview && (
        <Modal open onClose={() => setPreview(false)} title={movie.title}>
          <MovieMeta movie={movie} />
          {movie.match > 0 && <MatchBar value={movie.match} className="mt-3 text-sm" />}
          {movie.reason && <p className="mt-3 text-sm font-bold text-amber">{movie.reason}</p>}
          <p className="my-4 leading-relaxed">{movie.overview || 'No synopsis is available for this title yet.'}</p>
          <div className="flex flex-wrap gap-3">
            {available && <Button to={`/watch/${movie.id}`}><Play size={16} fill="currentColor" /> Watch now</Button>}
            <Button to={to} variant={available ? 'secondary' : 'primary'}>View details</Button>
            <ListButton movie={movie} />
          </div>
        </Modal>
      )}
    </article>
  )
}
