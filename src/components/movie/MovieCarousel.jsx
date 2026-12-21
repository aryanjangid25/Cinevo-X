import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import MovieCard from './MovieCard'
import { CarouselSkeleton } from './MovieSkeletons'
import ErrorState from '../ui/ErrorState'

const arrow = 'grid size-9 place-items-center rounded-full bg-raised transition hover:bg-line disabled:opacity-30'

export default function MovieCarousel({ title, movies = [], loading = false, error = null, onRetry, seeAllTo, onRemove, removeLabel, Card = MovieCard }) {
  const track = useRef(null)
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
    <section aria-label={title} className="container-page">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="text-xl font-extrabold sm:text-2xl">{title}</h2>
        <div className="flex items-center gap-2">
          {seeAllTo && <Link to={seeAllTo} className="mr-1 text-sm font-bold text-amber hover:underline">See all</Link>}
          {!loading && !error && (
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
            <div ref={track} onScroll={update} className="no-scrollbar -mx-1 flex snap-x snap-mandatory scroll-px-1 gap-4 overflow-x-auto px-1 py-2">
              {movies.map((m) => (
                <div key={m.id} className="w-[42%] shrink-0 snap-start sm:w-44 lg:w-48"><Card movie={m} onRemove={onRemove} removeLabel={removeLabel} /></div>
              ))}
            </div>
          )}
    </section>
  )
}
