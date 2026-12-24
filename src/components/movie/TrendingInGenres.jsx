import { useState } from 'react'
import { RotateCw } from 'lucide-react'
import MovieCarousel from './MovieCarousel'
import Button from '../ui/Button'
import useApi from '../../hooks/useApi'
import { api } from '../../lib/api'
import { useToast } from '../../context/ToastContext'

const PATH = '/recommendations/trending-genres'

function GenreRow({ row }) {
  const { notify } = useToast()
  const [extra, setExtra] = useState([])
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)

  const more = async () => {
    setBusy(true)
    try {
      const data = await api(`${PATH}?genre=${row.genre.id}&page=${page + 1}`)
      const results = data.rows[0]?.results ?? []
      setExtra((cur) => [...cur, ...results])
      setPage(page + 1)
    } catch (err) {
      notify(err.message, { type: 'error' })
    }
    setBusy(false)
  }

  const movies = [...new Map([...row.results, ...extra].map((m) => [m.id, m])).values()]
  return (
    <MovieCarousel title={`Trending in ${row.genre.name}`} movies={movies}
      action={page < row.totalPages && (
        <Button variant="ghost" size="sm" onClick={more} disabled={busy} aria-label={`Load more ${row.genre.name} movies`}>{busy ? 'Loading…' : 'Load more'}</Button>
      )} />
  )
}

// Signed-in only. `version` changes when the person's list, history or favourite genres do.
export default function TrendingInGenres({ version, enabled }) {
  const [refresh, setRefresh] = useState(0)
  const { data, error, loading, refreshing, retry } = useApi(PATH, undefined, { enabled, version: `${version}:${refresh}` })
  const title = 'Trending in Your Favourite Genres'

  if (loading) return <MovieCarousel title={title} loading />
  if (error) return <MovieCarousel title={title} error={error} onRetry={retry} />

  return (
    <div className="space-y-6">
      <div className="container-page flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold sm:text-2xl">{title}</h2>
          <p className="text-sm text-muted" aria-live="polite">{refreshing ? 'Updating your genre rows…' : data.personalized ? 'This week’s trending and recent popular films in the genres you enjoy.' : 'Popular genres this week. Choose favourites to make this yours.'}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setRefresh((n) => n + 1)}><RotateCw size={15} aria-hidden="true" /> Refresh</Button>
      </div>
      {data.rows.length === 0 && <p className="container-page text-muted">Nothing new in your genres right now. Try again later.</p>}
      {/* keyed by the first page, so loaded pages reset when a refresh changes it */}
      {data.rows.map((row) => <GenreRow key={`${row.genre.id}:${row.results.map((m) => m.id).join()}`} row={row} />)}
    </div>
  )
}
