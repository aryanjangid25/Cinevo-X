import { CircleAlert, CircleCheck, CircleSlash, Clapperboard, Film, Play, RefreshCw, UserPlus, Users } from 'lucide-react'
import Button from '../../components/ui/Button'
import ErrorState from '../../components/ui/ErrorState'
import PageHeader from '../../components/ui/PageHeader'
import Stat from '../../components/admin/Stat'
import Poster from '../../components/movie/Poster'
import useApi from '../../hooks/useApi'
import useDocumentTitle from '../../hooks/useDocumentTitle'
import { timeAgo } from '../../lib/format'

const VIDEO_ACTION = { register: 'Registered a video', upload: 'Video upload', verify: 'Video verification', update: 'Video updated', delete: 'Video deleted' }
const VIDEO_ICON = { success: CircleCheck, failed: CircleAlert, cancelled: CircleSlash, in_progress: Film }

function describe(a) {
  if (a.type === 'signup') return { Icon: UserPlus, text: <><strong>{a.user}</strong> created an account</> }
  if (a.type === 'watch') return { Icon: Play, text: <><strong>{a.user}</strong> {a.finished ? 'finished' : 'watched'} {a.title}</> }
  return { Icon: VIDEO_ICON[a.status] ?? Film, text: <><strong>{VIDEO_ACTION[a.action] ?? 'Video activity'}</strong>{a.fileName ? ` · ${a.fileName}` : ''}{a.status === 'failed' ? ' failed' : ''}{a.message ? <span className="block text-muted">{a.message}</span> : null}</> }
}

export default function Analytics() {
  useDocumentTitle('Admin · Analytics')
  const { data, error, loading, retry } = useApi('/admin/analytics')
  const top = data?.mostWatched ?? []
  const most = Math.max(1, ...top.map((m) => m.plays))

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Analytics" subtitle="What people watch and how active they are." />
        <Button variant="secondary" size="sm" onClick={retry} disabled={loading}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh</Button>
      </div>
      {error ? <ErrorState error={error} title="Could not load analytics" onRetry={retry} /> : loading && !data ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading analytics">{Array.from({ length: 3 }, (_, i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-surface" />)}</div>
      ) : (
        <div className="space-y-10">
          <section aria-label="Totals" className="grid gap-4 lg:grid-cols-3">
            <Stat icon={Play} label="Total plays" value={data.totalPlays.toLocaleString()} note={`Across ${data.titlesWithPlays} title${data.titlesWithPlays === 1 ? '' : 's'}`} />
            <div className="rounded-2xl border border-line bg-surface p-5 lg:col-span-2">
              <h2 className="flex items-center gap-2 font-extrabold"><Users size={18} className="text-amber" aria-hidden="true" /> Active users</h2>
              <p className="text-sm text-muted">Signed in or watched. Longer periods include shorter ones.</p>
              <dl className="mt-4 space-y-3">
                {[['24 hours', data.activeUsers.last24Hours], ['7 days', data.activeUsers.last7Days], ['30 days', data.activeUsers.last30Days]].map(([label, n]) => (
                  <div key={label} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 text-sm">
                    <dt className="text-muted">{label}</dt>
                    <dd className="h-2 rounded-full bg-white/10" aria-hidden="true"><div className="h-full rounded-full bg-amber" style={{ width: `${(n / Math.max(1, data.activeUsers.last30Days)) * 100}%` }} /></dd>
                    <dd className="font-bold tabular-nums">{n.toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <section aria-labelledby="top-h">
            <h2 id="top-h" className="mb-3 text-xl font-extrabold">Most watched</h2>
            {top.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line p-6 text-center text-muted">No plays yet. Once someone presses play on an available movie, it appears here.</p>
            ) : (
              <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                {top.map((m) => (
                  <li key={m.id} className="flex items-center gap-4 p-4">
                    <div className="h-[4.5rem] w-12 shrink-0 overflow-hidden rounded-lg bg-raised"><Poster movie={{ title: m.title, posterPath: m.posterPath }} sizes="48px" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{m.title}{m.releaseYear && <span className="font-normal text-muted"> ({m.releaseYear})</span>}</p>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10" role="presentation"><div className="h-full rounded-full bg-amber" style={{ width: `${(m.plays / most) * 100}%` }} /></div>
                      <p className="mt-1.5 text-sm text-muted">{m.viewers} viewer{m.viewers === 1 ? '' : 's'} · {m.finished} finished</p>
                    </div>
                    <p className="shrink-0 text-right"><span className="block font-display text-2xl font-extrabold tabular-nums">{m.plays.toLocaleString()}</span><span className="text-xs text-muted">play{m.plays === 1 ? '' : 's'}</span></p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section aria-labelledby="act-h">
            <h2 id="act-h" className="mb-3 text-xl font-extrabold">Recent activity</h2>
            {data.recentActivity.length === 0 ? (
              <p className="flex items-center gap-2 rounded-2xl border border-dashed border-line p-6 text-muted"><Clapperboard size={18} /> Nothing has happened yet.</p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                {data.recentActivity.map((a, i) => {
                  const { Icon, text } = describe(a)
                  return (
                    <li key={`${a.type}-${a.at}-${i}`} className="flex items-start gap-3 p-4 text-sm">
                      <Icon size={18} className={`mt-0.5 shrink-0 ${a.status === 'failed' ? 'text-ember' : 'text-amber'}`} aria-hidden="true" />
                      <p className="min-w-0 flex-1 break-words">{text}</p>
                      <time dateTime={a.at} className="shrink-0 text-muted">{timeAgo(a.at)}</time>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
          <p className="text-sm text-muted">Plays are counted per movie when someone presses play, so there is no per-day chart. Active users are people who signed in or watched during the period.</p>
        </div>
      )}
    </>
  )
}
