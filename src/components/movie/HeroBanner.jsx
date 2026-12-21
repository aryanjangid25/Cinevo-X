import { useState } from 'react'
import { Info, Play } from 'lucide-react'
import { useAvailability } from '../../context/AvailabilityContext'
import ListButton from './ListButton'
import MovieMeta from './MovieMeta'
import Button from '../ui/Button'
import TmdbImage from '../ui/TmdbImage'

export default function HeroBanner({ movies, label = 'Trending this week' }) {
  const [index, setIndex] = useState(0)
  const movie = movies[index] ?? movies[0]
  const { isAvailable } = useAvailability()
  const available = movie.available ?? isAvailable(movie.id)

  return (
    <section aria-label="Featured movies" className="relative overflow-hidden bg-surface">
      <div className="absolute inset-0" aria-hidden="true">
        <TmdbImage key={movie.id} kind="backdrop" path={movie.backdropPath} widths={[780, 1280]} sizes="100vw" alt="" priority
          className="object-[center_20%]" />
      </div>
      <div className="absolute inset-0 hidden bg-gradient-to-r from-ink/90 via-ink/45 to-transparent md:block" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/55 to-ink/10" />
      <div className="container-page relative flex min-h-[34rem] flex-col justify-end pb-6 pt-24 lg:min-h-[40rem] lg:pb-10">
        <div key={movie.id} className="max-w-2xl animate-[rise_.4s_ease-out]">
          <p className="mb-2 text-sm font-bold text-amber">{label}</p>
          <h1 className={`line-clamp-3 break-words pb-1 font-extrabold leading-[1.08] ${movie.title.length > 28 ? 'text-3xl sm:text-4xl lg:text-5xl' : 'text-4xl sm:text-5xl lg:text-6xl'}`}>{movie.title}</h1>
          <MovieMeta movie={movie} className="mt-3 text-cream/80!" />
          <p className="mt-3 line-clamp-3 max-w-xl text-sm leading-relaxed text-cream/85 sm:text-base">{movie.overview}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {available && <Button size="lg" to={`/watch/${movie.id}`}><Play size={18} fill="currentColor" /> Watch now</Button>}
            <Button size="lg" variant={available ? 'secondary' : 'primary'} to={`/movie/${movie.id}`}><Info size={20} /> More info</Button>
            <ListButton movie={movie} size="lg" />
          </div>
        </div>
        <div className="mt-6 flex gap-1">
          {movies.map((m, i) => (
            <button key={m.id} type="button" onClick={() => setIndex(i)} aria-label={`Show ${m.title}`} aria-current={i === index} className="rounded px-1 py-3">
              <span className={`block h-1 rounded-full transition-all ${i === index ? 'w-8 bg-amber' : 'w-4 bg-white/35'}`} />
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}
