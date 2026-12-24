import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, LoaderCircle, PlayCircle } from 'lucide-react'
import VideoPlayer from '../components/player/VideoPlayer'
import AvailableCard from '../components/movie/AvailableCard'
import MovieCredit from '../components/movie/MovieCredit'
import EmptyState from '../components/ui/EmptyState'
import ErrorState from '../components/ui/ErrorState'
import Button from '../components/ui/Button'
import useApi from '../hooks/useApi'
import useDocumentTitle from '../hooks/useDocumentTitle'
import usePlaybackSource from '../hooks/usePlaybackSource'
import useSavedProgress from '../hooks/useSavedProgress'
import { formatRuntime } from '../lib/format'
import { resumePosition } from '../lib/progress'
import { startPosition } from '../lib/playback'
import NotFound from './NotFound'
import { GRID_CLASS } from '../lib/movies'

// Server error text is never shown here; each kind of failure gets its own plain message.
function loadFailure({ status }) {
  if (!status) return 'We could not reach Cinevo-X. Check your connection and try again.'
  if (status === 401) return 'Your sign-in has ended. Log in again to keep watching.'
  if (status === 429) return 'Too many requests. Wait a moment, then try again.'
  return 'Playback is temporarily unavailable. Please try again in a moment.'
}

function MoreToWatch({ currentId }) {
  const { data } = useApi('/available', { limit: 7 })
  const movies = (data?.results ?? []).filter((m) => m.id !== currentId).slice(0, 6)
  if (!movies.length) return null // a convenience row: nothing to show is not an error
  return (
    <section aria-labelledby="more-to-watch" className="mt-12">
      <h2 id="more-to-watch" className="mb-4 text-xl font-extrabold">More to watch now</h2>
      <div className={GRID_CLASS}>{movies.map((m) => <AvailableCard key={m.id} movie={m} />)}</div>
    </section>
  )
}

function WatchMovie({ movieId }) {
  const navigate = useNavigate()
  const { source, error, loading, renew, retry } = usePlaybackSource(movieId)
  const { entry, loading: progressLoading } = useSavedProgress(movieId)
  const info = useApi(`/available/${movieId}`)
  useDocumentTitle(source ? `Watching ${source.title}` : 'Watch')

  const back = () => navigate(`/movie/${movieId}`)
  const card = info.data?.available ? info.data : null

  let stage
  if (error?.status === 404) {
    stage = (
      <EmptyState icon={PlayCircle} title="Not available to watch right now">
        <p>This movie has no approved video at the moment. It may have been taken down for maintenance.</p>
        <Button to={`/movie/${movieId}`}>Back to details</Button>
      </EmptyState>
    )
  } else if (error) {
    stage = <ErrorState error={{ message: loadFailure(error) }} title="Could not start playback" onRetry={retry} />
  } else if (loading || progressLoading || !source) {
    stage = (
      <div role="status" className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-2xl bg-black ring-1 ring-white/10">
        <LoaderCircle size={44} className="animate-spin text-amber" aria-hidden="true" />
        <span className="text-sm font-bold text-muted">Preparing your movie…</span>
      </div>
    )
  } else {
    stage = (
      <VideoPlayer key={movieId} movieId={movieId} title={source.title} source={source} onRenew={renew} onBack={back}
        startAt={startPosition(resumePosition(entry), source.durationSeconds)} />
    )
  }

  return (
    <div className="container-page pt-20 sm:pt-24">
      {/* Never so wide that the 16:9 player pushes its own controls below the fold on a short screen. */}
      <div className="mx-auto max-w-[min(72rem,max(36rem,calc((100dvh-11rem)*16/9)))]">
        <Link to={`/movie/${movieId}`} className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-muted hover:text-amber">
          <ChevronLeft size={16} aria-hidden="true" /> Movie details
        </Link>
        {stage}
        {source && (
          <section aria-label="About this movie" className="mt-6">
            <h1 className="text-2xl font-extrabold sm:text-4xl">{source.title}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <span className="rounded border border-amber/60 px-1.5 py-0.5 text-xs font-bold text-amber" title="Verified video quality">{source.quality}</span>
              {card?.year && <span>{card.year}</span>}
              {source.durationSeconds && <span>{source.durationSeconds < 3600 ? `${Math.max(1, Math.round(source.durationSeconds / 60))} min` : formatRuntime(Math.round(source.durationSeconds / 60))}</span>}
              {card?.genres.length > 0 && <span>{card.genres.map((g) => g.name).join(' · ')}</span>}
              {source.subtitles.length > 0 && <span>Subtitles: {source.subtitles.map((s) => s.label).join(', ')}</span>}
            </p>
            {card?.overview && <p className="mt-4 max-w-3xl leading-relaxed text-cream/85">{card.overview}</p>}
            <MovieCredit text={card?.credit} className="mt-3" />
            <p className="mt-6 text-xs text-muted [@media(hover:none)]:hidden">
              Keyboard: Space/K play · ←/→ 5 s · J/L 10 s · ↑/↓ volume · M mute · F fullscreen · C subtitles · &lt;/&gt; speed · 0-9 jump
            </p>
          </section>
        )}
        {source && <MoreToWatch currentId={movieId} />}
      </div>
    </div>
  )
}

export default function Watch() {
  const { id } = useParams()
  if (!/^\d+$/.test(id)) return <NotFound />
  return <WatchMovie key={id} movieId={Number(id)} />
}
