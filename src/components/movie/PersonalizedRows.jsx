import { useMemo, useState } from 'react'
import MadeForYou from './MadeForYou'
import TrendingInGenres from './TrendingInGenres'
import MovieCarousel from './MovieCarousel'
import { useAuth } from '../../context/AuthContext'
import { useMyList } from '../../context/MyListContext'
import { useToast } from '../../context/ToastContext'
import useApi from '../../hooks/useApi'
import useInView from '../../hooks/useInView'
import { api } from '../../lib/api'
import { historyToMovie, savedToMovie } from '../../lib/movies'

// Rows that only make sense for a signed-in person. Each stays hidden until it has something to show.
// Render this component only when someone is signed in (it fires requests on mount).

function ContinueWatching({ onChange }) {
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
    onChange()
  }

  return <MovieCarousel title="Continue watching" movies={movies} loading={loading} error={error} onRetry={retry}
    seeAllTo="/history" onRemove={remove} removeLabel="Remove from Continue watching" />
}

function MyListRow({ enabled }) {
  const { data, error, loading, retry } = useApi('/watchlist', { limit: 20 }, { enabled })
  const movies = useMemo(() => (data?.results ?? []).map(savedToMovie), [data])
  return <MovieCarousel title="My List" movies={movies} loading={loading} error={error} onRetry={retry} seeAllTo="/my-list" />
}

export default function PersonalizedRows() {
  // The lower rows wait until the person scrolls near them.
  const [ref, near] = useInView()
  const [historyRevision, setHistoryRevision] = useState(0)
  const { user } = useAuth()
  const { revision } = useMyList()
  return (
    <>
      <ContinueWatching onChange={() => setHistoryRevision((n) => n + 1)} />
      <MadeForYou historyRevision={historyRevision} />
      <div ref={ref} className="space-y-10 empty:hidden sm:space-y-14">
        <TrendingInGenres enabled={near} version={`${revision}:${historyRevision}:${(user.favouriteGenres ?? []).join('.')}`} />
        <MyListRow enabled={near} />
      </div>
    </>
  )
}
