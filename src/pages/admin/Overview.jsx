import { Link } from 'react-router-dom'
import { CircleCheck, Clapperboard, Film, HardDrive, Play, RefreshCw, TriangleAlert, Users } from 'lucide-react'
import Button from '../../components/ui/Button'
import ErrorState from '../../components/ui/ErrorState'
import PageHeader from '../../components/ui/PageHeader'
import Stat from '../../components/admin/Stat'
import { chipOff, chipOn, chipWarn } from '../../components/admin/styles'
import useApi from '../../hooks/useApi'
import useDocumentTitle from '../../hooks/useDocumentTitle'
import { formatBytes, timeAgo } from '../../lib/format'

const LEVEL_TEXT = { warning: 'is getting full', critical: 'is almost full', full: 'is full, so new uploads are blocked' }

// What needs a decision right now, worked out from the numbers: unverified videos, failures, nearly-full storage.
function attentionItems(d) {
  const items = []
  for (const a of d.storage.alerts) items.push({ key: `s-${a.accountId}`, to: '/admin/storage', text: `Storage account “${a.label}” ${LEVEL_TEXT[a.level]} (${a.percentUsed}% of its limit).` })
  if (d.videos.awaitingVerification) items.push({ key: 'v', to: '/admin/videos', text: `${d.videos.awaitingVerification} uploaded video${d.videos.awaitingVerification === 1 ? ' is' : 's are'} waiting to be verified.` })
  if (d.videos.failedVerification) items.push({ key: 'f', to: '/admin/videos', text: `${d.videos.failedVerification} video${d.videos.failedVerification === 1 ? '' : 's'} failed verification and cannot be played.` })
  if (d.failedUploadsLast7Days) items.push({ key: 'u', to: '/admin/storage', text: `${d.failedUploadsLast7Days} upload${d.failedUploadsLast7Days === 1 ? '' : 's'} failed in the last 7 days.` })
  if (d.videos.uploading) items.push({ key: 'p', to: '/admin/videos', text: `${d.videos.uploading} upload${d.videos.uploading === 1 ? ' is' : 's are'} unfinished. Resume or discard ${d.videos.uploading === 1 ? 'it' : 'them'} to release reserved storage.` })
  if (!d.storage.configured) items.push({ key: 'c', to: '/admin/storage', text: 'No S3 account is configured, so video uploads are switched off.' })
  return items
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading overview" className="space-y-6">
      <div className="h-24 animate-pulse rounded-2xl bg-surface" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-surface" />)}</div>
    </div>
  )
}

export default function Overview() {
  useDocumentTitle('Admin · Overview')
  const { data, error, loading, retry } = useApi('/admin/overview')

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Admin dashboard" subtitle="How CineVerse is doing right now." />
        <Button variant="secondary" size="sm" onClick={retry} disabled={loading}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh</Button>
      </div>
      {error ? <ErrorState error={error} title="Could not load the overview" onRetry={retry} /> : loading && !data ? <Skeleton /> : (
        <div className="space-y-10">
          <section aria-labelledby="attention-h">
            <h2 id="attention-h" className="mb-3 text-xl font-extrabold">Needs attention</h2>
            {(() => {
              const items = attentionItems(data)
              if (!items.length) return <p className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-4 text-muted"><CircleCheck size={18} className="shrink-0 text-emerald-300" /> Nothing needs attention.</p>
              return (
                <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-ember/40 bg-ember/5">
                  {items.map((i) => (
                    <li key={i.key}>
                      <Link to={i.to} className="flex items-start gap-3 p-4 text-sm transition hover:bg-white/5"><TriangleAlert size={18} className="mt-0.5 shrink-0 text-ember" /> <span>{i.text}</span></Link>
                    </li>
                  ))}
                </ul>
              )
            })()}
          </section>

          <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Stat icon={Users} label="Total users" value={data.users.total} to="/admin/users"
              note={`${data.users.active} active, ${data.users.suspended} suspended · ${data.users.newLast7Days} joined this week`} />
            <Stat icon={Clapperboard} label="Total movies" value={data.movies.total} to="/admin/movies" note={`${data.movies.featured} featured on the home page`} />
            <Stat icon={CircleCheck} label="Available movies" value={data.movies.available} to="/admin/movies" note={`${data.movies.unavailable} unavailable`} />
            <Stat icon={HardDrive} label="Total video storage" value={formatBytes(data.storage.totalBytes)} to="/admin/storage" note={`${data.storage.files} file${data.storage.files === 1 ? '' : 's'} across ${data.storage.accounts.filter((a) => a.status === 'ready').length} account${data.storage.accounts.filter((a) => a.status === 'ready').length === 1 ? '' : 's'}`} />
            <Stat icon={Film} label="Playable videos" value={data.videos.playable} to="/admin/videos" note={`${data.videos.total} uploaded · ${data.videos.verified} verified`} />
            <Stat icon={Play} label="Total plays" value={data.plays.total.toLocaleString()} to="/admin/analytics" note="Every time someone pressed play" />
          </section>

          <section aria-labelledby="recent-h">
            <div className="mb-3 flex items-end justify-between gap-3">
              <h2 id="recent-h" className="text-xl font-extrabold">Recent uploads</h2>
              <Link to="/admin/videos" className="text-sm font-bold text-amber hover:underline">Manage videos</Link>
            </div>
            {data.recentUploads.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line p-6 text-center text-muted">No videos uploaded yet. Add one under Videos.</p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                {data.recentUploads.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{v.movie?.title ?? 'Unknown movie'}</p>
                      <p className="truncate text-sm text-muted">{v.fileName} · {formatBytes(v.fileSize)} · {v.accountId} · {timeAgo(v.createdAt)}</p>
                    </div>
                    <span className="flex flex-wrap gap-2">
                      <span className={v.verification === 'verified' ? chipOn : v.verification === 'failed' ? chipWarn : chipOff}>{v.verification === 'verified' ? `Verified ${v.quality}` : v.verification === 'failed' ? 'Failed verification' : 'Not verified'}</span>
                      <span className={v.isActive ? chipOn : chipOff}>Playback {v.isActive ? 'on' : 'off'}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  )
}
