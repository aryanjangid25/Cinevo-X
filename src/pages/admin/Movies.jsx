import { useState } from 'react'
import { Eye, EyeOff, Loader2, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react'
import Button from '../../components/ui/Button'
import ErrorState from '../../components/ui/ErrorState'
import Modal from '../../components/ui/Modal'
import PageHeader from '../../components/ui/PageHeader'
import ImportMovie from '../../components/admin/ImportMovie'
import MovieEditor from '../../components/admin/MovieEditor'
import Pager from '../../components/admin/Pager'
import { chipOff, chipOn, field } from '../../components/admin/styles'
import Poster from '../../components/movie/Poster'
import { useToast } from '../../context/ToastContext'
import useApi from '../../hooks/useApi'
import useDebouncedValue from '../../hooks/useDebouncedValue'
import useDocumentTitle from '../../hooks/useDocumentTitle'
import { api } from '../../lib/api'
import { formatRating } from '../../lib/format'

const SORTS = [['recent', 'Recently added'], ['title', 'Title A to Z'], ['plays', 'Most played'], ['rating', 'Highest rated'], ['newest', 'Newest release']]

function MovieRow({ movie, onEdit, onDelete, onChanged }) {
  const { notify } = useToast()
  const [busy, setBusy] = useState(null)
  const published = movie.availability?.status === 'available'
  const canPublish = movie.playableVideoCount > 0

  const run = async (name, request, message) => {
    setBusy(name)
    try { await request(); notify(message); onChanged() } catch (err) { notify(err.message, { type: 'error' }) } finally { setBusy(null) }
  }
  const toggleFeatured = () => run('featured',
    () => api(`/catalog/movies/${movie.id}`, { method: 'PATCH', body: { featured: !movie.featured } }),
    movie.featured ? `${movie.title} removed from the featured list.` : `${movie.title} is now featured on the home page.`)
  const setPublished = (status) => run('publish',
    () => api(`/catalog/movies/${movie.id}/availability`, { method: 'PATCH', body: { status } }),
    status === 'available' ? `${movie.title} is now available to watch.` : `${movie.title} is no longer shown as available.`)

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
      <div className="h-[4.5rem] w-12 shrink-0 overflow-hidden rounded-lg bg-raised"><Poster movie={movie} sizes="48px" /></div>
      <div className="min-w-0 flex-1 basis-48">
        <p className="truncate font-bold">{movie.title}{movie.releaseYear && <span className="font-normal text-muted"> ({movie.releaseYear})</span>}</p>
        <p className="truncate text-sm text-muted">{movie.genres.map((g) => g.name).join(', ') || 'No genres'} · rated {formatRating({ ...movie })} · {movie.playCount} play{movie.playCount === 1 ? '' : 's'}</p>
        <p className="mt-1.5 flex flex-wrap gap-2">
          <span className={published ? chipOn : chipOff}>{published ? 'Available' : 'Unavailable'}</span>
          {movie.featured && <span className={chipOn}>Featured</span>}
          <span className={chipOff}>{movie.videoCount} video{movie.videoCount === 1 ? '' : 's'}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={toggleFeatured} disabled={busy !== null} aria-pressed={movie.featured}>
          {busy === 'featured' ? <Loader2 size={16} className="animate-spin" /> : <Star size={16} fill={movie.featured ? 'currentColor' : 'none'} />} {movie.featured ? 'Unfeature' : 'Feature'}
        </Button>
        {published
          ? <Button size="sm" variant="secondary" onClick={() => setPublished('unavailable')} disabled={busy !== null}>{busy === 'publish' ? <Loader2 size={16} className="animate-spin" /> : <EyeOff size={16} />} Make unavailable</Button>
          : <Button size="sm" variant="secondary" onClick={() => setPublished('available')} disabled={busy !== null || !canPublish} title={canPublish ? undefined : 'Needs a verified video with playback turned on (see Videos)'}>
            {busy === 'publish' ? <Loader2 size={16} className="animate-spin" /> : <Eye size={16} />} Make available
          </Button>}
        <Button size="sm" variant="ghost" onClick={() => onEdit(movie)} aria-label={`Edit ${movie.title}`}><Pencil size={16} /> Edit</Button>
        <Button size="sm" variant="ghost" onClick={() => onDelete(movie)} aria-label={`Delete ${movie.title}`}><Trash2 size={16} /> Delete</Button>
      </div>
    </li>
  )
}

export default function Movies() {
  useDocumentTitle('Admin · Movies')
  const { notify } = useToast()
  const [filters, setFilters] = useState({ q: '', availability: '', featured: '', sort: 'recent' })
  const [page, setPage] = useState(1)
  const [version, setVersion] = useState(0)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const q = useDebouncedValue(filters.q.trim(), 350)
  const list = useApi('/admin/movies', { q, availability: filters.availability, featured: filters.featured, sort: filters.sort, page, limit: 10, v: version })
  const refresh = () => setVersion((v) => v + 1)
  const setFilter = (name, value) => { setFilters((f) => ({ ...f, [name]: value })); setPage(1) }
  const filtered = Boolean(q || filters.availability || filters.featured)

  const remove = async () => {
    setBusy(true)
    try {
      await api(`/catalog/movies/${deleting.id}`, { method: 'DELETE' })
      notify(`Deleted ${deleting.title}.`)
      setDeleting(null); refresh()
    } catch (err) { notify(err.message, { type: 'error' }) } finally { setBusy(false) }
  }

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Movies" subtitle="Add movies from TMDB, edit what viewers see, feature them and control availability." />
        <Button onClick={() => setAdding(true)}><Plus size={18} /> Add movie</Button>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input type="search" aria-label="Search your catalogue" placeholder="Search your catalogue" value={filters.q} onChange={(e) => setFilter('q', e.target.value)} className={`${field} pl-11`} />
        </div>
        <select aria-label="Filter by availability" value={filters.availability} onChange={(e) => setFilter('availability', e.target.value)} className={field}>
          <option value="">All availability</option><option value="available">Available</option><option value="unavailable">Unavailable</option>
        </select>
        <select aria-label="Filter by featured" value={filters.featured} onChange={(e) => setFilter('featured', e.target.value)} className={field}>
          <option value="">Featured or not</option><option value="true">Featured only</option><option value="false">Not featured</option>
        </select>
        <select aria-label="Sort movies" value={filters.sort} onChange={(e) => setFilter('sort', e.target.value)} className={field}>
          {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      {list.error ? <ErrorState error={list.error} title="Could not load movies" onRetry={list.retry} /> : list.loading && !list.data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading movies">{Array.from({ length: 5 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-surface" />)}</div>
      ) : list.data.results.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line p-10 text-center">
          <p className="font-bold">{filtered ? 'No movies match these filters.' : 'Your catalogue is empty.'}</p>
          <p className="mt-1 text-muted">{filtered ? 'Try a different search or clear a filter.' : 'Add a movie from TMDB to start.'}</p>
          {!filtered && <Button className="mt-4" onClick={() => setAdding(true)}><Plus size={18} /> Add movie</Button>}
        </div>
      ) : (
        <>
          <ul className={`divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface transition ${list.loading ? 'opacity-60' : ''}`}>
            {list.data.results.map((m) => <MovieRow key={m.id} movie={m} onEdit={setEditing} onDelete={setDeleting} onChanged={refresh} />)}
          </ul>
          <Pager data={list.data} onChange={setPage} noun="movies" />
        </>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add a movie">
        <ImportMovie onImported={() => { refresh() }} />
      </Modal>
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit movie" size="lg">
        {editing && <MovieEditor movie={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh() }} />}
      </Modal>
      <Modal open={Boolean(deleting)} onClose={() => !busy && setDeleting(null)} title="Delete this movie?">
        {deleting && (deleting.videoCount > 0 ? (
          <>
            <p className="text-muted"><strong className="text-cream">{deleting.title}</strong> still has {deleting.videoCount} video{deleting.videoCount === 1 ? '' : 's'}. Delete {deleting.videoCount === 1 ? 'it' : 'them'} first under Videos, so the files are removed from storage too.</p>
            <div className="mt-5 flex justify-end"><Button variant="secondary" onClick={() => setDeleting(null)}>Got it</Button></div>
          </>
        ) : (
          <>
            <p className="text-muted"><strong className="text-cream">{deleting.title}</strong> will be removed from the catalogue. People’s lists and watch history keep their own copy of the title. This cannot be undone.</p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>Keep it</Button>
              <Button onClick={remove} disabled={busy}>{busy ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} Delete movie</Button>
            </div>
          </>
        ))}
      </Modal>
    </>
  )
}
