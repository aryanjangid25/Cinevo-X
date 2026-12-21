import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, PlayCircle } from 'lucide-react'
import VideoPlayer from '../components/player/VideoPlayer'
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
    stage = <ErrorState error={error} title="Could not start playback" onRetry={retry} />
  } else if (loading || progressLoading || !source) {
    stage = <div role="status" aria-label="Loading player" className="aspect-video w-full animate-pulse rounded-2xl bg-raised" />
  } else {
    stage = (
      <VideoPlayer key={movieId} movieId={movieId} title={source.title} source={source} onRenew={renew} onBack={back}
        startAt={startPosition(resumePosition(entry), source.durationSeconds)} />
    )
  }

  return (
    <div className="container-page pt-20 sm:pt-24">
      <div className="mx-auto max-w-6xl">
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
            <p className="mt-6 text-xs text-muted">
              Keyboard: Space/K play · ←/→ 5 s · J/L 10 s · ↑/↓ volume · M mute · F fullscreen · C subtitles · &lt;/&gt; speed · 0-9 jump
            </p>
          </section>
        )}
      </div>
    </div>
  )
}

export default function Watch() {
  const { id } = useParams()
  if (!/^\d+$/.test(id)) return <NotFound />
  return <WatchMovie key={id} movieId={Number(id)} />
}
