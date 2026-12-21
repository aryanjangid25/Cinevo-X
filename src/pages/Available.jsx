import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PlayCircle, Search } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'
import InfiniteMovieGrid from '../components/movie/InfiniteMovieGrid'
import AvailableCard from '../components/movie/AvailableCard'
import useApi from '../hooks/useApi'
import useDocumentTitle from '../hooks/useDocumentTitle'

const SORTS = { recent: 'Recently added', rating: 'Top rated', newest: 'Newest release', title: 'Title A-Z' }

// "Currently available": only movies with a verified video that an admin approved and switched on.
export default function Available() {
  useDocumentTitle('Available to watch')
  const [params, setParams] = useSearchParams()
  const { data } = useApi('/movies/genres')
  const genres = data?.genres ?? []

  const genreParam = /^\d+$/.test(params.get('genre') ?? '') ? params.get('genre') : ''
  const sort = Object.hasOwn(SORTS, params.get('sort')) ? params.get('sort') : 'recent'
  const q = (params.get('q') ?? '').slice(0, 100)
  const [text, setText] = useState(q)

  const set = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  // Typing in the search box updates the URL after a short pause (no request per keystroke).
  useEffect(() => {
    const t = setTimeout(() => { if (text.trim() !== q) set('q', text.trim()) }, 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  const filtered = Boolean(genreParam || q)
  return (
    <div className="container-page pt-24">
      <PageHeader title="Available to watch" subtitle="Movies you can stream right now, each with a verified video." />
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="no-scrollbar flex gap-2 overflow-x-auto p-1 lg:flex-wrap" role="group" aria-label="Filter by genre">
          {[{ id: '', name: 'All' }, ...genres].map((g) => (
            <button key={g.id || 'all'} type="button" onClick={() => set('genre', String(g.id))} aria-pressed={genreParam === String(g.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold transition ${genreParam === String(g.id) ? 'bg-amber text-ink' : 'bg-raised text-muted hover:text-cream'}`}>
              {g.name}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative block">
            <span className="sr-only">Search available movies</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search available movies" maxLength={100}
              className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm sm:w-64" />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted">
            Sort
            <select value={sort} onChange={(e) => set('sort', e.target.value === 'recent' ? '' : e.target.value)} className="rounded-lg border border-line bg-surface px-3 py-2 text-cream">
              {Object.entries(SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
      </div>
      <InfiniteMovieGrid path="/available" params={{ genre: genreParam, q, sort: sort === 'recent' ? '' : sort }} Card={AvailableCard}
        summary={(total) => `${total} ${total === 1 ? 'movie' : 'movies'} available`}
        empty={(
          <EmptyState icon={PlayCircle} title={filtered ? 'Nothing matches those filters' : 'Nothing is available to watch yet'}>
            <p>{filtered ? 'Try another genre or a different search.' : 'Movies appear here after an administrator uploads a video, it passes verification, and it is approved. Meanwhile, browse the full catalogue.'}</p>
          </EmptyState>
        )} />
    </div>
  )
}
