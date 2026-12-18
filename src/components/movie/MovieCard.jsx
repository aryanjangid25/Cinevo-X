import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Info, Star } from 'lucide-react'
import Poster from './Poster'
import ListButton from './ListButton'
import MovieMeta from './MovieMeta'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import { formatDate, formatRating } from '../../lib/format'

export default function MovieCard({ movie }) {
  const [preview, setPreview] = useState(false)
  const to = `/movie/${movie.id}`

  return (
    <article className="group relative min-w-0">
      <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-surface ring-1 ring-white/10 transition duration-300 group-hover:-translate-y-1 group-hover:shadow-xl group-hover:shadow-ember/20 group-hover:ring-amber/60">
        <Link to={to} aria-label={`${movie.title}, open details`} className="block h-full">
          <Poster movie={movie} className="transition duration-500 group-hover:scale-105" />
        </Link>
        {/* Always visible on touch screens; revealed on hover or keyboard focus elsewhere */}
        <div className="absolute right-2 top-2 flex flex-col gap-2 transition [@media(hover:hover)]:opacity-0 group-hover:opacity-100! group-focus-within:opacity-100!">
          <ListButton movie={movie} compact />
          <button type="button" onClick={() => setPreview(true)} aria-label={`Quick view ${movie.title}`} title="Quick view"
            className="grid size-9 place-items-center rounded-full bg-black/60 text-white backdrop-blur transition hover:scale-110">
            <Info size={18} />
          </button>
        </div>
      </div>
      <h3 className="mt-2 truncate text-sm font-bold" title={movie.title}>
        <Link to={to} className="hover:text-amber">{movie.title}</Link>
      </h3>
      <p className="flex items-center gap-1 text-xs text-muted">
        <Star size={12} className="shrink-0 text-amber" fill="currentColor" />
        <span>{formatRating(movie)}</span>
        <span aria-hidden="true">·</span>
        <span className="truncate">{formatDate(movie.releaseDate)}</span>
      </p>
      {preview && (
        <Modal open onClose={() => setPreview(false)} title={movie.title}>
          <MovieMeta movie={movie} />
          <p className="my-4 leading-relaxed">{movie.overview || 'No synopsis is available for this title yet.'}</p>
          <div className="flex flex-wrap gap-3">
            <Button to={to}>View details</Button>
            <ListButton movie={movie} />
          </div>
        </Modal>
      )}
    </article>
  )
}
