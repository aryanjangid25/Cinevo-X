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

export default function InfiniteMovieGrid({ path, params, empty, summary }) {
  const { items, total, initialLoading, loadingMore, error, hasMore, loadMore, retry } = useInfiniteMovies(path, params)

  if (initialLoading) return <MovieGridSkeleton />
  if (error && !items.length) return <ErrorState error={error} title="Could not load movies" onRetry={retry} />
  if (!items.length) return empty

  return (
    <div>
      {summary && <p className="mb-4 text-muted" aria-live="polite">{summary(total)}</p>}
      <div className={gridClass}>
        {items.map((m) => <MovieCard key={m.id} movie={m} />)}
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
