import { useState } from 'react'
import { Info } from 'lucide-react'
import Poster from './Poster'
import ListButton from './ListButton'
import MovieMeta from './MovieMeta'
import Button from '../ui/Button'
import TmdbImage from '../ui/TmdbImage'

export default function HeroBanner({ movies, label = 'Trending this week' }) {
  const [index, setIndex] = useState(0)
  const movie = movies[index]

  return (
    <section aria-label="Featured movies" className="relative overflow-hidden bg-surface">
      <div className="absolute inset-0" aria-hidden="true">
        <TmdbImage key={movie.id} kind="backdrop" path={movie.backdropPath} widths={[780, 1280]} sizes="100vw" alt="" priority
          className="animate-[rise_.6s_ease-out]" />
      </div>
      <div className="absolute inset-0 bg-gradient-to-r from-ink/90 via-ink/50 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-transparent" />
      <div className="container-page relative grid min-h-[32rem] items-end gap-8 pb-10 pt-24 md:grid-cols-[1fr_auto] md:items-center lg:min-h-[38rem]">
        <div key={movie.id} className="max-w-2xl animate-[rise_.5s_ease-out]">
          <p className="mb-3 text-sm font-bold uppercase tracking-wider text-amber">{label}</p>
          <h1 className="text-4xl font-extrabold leading-[1.02] sm:text-6xl lg:text-7xl">{movie.title}</h1>
          <MovieMeta movie={movie} className="mt-4 text-cream/80!" />
          <p className="mt-4 line-clamp-3 max-w-xl leading-relaxed text-cream/85">{movie.overview}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button size="lg" to={`/movie/${movie.id}`}><Info size={20} /> View details</Button>
            <ListButton movie={movie} size="lg" />
          </div>
        </div>
        <div className="hidden aspect-[2/3] w-60 rotate-2 overflow-hidden rounded-2xl shadow-2xl shadow-black/60 ring-1 ring-white/20 md:block lg:w-72">
          <Poster movie={movie} sizes="288px" priority />
        </div>
        <div className="flex gap-1 md:col-span-2">
          {movies.map((m, i) => (
            <button key={m.id} type="button" onClick={() => setIndex(i)} aria-label={`Show ${m.title}`} aria-current={i === index} className="p-1.5">
              <span className={`block h-1.5 rounded-full transition-all ${i === index ? 'w-10 bg-amber' : 'w-5 bg-white/30'}`} />
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}
