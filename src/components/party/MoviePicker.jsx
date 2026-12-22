import { useState } from 'react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import Poster from '../movie/Poster'
import ErrorState from '../ui/ErrorState'
import useApi from '../../hooks/useApi'
import useDebouncedValue from '../../hooks/useDebouncedValue'
import { inputClass } from './styles'

// Lists only /available: movies with a verified, approved, active video. The server checks again on submit.
export default function MoviePicker({ open, onClose, onConfirm, confirmLabel, busy, children }) {
  const [text, setText] = useState('')
  const [page, setPage] = useState(1)
  const [movie, setMovie] = useState(null)
  const q = useDebouncedValue(text.trim(), 350)
  const { data, error, loading, retry } = useApi('/available', { q, page, limit: 12 }, { enabled: open })

  return (
    <Modal open={open} onClose={onClose} title="Choose a movie" size="lg">
      <input type="search" value={text} maxLength={100} aria-label="Search available movies" placeholder="Search available movies" className={inputClass}
        onChange={(e) => { setText(e.target.value); setPage(1) }} />
      {error && <ErrorState error={error} onRetry={retry} compact />}
      {loading && <p className="py-8 text-center text-muted">Loading movies…</p>}
      {data && !data.results.length && <p className="py-8 text-center text-muted">No movies available to watch match that.</p>}
      <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
        {data?.results.map((m) => (
          <button key={m.id} type="button" onClick={() => setMovie(m)} aria-pressed={movie?.id === m.id} aria-label={m.title}
            className={`aspect-[2/3] overflow-hidden rounded-lg ring-2 transition hover:brightness-110 ${movie?.id === m.id ? 'ring-amber' : 'ring-transparent'}`}>
            <Poster movie={m} sizes="120px" />
          </button>
        ))}
      </div>
      {data?.totalPages > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3 text-sm text-muted">
          <Button variant="ghost" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
          {page} / {data.totalPages}
          <Button variant="ghost" size="sm" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
      {movie && (
        <div className="mt-4 border-t border-line pt-4">
          <p className="font-display text-lg font-bold">{movie.title} <span className="text-sm text-muted">{movie.year}</span></p>
          <p className="text-sm text-muted">{[movie.genres.map((g) => g.name).join(', '), movie.runtime && `${movie.runtime} min`].filter(Boolean).join(' · ')}</p>
          <p className="mt-1 line-clamp-2 text-sm text-muted">{movie.overview}</p>
          {children}
          <Button className="mt-4 w-full" disabled={busy} onClick={() => onConfirm(movie)}>{confirmLabel}</Button>
        </div>
      )}
    </Modal>
  )
}
