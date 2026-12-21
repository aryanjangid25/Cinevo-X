import { Link, useParams } from 'react-router-dom'
import { Captions, History, Play, User } from 'lucide-react'
import Button from '../components/ui/Button'
import AvailableBadge from '../components/movie/AvailableBadge'
import Poster from '../components/movie/Poster'
import ListButton from '../components/movie/ListButton'
import MovieMeta from '../components/movie/MovieMeta'
import MovieRow from '../components/movie/MovieRow'
import ReviewSection from '../components/review/ReviewSection'
import ErrorState from '../components/ui/ErrorState'
import TmdbImage from '../components/ui/TmdbImage'
import useApi from '../hooks/useApi'
import useSavedProgress from '../hooks/useSavedProgress'
import { formatClock, timeAgo } from '../lib/format'
import { progressFraction, resumePosition } from '../lib/progress'
import useDocumentTitle from '../hooks/useDocumentTitle'
import NotFound from './NotFound'

const Block = ({ className }) => <div className={`animate-pulse rounded-xl bg-raised ${className}`} />

function DetailsSkeleton() {
  return (
    <div role="status" aria-label="Loading movie" className="container-page grid gap-8 pb-10 pt-24 md:grid-cols-[18rem_1fr] md:items-center md:pt-28">
      <Block className="mx-auto aspect-[2/3] w-52 md:w-full" />
      <div className="space-y-4"><Block className="h-12 w-3/4" /><Block className="h-4 w-1/3" /><Block className="h-4 w-1/2" /><Block className="h-28 w-full max-w-2xl" /><Block className="h-12 w-48 rounded-full" /></div>
    </div>
  )
}

function Cast({ cast }) {
  return (
    <section aria-label="Cast" className="container-page mt-10">
      <h2 className="mb-3 text-xl font-extrabold sm:text-2xl">Cast</h2>
      <ul className="no-scrollbar -mx-1 flex gap-4 overflow-x-auto px-1 py-2">
        {cast.map((p) => (
          <li key={p.id} className="w-28 shrink-0">
            <div className="aspect-[2/3] overflow-hidden rounded-xl bg-surface ring-1 ring-white/10">
              <TmdbImage kind="profile" path={p.profilePath} widths={[185]} sizes="112px" alt={p.name}
                fallback={<div className="grid h-full place-items-center text-muted"><User size={32} /></div>} />
            </div>
            <p className="mt-2 truncate text-sm font-bold" title={p.name}>{p.name}</p>
            <p className="truncate text-xs text-muted" title={p.character}>{p.character}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

// "You watched 42%, resume from 42:10" - only shown to a signed-in person who has played this movie.
function SavedProgress({ movieId }) {
  const { entry } = useSavedProgress(movieId)
  if (!entry) return null
  const percent = Math.round(progressFraction(entry) * 100)
  const resume = resumePosition(entry)
  return (
    <p className="mt-4 flex max-w-xl flex-wrap items-center gap-x-2 gap-y-1 text-sm text-cream/85">
      <History size={16} className="shrink-0 text-amber" />
      {entry.completed ? `You finished this ${timeAgo(entry.lastWatchedAt)}.` : `You watched ${percent}% ${timeAgo(entry.lastWatchedAt)}${resume ? `. Resume from ${formatClock(resume)}.` : '.'}`}
      <Link to="/history" className="font-bold text-amber hover:underline">Watch history</Link>
    </p>
  )
}

// "Watch now" for movies that have an approved, verified video; otherwise an honest "not available yet".
function WatchActions({ movie }) {
  const { data } = useApi(`/available/${movie.id}`)
  const { entry } = useSavedProgress(movie.id)
  if (!data) return null // still checking: show nothing rather than a wrong message
  if (!data.available) return <p className="mt-3 text-sm text-muted">This movie cannot be streamed on CineVerse yet. You can still add it to My List.</p>
  const resume = entry && !entry.completed ? resumePosition(entry) : 0
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button to={`/watch/${movie.id}`} size="lg"><Play size={18} fill="currentColor" aria-hidden="true" /> {resume ? `Resume from ${formatClock(resume)}` : 'Watch now'}</Button>
      <AvailableBadge />
      <span className="rounded border border-amber/60 px-1.5 py-0.5 text-xs font-bold text-amber" title="Verified video quality">{data.quality}</span>
      {data.hasSubtitles && <span className="inline-flex items-center gap-1 text-sm text-cream/80"><Captions size={16} aria-hidden="true" /> Subtitles</span>}
    </div>
  )
}

export default function MovieDetails() {
  const { id } = useParams()
  const valid = /^\d+$/.test(id)
  const { data: movie, error, loading, retry } = useApi(`/movies/${id}`, undefined, { enabled: valid })
  useDocumentTitle(movie?.title ?? 'Movie')

  if (!valid || error?.status === 404 || error?.status === 400) return <NotFound />
  if (error) return <div className="container-page pt-28"><ErrorState error={error} title="Could not load this movie" onRetry={retry} /></div>
  if (loading) return <DetailsSkeleton />

  return (
    <>
      <div className="relative overflow-hidden bg-surface">
        <div className="absolute inset-0" aria-hidden="true">
          <TmdbImage kind="backdrop" path={movie.backdropPath} widths={[780, 1280]} sizes="100vw" alt="" priority className="opacity-40" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/70 to-ink/30" />
        <div className="container-page relative grid gap-8 pb-10 pt-24 md:grid-cols-[18rem_1fr] md:items-center md:pt-28">
          <div className="mx-auto aspect-[2/3] w-52 overflow-hidden rounded-2xl shadow-2xl shadow-black/60 ring-1 ring-white/20 md:w-full">
            <Poster movie={movie} sizes="(min-width: 768px) 288px, 208px" priority />
          </div>
          <div>
            <h1 className="text-4xl font-extrabold sm:text-5xl">{movie.title}</h1>
            {movie.tagline && <p className="mt-2 text-amber">{movie.tagline}</p>}
            <MovieMeta movie={movie} className="mt-4 text-cream/80!" />
            {movie.genres.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2" aria-label="Genres">
                {movie.genres.map((g) => (
                  <li key={g.id}><Link to={`/movies?genre=${g.id}`} className="rounded-full bg-white/10 px-3 py-1 text-sm font-bold hover:bg-white/20">{g.name}</Link></li>
                ))}
              </ul>
            )}
            <h2 className="mt-6 text-lg font-bold">Overview</h2>
            <p className="mb-4 mt-2 max-w-2xl leading-relaxed text-cream/85">{movie.overview || 'No synopsis is available for this title yet.'}</p>
            {movie.directors.length > 0 && (
              <p className="mb-6 text-sm text-muted">{movie.directors.length > 1 ? 'Directors' : 'Director'}: <span className="font-bold text-cream">{movie.directors.join(', ')}</span></p>
            )}
            <ListButton movie={movie} size="lg" />
            <WatchActions movie={movie} />
            <SavedProgress movieId={movie.id} />
          </div>
        </div>
      </div>
      {movie.cast.length > 0 && <Cast cast={movie.cast} />}
      <ReviewSection key={`reviews-${movie.id}`} movie={movie} />
      {/* key resets the row (and its scroll position) when moving between movies */}
      <div className="mt-10"><MovieRow key={movie.id} title="More like this" path={`/movies/${movie.id}/similar`} /></div>
    </>
  )
}
