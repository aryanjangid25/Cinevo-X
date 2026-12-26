import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import MovieCard from './MovieCard'
import { CarouselSkeleton } from './MovieSkeletons'
import ErrorState from '../ui/ErrorState'
import useInView from '../../hooks/useInView'

const arrow = 'grid size-9 place-items-center rounded-lg border border-line bg-surface transition hover:bg-raised disabled:cursor-default disabled:opacity-30'

export default function MovieCarousel({ title, movies = [], loading = false, error = null, onRetry, seeAllTo, onRemove, removeLabel, subtitle, action, Card = MovieCard }) {
  const track = useRef(null)
  const [revealRef, visible] = useInView({ rootMargin: '0px' })
  const [edges, setEdges] = useState({ start: true, end: true })

  const update = useCallback(() => {
    const el = track.current
    if (el) setEdges({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 })
  }, [])

  useEffect(() => {
    const el = track.current
    if (!el) return undefined
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [update, movies, loading, error])

  const scroll = (dir) => track.current.scrollBy({ left: dir * track.current.clientWidth * 0.85, behavior: 'smooth' })

  // A finished load with no results (e.g. no similar titles) renders nothing.
  if (!loading && !error && !movies.length) return null

  return (
    <section ref={revealRef} aria-label={title} className={`container-page reveal ${visible ? 'is-visible' : ''}`}>
      <div className="mb-3 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-bold sm:text-2xl">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {seeAllTo && <Link to={seeAllTo} className="mr-1 rounded py-2 text-sm font-bold text-muted transition hover:text-amber">See all</Link>}
          {!loading && !error && !(edges.start && edges.end) && (
            <div className="hidden gap-2 sm:flex">
              <button type="button" className={arrow} disabled={edges.start} onClick={() => scroll(-1)} aria-label={`Scroll ${title} left`}><ChevronLeft size={20} /></button>
              <button type="button" className={arrow} disabled={edges.end} onClick={() => scroll(1)} aria-label={`Scroll ${title} right`}><ChevronRight size={20} /></button>
            </div>
          )}
        </div>
      </div>
      {error ? <ErrorState compact error={error} title={`Could not load ${title}`} onRetry={onRetry} />
        : loading ? <CarouselSkeleton />
          : (
            <div ref={track} onScroll={update} className="no-scrollbar -mx-1 flex snap-x snap-mandatory scroll-px-1 gap-3 overflow-x-auto overscroll-x-contain sm:gap-4 px-1 py-2">
              {movies.map((m) => (
                <div key={m.id} className="w-[44%] shrink-0 snap-start sm:w-44 lg:w-48"><Card movie={m} onRemove={onRemove} removeLabel={removeLabel} /></div>
              ))}
            </div>
          )}
    </section>
  )
}
