import { useEffect, useState } from 'react'
import { RotateCw } from 'lucide-react'
import MovieCard from './MovieCard'
import { MovieCardSkeleton, MovieGridSkeleton } from './MovieSkeletons'
import ErrorState from '../ui/ErrorState'
import Button from '../ui/Button'
import useInfiniteMovies from '../../hooks/useInfiniteMovies'

const gridClass = 'grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'

// Re-creating the observer after every page makes it report the current state again,
// so a tall viewport keeps loading until the sentinel is pushed off screen.
function Sentinel({ onVisible, trigger }) {
  const [node, setNode] = useState(null)
  useEffect(() => {
    if (!node) return undefined
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && onVisible(), { rootMargin: '600px' })
    observer.observe(node)
    return () => observer.disconnect()
    // `trigger` intentionally re-subscribes after each loaded page.
  }, [node, onVisible, trigger])
  return <div ref={setNode} aria-hidden="true" className="h-px" />
}

// Optional props:
//   map       converts each fetched item to a movie (see useInfiniteMovies)
//   filter    hides items client-side, e.g. movies the person just removed from My List
//   onRemove  async (movie) => void; shows a remove button on each card. It must throw if the removal failed.
//   summary   (total) => node shown above the grid
//   Card      component used for each movie (default MovieCard)
export default function InfiniteMovieGrid({ path, params, empty, summary, map, filter, onRemove, removeLabel, Card = MovieCard }) {
  const { items: loaded, total, initialLoading, loadingMore, error, hasMore, loadMore, retry, remove } = useInfiniteMovies(path, params, { map })
  const items = filter ? loaded.filter(filter) : loaded
  const handleRemove = onRemove && (async (movie) => {
    try { await onRemove(movie) } catch { return } // the caller already told the person what went wrong
    remove(movie.id)
  })

  if (initialLoading) return <MovieGridSkeleton />
  if (error && !loaded.length) return <ErrorState error={error} title="Could not load movies" onRetry={retry} />
  // Everything loaded so far may be filtered out while more pages remain: keep paging instead of claiming "empty".
  if (!items.length && !hasMore && !loadingMore) return empty

  return (
    <div>
      {summary && <div className="mb-4 text-muted" aria-live="polite">{summary(total)}</div>}
      <div className={gridClass}>
        {items.map((m) => <Card key={m.id} movie={m} onRemove={handleRemove} removeLabel={removeLabel} />)}
        {loadingMore && Array.from({ length: 6 }, (_, i) => <MovieCardSkeleton key={`s${i}`} />)}
      </div>
      {error && (
        <div role="alert" className="mt-8 flex flex-col items-center gap-3 text-center">
          <p className="text-sm text-muted">{error.message}</p>
          <Button variant="secondary" size="sm" onClick={retry}><RotateCw size={16} /> Try again</Button>
        </div>
      )}
      {hasMore && !error && <Sentinel onVisible={loadMore} trigger={items.length} />}
      {!hasMore && !loadingMore && !error && items.length > 12 && <p className="mt-10 text-center text-sm text-muted">You have reached the end.</p>}
    </div>
  )
}
