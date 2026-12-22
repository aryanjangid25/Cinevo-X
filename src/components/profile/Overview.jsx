import { Link } from 'react-router-dom'
import { Bookmark, CalendarDays, History, KeyRound, LogIn, Mail, ShieldCheck, Star, UserRound } from 'lucide-react'
import Panel from './Panel'
import ErrorState from '../ui/ErrorState'
import { useMyList } from '../../context/MyListContext'
import useApi from '../../hooks/useApi'
import { timeAgo } from '../../lib/format'
import { historyToMovie } from '../../lib/movies'

const formatDay = (iso) => (iso ? new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)) : null)

function Info({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-line bg-ink/60 p-4">
      <Icon size={18} className="mt-0.5 shrink-0 text-amber" aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-xs font-bold uppercase tracking-wide text-muted">{label}</dt>
        <dd className="mt-1 break-words font-bold">{value}</dd>
      </div>
    </div>
  )
}

function Stat({ to, icon: Icon, label, value }) {
  const Tile = to ? Link : 'div'
  return (
    <Tile to={to} className={`rounded-2xl border border-line bg-ink/60 p-3 sm:p-4 ${to ? 'transition hover:border-amber/50' : ''}`}>
      <Icon size={18} className="text-amber" aria-hidden="true" />
      <span className="mt-2 block font-display text-2xl font-extrabold tabular-nums">{value}</span>
      <span className="block text-xs text-muted">{label}</span>
    </Tile>
  )
}

function Activity() {
  const { count, ready } = useMyList()
  const history = useApi('/history', { limit: 4 })
  const reviews = useApi('/reviews/me', { limit: 1 })
  const recent = history.data?.results ?? []

  return (
    <Panel title="Your activity">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat to="/my-list" icon={Bookmark} label="In My List" value={ready ? count : '–'} />
        <Stat to="/history" icon={History} label="Watched" value={history.data?.total ?? '–'} />
        <Stat icon={Star} label="Reviews" value={reviews.data?.total ?? '–'} />
      </div>
      <h3 className="mb-2 mt-6 text-sm font-extrabold">Recently watched</h3>
      {history.error ? (
        <ErrorState compact error={history.error} title="Could not load your activity" onRetry={history.retry} />
      ) : history.loading ? (
        <div role="status" aria-label="Loading activity" className="h-24 animate-pulse rounded-2xl bg-raised" />
      ) : recent.length === 0 ? (
        <p className="text-sm text-muted">Nothing watched yet. <Link to="/available" className="font-bold text-amber hover:underline">See what is available</Link></p>
      ) : (
        <ul className="divide-y divide-line">
          {recent.map((entry) => {
            const movie = historyToMovie(entry)
            return (
              <li key={movie.id} className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <Link to={`/movie/${movie.id}`} className="min-w-0 truncate font-bold hover:text-amber">{movie.title}</Link>
                  <span className="shrink-0 text-xs text-muted">{entry.completed ? 'Finished' : `${Math.round(movie.progress * 100)}%`} · {timeAgo(entry.lastWatchedAt)}</span>
                </div>
                <div aria-hidden="true" className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-gradient-to-r from-amber to-ember" style={{ width: `${movie.progress * 100}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

export default function Overview({ user }) {
  return (
    <>
      <Panel title="Account information">
        <dl className="grid gap-3 sm:grid-cols-2">
          <Info icon={UserRound} label="Name" value={user.name} />
          <Info icon={Mail} label="Email" value={user.email} />
          <Info icon={ShieldCheck} label="Account type" value={user.role === 'admin' ? 'Administrator' : 'Member'} />
          <Info icon={CalendarDays} label="Member since" value={formatDay(user.createdAt)} />
          {user.lastLoginAt && <Info icon={LogIn} label="Last log in" value={formatDay(user.lastLoginAt)} />}
          {user.passwordChangedAt && <Info icon={KeyRound} label="Password changed" value={formatDay(user.passwordChangedAt)} />}
        </dl>
      </Panel>
      <Activity />
    </>
  )
}
