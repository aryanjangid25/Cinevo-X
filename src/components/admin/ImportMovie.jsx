import { useState } from 'react'
import { Loader2, Plus, Search } from 'lucide-react'
import Button from '../ui/Button'
import ErrorState from '../ui/ErrorState'
import Poster from '../movie/Poster'
import { useToast } from '../../context/ToastContext'
import useApi from '../../hooks/useApi'
import useDebouncedValue from '../../hooks/useDebouncedValue'
import { api, ApiError } from '../../lib/api'
import { field } from './styles'

// Adds a real TMDB movie to the CineVerse catalogue. A movie that is already there is left alone: re-importing would
// overwrite the admin's own edits (poster, genres, title...), so we check first.
export default function ImportMovie({ onImported }) {
  const { notify } = useToast()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(null)
  const q = useDebouncedValue(text.trim(), 400)
  const byId = /^\d{1,9}$/.test(text.trim())
  const search = useApi('/movies/search', { q }, { enabled: q.length > 1 && !/^\d+$/.test(q) })

  const add = async (tmdbId, title) => {
    setBusy(tmdbId)
    try {
      let exists = true
      try { await api(`/catalog/movies/tmdb/${tmdbId}`) } catch (err) { if (err instanceof ApiError && err.status === 404) exists = false; else throw err }
      if (exists) { notify(`${title ?? 'That movie'} is already in your catalogue.`); return }
      const movie = await api('/catalog/movies/import', { method: 'POST', body: { tmdbId } })
      notify(`Added ${movie.title}.`)
      onImported(movie)
    } catch (err) { notify(err.message, { type: 'error' }) } finally { setBusy(null) }
  }

  const results = search.data?.results ?? []
  const waiting = q.length > 1 && !/^\d+$/.test(q) && (search.loading || q !== text.trim())

  return (
    <div>
      <label htmlFor="tmdb-search" className="mb-1.5 block text-sm font-bold">Search TMDB by title, or type a TMDB id</label>
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input id="tmdb-search" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: Inception" autoComplete="off" className={`${field} pl-11`} />
      </div>

      <div className="mt-4 min-h-24" aria-live="polite">
        {byId && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-raised p-3">
            <p className="min-w-0 text-sm">Add the movie with TMDB id <strong>{text.trim()}</strong></p>
            <Button size="sm" onClick={() => add(Number(text.trim()))} disabled={busy !== null}>{busy === Number(text.trim()) ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Add</Button>
          </div>
        )}
        {search.error && !byId ? <ErrorState compact error={search.error} title="Search failed" onRetry={search.retry} /> : waiting && !byId ? (
          <div className="space-y-2" aria-busy="true" aria-label="Searching">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-raised" />)}</div>
        ) : q.length > 1 && !byId && results.length === 0 && !search.loading ? (
          <p className="py-6 text-center text-muted">No movies found for “{q}”.</p>
        ) : (
          <ul className="space-y-2">
            {!byId && results.slice(0, 8).map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-xl border border-line bg-raised p-3">
                <div className="h-[4.5rem] w-12 shrink-0 overflow-hidden rounded-lg bg-surface"><Poster movie={m} sizes="48px" /></div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{m.title}</p>
                  <p className="text-sm text-muted">{m.year ?? 'Release date unknown'} · TMDB {m.id}</p>
                </div>
                <Button size="sm" onClick={() => add(m.id, m.title)} disabled={busy !== null} aria-label={`Add ${m.title}`}>
                  {busy === m.id ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Add
                </Button>
              </li>
            ))}
          </ul>
        )}
        {!q && !byId && <p className="py-6 text-center text-muted">Movie details, posters and ratings are copied from TMDB. You can edit them afterwards.</p>}
      </div>
    </div>
  )
}
