import { useSearchParams } from 'react-router-dom'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'
import InfiniteMovieGrid from '../components/movie/InfiniteMovieGrid'
import { Clapperboard } from 'lucide-react'
import useApi from '../hooks/useApi'
import useDocumentTitle from '../hooks/useDocumentTitle'

const lists = {
  popular: 'Popular',
  trending: 'Trending',
  'top-rated': 'Top rated',
  upcoming: 'Upcoming',
}

export default function Movies() {
  useDocumentTitle('Movies')
  const [params, setParams] = useSearchParams()
  const { data } = useApi('/movies/genres')
  const genres = data?.genres ?? []

  const list = Object.hasOwn(lists, params.get('list')) ? params.get('list') : 'popular'
  const genreParam = /^\d+$/.test(params.get('genre') ?? '') ? params.get('genre') : ''
  const genre = genres.find((g) => String(g.id) === genreParam)

  const set = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <div className="container-page pt-24">
      <PageHeader title="Movies" subtitle={`${lists[list]}${genre ? ` · ${genre.name}` : ''}`} />
      <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="no-scrollbar flex gap-2 overflow-x-auto p-1 md:flex-wrap" role="group" aria-label="Filter by genre">
          {[{ id: '', name: 'All' }, ...genres].map((g) => (
            <button key={g.id || 'all'} type="button" onClick={() => set('genre', String(g.id))} aria-pressed={genreParam === String(g.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold transition ${genreParam === String(g.id) ? 'bg-amber text-ink' : 'bg-raised text-muted hover:text-cream'}`}>
              {g.name}
            </button>
          ))}
        </div>
        <label className="flex shrink-0 items-center gap-2 text-sm text-muted">
          Show
          <select value={list} onChange={(e) => set('list', e.target.value === 'popular' ? '' : e.target.value)} className="rounded-lg border border-line bg-surface px-3 py-2 text-cream">
            {Object.entries(lists).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      <InfiniteMovieGrid path={`/movies/${list}`} params={{ genre: genreParam }}
        empty={<EmptyState icon={Clapperboard} title="No movies found"><p>Try a different genre or list.</p></EmptyState>} />
    </div>
  )
}
