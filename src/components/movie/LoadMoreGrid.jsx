import MovieCard from './MovieCard'
import { MovieCardSkeleton, MovieGridSkeleton } from './MovieSkeletons'
import ErrorState from '../ui/ErrorState'
import Button from '../ui/Button'
import useInfiniteMovies from '../../hooks/useInfiniteMovies'
import { GRID_CLASS } from '../../lib/movies'

// A paginated grid with an explicit "Load more" button, plus loading, empty and error states.
export default function LoadMoreGrid({ path, params, errorTitle, emptyText, watchButton }) {
  const { items, initialLoading, loadingMore, error, hasMore, loadMore, retry } = useInfiniteMovies(path, params)

  if (initialLoading) return <MovieGridSkeleton />
  if (error && !items.length) return <ErrorState error={error} title={errorTitle} onRetry={retry} />
  if (!items.length) return <p className="text-muted">{emptyText}</p>
  return (
    <>
      <div className={GRID_CLASS}>
        {/* Each page of 20 staggers in from its first card; the delay is capped so nothing feels slow. */}
        {items.map((m, i) => (
          <div key={m.id} className="card-in min-w-0" style={{ animationDelay: `${Math.min(i % 20, 11) * 35}ms` }}>
            <MovieCard movie={m} watchButton={watchButton} />
          </div>
        ))}
        {loadingMore && Array.from({ length: 6 }, (_, i) => <MovieCardSkeleton key={`s${i}`} />)}
      </div>
      <div className="mt-8 flex flex-col items-center gap-3 text-center" aria-live="polite">
        {error && <p role="alert" className="text-sm text-muted">{error.message}</p>}
        {error ? <Button variant="secondary" size="sm" onClick={retry}>Try again</Button>
          : hasMore && <Button variant="secondary" onClick={loadMore} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load more'}</Button>}
      </div>
    </>
  )
}
