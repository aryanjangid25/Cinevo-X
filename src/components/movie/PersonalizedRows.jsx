import { useMemo, useState } from 'react'
import MovieCarousel from './MovieCarousel'
import { useToast } from '../../context/ToastContext'
import useApi from '../../hooks/useApi'
import useInView from '../../hooks/useInView'
import { api } from '../../lib/api'
import { historyToMovie, savedToMovie } from '../../lib/movies'

// Rows that only make sense for a signed-in person. Each stays hidden until it has something to show.
// Render this component only when someone is signed in (it fires requests on mount).

function ContinueWatching() {
  const { data, error, loading, retry } = useApi('/history', { inProgress: true, limit: 20 })
  const { notify } = useToast()
  const [removed, setRemoved] = useState([])
  const movies = useMemo(() => (data?.results ?? []).map(historyToMovie).filter((m) => !removed.includes(m.id)), [data, removed])

  const remove = async (movie) => {
    try {
      await api(`/history/${movie.id}`, { method: 'DELETE' })
    } catch (err) {
      if (err.status !== 404) { notify(err.message, { type: 'error' }); return }
    }
    setRemoved((ids) => [...ids, movie.id])
  }

  return <MovieCarousel title="Continue watching" movies={movies} loading={loading} error={error} onRetry={retry}
    seeAllTo="/history" onRemove={remove} removeLabel="Remove from Continue watching" />
}

function MyListRow({ enabled }) {
  const { data, error, loading, retry } = useApi('/watchlist', { limit: 20 }, { enabled })
  const movies = useMemo(() => (data?.results ?? []).map(savedToMovie), [data])
  return <MovieCarousel title="My List" movies={movies} loading={loading} error={error} onRetry={retry} seeAllTo="/my-list" />
}

function Recommended({ enabled }) {
  const { data, error, loading, retry } = useApi('/recommendations', undefined, { enabled })
  if (loading) return <MovieCarousel title="Recommended for you" loading />
  if (error) return <MovieCarousel title="Recommended for you" error={error} onRetry={retry} />
  // Nothing to personalise yet: stay out of the way (Trending below already fills the page).
  if (!data?.personalized) return null
  return data.sections.map((s) => (
    <MovieCarousel key={s.id} title={s.title} movies={s.results}
      seeAllTo={s.genres?.length ? `/movies?genre=${s.genres[0].id}` : `/movie/${s.seed.id}`} />
  ))
}

export default function PersonalizedRows() {
  // The heavier rows wait until the person scrolls near them.
  const [ref, near] = useInView()
  return (
    <>
      <ContinueWatching />
      <div ref={ref} className="space-y-10 empty:hidden sm:space-y-14">
        <MyListRow enabled={near} />
        <Recommended enabled={near} />
      </div>
    </>
  )
}
