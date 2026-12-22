import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, Copy, Crown, Lock, LockOpen, Settings, Share2, UserMinus } from 'lucide-react'
import Button from '../components/ui/Button'
import Avatar from '../components/ui/Avatar'
import ErrorState from '../components/ui/ErrorState'
import LoadingSkeleton from '../components/ui/LoadingSkeleton'
import Poster from '../components/movie/Poster'
import PartyPlayer from '../components/party/PartyPlayer'
import MoviePicker from '../components/party/MoviePicker'
import RoomSettings from '../components/party/RoomSettings'
import { panelClass } from '../components/party/styles'
import { useToast } from '../context/ToastContext'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { api, isAbort } from '../lib/api'

const POLL_MS = 5000 // Phase 2 can replace polling with socket events that carry the same room object.
const LABELS = { waiting: 'Waiting', ready: 'Ready', active: 'Party started', ended: 'Ended', expired: 'Expired' }

export default function WatchPartyRoom() {
  useDocumentTitle('Watch Party room')
  const { id } = useParams()
  return <Room key={id} id={id} />
}

function Room({ id }) {
  const navigate = useNavigate()
  const { notify } = useToast()
  const [room, setRoom] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState('')
  const [tick, setTick] = useState(0)
  const path = `/watch-party/rooms/${id}`

  // Reload now, then again a few seconds after each answer.
  useEffect(() => {
    const controller = new AbortController()
    let timer
    const load = () => api(path, { signal: controller.signal }).then(
      (data) => { setRoom(data); setError(null); if (!['ended', 'expired'].includes(data.status)) timer = setTimeout(load, POLL_MS) },
      (err) => { if (!isAbort(err)) { setError(err); if (err.status !== 404) timer = setTimeout(load, POLL_MS * 2) } },
    )
    load()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [path, tick])

  const act = async (suffix, method, body) => {
    setBusy(true)
    try {
      const data = await api(`${path}${suffix}`, { method, body })
      if (data) setRoom(data)
      return true
    } catch (err) {
      notify(Object.values(err.fieldErrors)[0] ?? err.message, { type: 'error' })
      return false
    } finally {
      setBusy(false)
      setTick((n) => n + 1) // drops any poll already in flight, so it cannot overwrite this answer
    }
  }

  if (error?.status === 404 || (error && !room)) return <div className="container-page pt-28"><ErrorState error={error} title="Room unavailable" /><Button to="/watch-party" className="mt-4">Back to Watch Party</Button></div>
  if (!room) return <LoadingSkeleton />

  const link = `${window.location.origin}/watch-party/join/${room.code}`
  const copy = (text, what) => Promise.resolve().then(() => navigator.clipboard.writeText(text))
    .then(() => notify(`${what} copied`), () => notify(`Could not copy. ${text}`, { type: 'error' }))
  const share = async () => {
    if (!navigator.share) return copy(link, 'Invitation link')
    try { await navigator.share({ title: 'Cinevo-X Watch Party', url: link }) } catch (err) { if (err.name !== 'AbortError') copy(link, 'Invitation link') }
  }
  const leave = async () => { if (await act('/leave', 'POST')) navigate('/watch-party') }

  const { movie, participants, isHost } = room
  const me = participants.find((p) => p.isYou)
  const readyCount = participants.filter((p) => p.ready).length
  const closed = room.status === 'ended' || room.status === 'expired'

  return (
    <div className="container-page grid gap-4 pb-16 pt-24 lg:grid-cols-3">
      {room.status === 'active' && movie && room.movieAvailable && (
        <section className="lg:col-span-3"><PartyPlayer key={`${room.id}-${isHost}`} roomId={room.id} movieId={movie.id} isHost={isHost} /></section>
      )}
      <section className={`${panelClass} flex flex-col gap-4 sm:flex-row lg:col-span-2`}>
        {movie && <div className="aspect-[2/3] w-32 shrink-0 self-start overflow-hidden rounded-xl sm:w-40"><Poster movie={movie} sizes="160px" priority /></div>}
        <div>
          <h1 className="text-3xl font-extrabold">{movie?.title ?? 'Movie removed'}</h1>
          <p className="mt-1 text-sm text-muted">{[movie?.year, movie?.genres.join(', '), movie?.runtime && `${movie.runtime} min`].filter(Boolean).join(' · ')}</p>
          <p className="mt-3 line-clamp-4 text-sm text-muted">{movie?.overview}</p>
          {!room.movieAvailable && <p className="mt-3 text-sm text-ember">This movie is not available to watch right now.</p>}
          {isHost && room.status !== 'active' && !closed && <Button variant="secondary" size="sm" className="mt-4" onClick={() => setDialog('movie')}>Change movie</Button>}
        </div>
      </section>

      <aside className={`${panelClass} flex flex-col gap-3`}>
        <p className="text-sm text-muted">{LABELS[room.status]}{room.isLocked && ' · Locked'}{room.hasPassword && ' · Password'}</p>
        <p className="font-mono text-3xl font-bold tracking-widest text-amber">{room.code}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => copy(room.code, 'Room code')}><Copy size={16} /> Code</Button>
          <Button variant="secondary" size="sm" onClick={() => copy(link, 'Invitation link')}><Copy size={16} /> Link</Button>
          <Button size="sm" onClick={share}><Share2 size={16} /> Invite friends</Button>
        </div>
        {isHost && !closed && (
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => act('', 'PATCH', { isLocked: !room.isLocked })}>
              {room.isLocked ? <><LockOpen size={16} /> Unlock</> : <><Lock size={16} /> Lock</>}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDialog('settings')}><Settings size={16} /> Settings</Button>
            {/* Two presses, so a stray click cannot end the room. */}
            <Button variant={dialog === 'end' ? 'danger' : 'ghost'} size="sm" disabled={busy} onClick={() => (dialog === 'end' ? act('/end', 'POST') : setDialog('end'))}>
              {dialog === 'end' ? 'Confirm end' : 'End room'}
            </Button>
          </div>
        )}
        {!closed && <Button variant="ghost" size="sm" disabled={busy} onClick={leave}>Leave room</Button>}
      </aside>

      <section className={`${panelClass} lg:col-span-3`} aria-live="polite">
        <h2 className="text-xl font-bold">{closed ? `This room has ${room.status}` : room.status === 'active' ? 'The party has started' : 'Waiting for friends...'}</h2>
        <p className="mt-1 text-sm text-muted">
          {room.status === 'active' ? `${participants.length} watching` : `${participants.length} of ${room.participantLimit} joined · ${readyCount} ready`}
        </p>
        {error && <p role="alert" className="mt-2 text-sm text-ember">{error.message}</p>}
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {participants.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-xl bg-raised p-3">
              <Avatar user={p} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{p.name}{p.isYou && ' (you)'}</p>
                <p className="flex items-center gap-2 text-xs text-muted">
                  {p.isHost && <span className="flex items-center gap-1 text-amber"><Crown size={12} /> Host</span>}
                  <span className={p.ready ? 'text-emerald-400' : ''}>{p.ready ? 'Ready' : 'Not ready'}</span>
                </p>
              </div>
              {isHost && !p.isYou && !closed && (
                <button type="button" disabled={busy} aria-label={`Remove ${p.name}`} onClick={() => act(`/participants/${p.id}`, 'DELETE')} className="rounded-lg p-2 text-muted hover:text-ember"><UserMinus size={16} /></button>
              )}
            </li>
          ))}
        </ul>
        {room.status !== 'active' && !closed && (
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button variant={me?.ready ? 'secondary' : 'primary'} disabled={busy} onClick={() => act('/ready', 'PUT', { ready: !me?.ready })}>
              <Check size={18} /> {me?.ready ? 'Not ready' : "I'm ready"}
            </Button>
            {isHost && <Button disabled={busy || Boolean(room.startBlocker)} onClick={() => act('/start', 'POST')}>Start Party</Button>}
            {isHost && room.startBlocker && <p className="text-sm text-muted">{room.startBlocker}</p>}
          </div>
        )}
      </section>

      <RoomSettings open={dialog === 'settings'} onClose={() => setDialog('')} room={room} onSave={(changes) => act('', 'PATCH', changes)} />
      <MoviePicker open={dialog === 'movie'} onClose={() => setDialog('')} busy={busy} confirmLabel="Use this movie"
        onConfirm={async (m) => { if (await act('', 'PATCH', { tmdbId: m.id })) setDialog('') }} />
    </div>
  )
}
