import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Check, Info, Lock, LockOpen, MessageCircle, PanelRightClose, Settings, Users } from 'lucide-react'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingSkeleton from '../components/ui/LoadingSkeleton'
import Poster from '../components/movie/Poster'
import PartyPlayer from '../components/party/PartyPlayer'
import MoviePicker from '../components/party/MoviePicker'
import RoomSettings from '../components/party/RoomSettings'
import ChatPanel from '../components/party/ChatPanel'
import CompletionScreen from '../components/party/CompletionScreen'
import InvitePanel from '../components/party/InvitePanel'
import ParticipantList from '../components/party/ParticipantList'
import { FloatingReactions, ReactionBar } from '../components/party/Reactions'
import ConnectionStatus from '../components/party/ConnectionStatus'
import { panelClass } from '../components/party/styles'
import { useToast } from '../context/ToastContext'
import useDocumentTitle from '../hooks/useDocumentTitle'
import usePartySocket from '../hooks/usePartySocket'
import { api, isAbort } from '../lib/api'

const POLL_MS = 5000 // fallback while the socket is down
const LIVE_POLL_MS = 20_000 // socket events announce changes; this only catches expiry and keeps the room alive
const LABELS = { waiting: 'Waiting', ready: 'Ready', active: 'Party started', ended: 'Ended', expired: 'Expired' }
const CLOSED = ['ended', 'expired']

export default function WatchPartyRoom() {
  useDocumentTitle('Watch Party room')
  const { id } = useParams()
  return <Room key={id} id={id} />
}

const details = (movie) => [movie?.year, movie?.genres.join(', '), movie?.runtime && `${movie.runtime} min`].filter(Boolean).join(' · ')

function MovieHero({ room, children }) {
  const { movie } = room
  return (
    <section className={`${panelClass} flex flex-col gap-4 sm:flex-row`}>
      {movie && <div className="aspect-[2/3] w-32 shrink-0 self-start overflow-hidden rounded-xl sm:w-40"><Poster movie={movie} sizes="160px" priority /></div>}
      <div className="min-w-0">
        <h1 className="text-3xl font-extrabold">{movie?.title ?? 'Movie removed'}</h1>
        <p className="mt-1 text-sm text-muted">{details(movie)}</p>
        <p className="mt-3 line-clamp-4 text-sm text-muted">{movie?.overview}</p>
        {!room.movieAvailable && <p className="mt-3 text-sm text-ember">This movie is not available to watch right now.</p>}
        {children}
      </div>
    </section>
  )
}

function Room({ id }) {
  const navigate = useNavigate()
  const { notify } = useToast()
  const [room, setRoom] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState('')
  const [tick, setTick] = useState(0)
  const [panel, setPanel] = useState(true)
  const [tab, setTab] = useState('chat')
  const [seen, setSeen] = useState(null) // id of the last chat message the viewer has had on screen
  const [finished, setFinished] = useState(false)
  const path = `/watch-party/rooms/${id}`

  // Several events often arrive together (someone joins: a message, a change); reload once for them.
  const reload = useMemo(() => {
    let timer
    const run = () => { clearTimeout(timer); timer = setTimeout(() => setTick((n) => n + 1), 150) }
    run.cancel = () => clearTimeout(timer)
    return run
  }, [])
  useEffect(() => reload.cancel, [reload])
  const { pathname } = useLocation()
  const closed = CLOSED.includes(room?.status)
  const live = usePartySocket(id, Boolean(room) && !closed && ![401, 404].includes(error?.status), {
    onChange: reload,
    onRemoved: (reason) => { if (reason === 'removed') notify('The host removed you from this room.', { type: 'error' }); reload() },
  })

  // Reload now, then again a while after each answer.
  useEffect(() => {
    const controller = new AbortController()
    let timer
    const load = () => api(path, { signal: controller.signal }).then(
      (data) => { setRoom(data); setError(null); if (!CLOSED.includes(data.status)) timer = setTimeout(load, live.connected ? LIVE_POLL_MS : POLL_MS) },
      // Only trouble that can pass is retried: no connection, rate limit or a server error.
      (err) => { if (!isAbort(err)) { setError(err); if (!err.status || err.status === 429 || err.status >= 500) timer = setTimeout(load, POLL_MS * 2) } },
    )
    load()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [path, tick, live.connected])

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
      reload() // drops any poll already in flight, so it cannot overwrite this answer
    }
  }

  const chatVisible = panel && (tab === 'chat' || room?.status !== 'active')
  const lastId = live.messages.at(-1)?.id ?? null
  if (chatVisible && lastId !== seen) setSeen(lastId)
  const unread = chatVisible ? 0 : live.messages.filter((m) => m.kind !== 'system' && (!seen || m.id > seen)).length

  if (error?.status === 401 || live.status === 'signed-out') {
    return (
      <div className="container-page pt-28">
        <ErrorState error={{ message: 'Your sign-in has ended. Log in again to return to the party.' }} title="Signed out" />
        <Link to="/login" state={{ from: pathname }} reloadDocument className="mt-4 inline-block font-bold text-amber underline">Log in again</Link>
      </div>
    )
  }
  if (error?.status === 404 || (error && !room)) return <div className="container-page pt-28"><ErrorState error={error} title="Room unavailable" /><Button to="/watch-party" className="mt-4">Back to Watch Party</Button></div>
  if (!room) return <LoadingSkeleton />

  if (closed) {
    return (
      <div className="container-page max-w-2xl! pb-16 pt-24">
        <CompletionScreen room={room} heading={room.startedAt ? 'That’s a wrap' : `This room has ${room.status}`}>
          <Button variant="secondary" to="/watch-party">New Watch Party</Button>
        </CompletionScreen>
      </div>
    )
  }

  const { movie, participants, isHost } = room
  const me = participants.find((p) => p.isYou)
  const readyCount = participants.filter((p) => p.ready).length
  const active = room.status === 'active'
  const playing = active && movie && room.movieAvailable
  const leave = async () => { if (await act('/leave', 'POST')) navigate('/watch-party') }
  const people = (
    <ParticipantList participants={participants} presence={live.presence} connected={live.connected} isHost={isHost} closed={closed} busy={busy}
      className={active ? '' : 'sm:grid-cols-2'}
      onRemove={(userId) => act(`/participants/${userId}`, 'DELETE')} onTransfer={(userId) => act('/host', 'POST', { userId })} />
  )
  // Arrow keys move between the two tabs, as screen-reader users expect.
  const onTabKey = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    const next = tab === 'chat' ? 'people' : 'chat'
    setTab(next)
    document.getElementById(`tab-${next}`)?.focus()
  }
  const tabButton = (name, label, Icon, badge) => (
    <button type="button" role="tab" id={`tab-${name}`} aria-selected={tab === name} aria-controls={`panel-${name}`} onClick={() => setTab(name)} onKeyDown={onTabKey} tabIndex={tab === name ? 0 : -1}
      className={`flex flex-1 items-center justify-center gap-2 border-b-2 py-3 text-sm font-bold ${tab === name ? 'border-amber text-cream' : 'border-transparent text-muted hover:text-cream'}`}>
      <Icon size={16} aria-hidden="true" /> {label}
      {badge ? <span className="rounded-full bg-amber px-1.5 text-xs text-ink">{badge}</span> : null}
    </button>
  )

  return (
    <div className={`container-page grid items-start gap-4 pb-16 pt-24 ${panel ? 'lg:grid-cols-[minmax(0,1fr)_22rem]' : ''}`}>
      <div className="flex min-w-0 flex-col gap-4 lg:col-start-1">
        <ConnectionStatus status={live.status} onRetry={live.retry} />
        {playing ? (
          <>
            <div className="relative">
              <PartyPlayer key={`${room.id}-${movie.id}`} socket={live.socket} roomId={room.id} movieId={movie.id} isHost={isHost} onFinished={setFinished} />
              <FloatingReactions reactions={live.reactions} className="aspect-video" />
            </div>
            <ReactionBar onReact={live.react} disabled={!live.connected} />
            {finished && <CompletionScreen room={room} heading="The movie has finished" />}
          </>
        ) : (
          <>
            <div className="relative">
              <MovieHero room={room}>
                {isHost && !active && <Button variant="secondary" size="sm" className="mt-4" onClick={() => setDialog('movie')}>Change movie</Button>}
              </MovieHero>
              <FloatingReactions reactions={live.reactions} className="bottom-0" />
            </div>
            <ReactionBar onReact={live.react} disabled={!live.connected} />
          </>
        )}
      </div>

      {/* Hidden rather than removed when collapsed, so a half-written message survives. */}
      <aside aria-label="Party chat and people" className={`${panel ? 'flex' : 'hidden'} h-[70dvh] min-h-96 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:h-[calc(100dvh-6rem)]`}>
          <div className="flex items-center border-b border-line">
            {active ? (
              <div role="tablist" aria-label="Party panel" className="flex flex-1">
                {tabButton('chat', 'Chat', MessageCircle, unread)}
                {tabButton('people', `People (${participants.length})`, Users)}
              </div>
            ) : <h2 className="flex-1 px-4 py-3 text-sm font-bold">Party chat</h2>}
            <button type="button" onClick={() => setPanel(false)} aria-label="Hide chat panel" className="mr-1 grid size-11 place-items-center rounded-lg text-muted hover:bg-white/10 hover:text-cream"><PanelRightClose size={18} /></button>
          </div>
          {/* Hidden rather than removed, so a half-written message survives a tab change. */}
          <div id="panel-chat" className={`${chatVisible ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col`}>
            <ChatPanel messages={live.messages} loaded={live.loaded} joinError={live.joinError} connected={live.connected} selfId={me?.id} isHost={isHost} onSend={live.send} />
          </div>
          {active && tab === 'people' && <div id="panel-people" className="flex-1 overflow-y-auto p-3">{people}</div>}
      </aside>
      {!panel && (
        <Button variant="secondary" className="justify-self-start lg:fixed lg:bottom-6 lg:right-6 lg:z-30" onClick={() => setPanel(true)}>
          <MessageCircle size={18} /> Show chat
          {unread > 0 && <span className="rounded-full bg-amber px-1.5 text-xs text-ink">{unread}</span>}
        </Button>
      )}

      <div className="flex min-w-0 flex-col gap-4 lg:col-start-1">
        {error && <p role="alert" className="text-sm text-ember">{error.message}</p>}
        {!active && (
          <section className={panelClass} aria-label="Waiting room">
            <h2 className="text-xl font-bold">Waiting for friends...</h2>
            <p className="mt-1 text-sm text-muted">
              Hosted by {participants.find((p) => p.isHost)?.name ?? 'someone'} · {participants.length} of {room.participantLimit} joined · {readyCount} ready
            </p>
            <div className="mt-4">{people}</div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button variant={me?.ready ? 'secondary' : 'primary'} disabled={busy} onClick={() => act('/ready', 'PUT', { ready: !me?.ready })}>
                <Check size={18} /> {me?.ready ? 'Not ready' : "I'm ready"}
              </Button>
              {isHost && <Button disabled={busy || Boolean(room.startBlocker)} onClick={() => act('/start', 'POST')}>Start Party</Button>}
              {isHost && room.startBlocker && <p className="text-sm text-muted">{room.startBlocker}</p>}
            </div>
          </section>
        )}
        {playing && (
          <details className={panelClass}>
            <summary className="flex cursor-pointer items-center gap-2 font-bold"><Info size={18} className="text-amber" aria-hidden="true" /> About {movie.title}</summary>
            <div className="mt-4 flex gap-4">
              <div className="aspect-[2/3] w-24 shrink-0 self-start overflow-hidden rounded-lg"><Poster movie={movie} sizes="96px" /></div>
              <div className="min-w-0 text-sm text-muted">
                <p>{details(movie)}</p>
                <p className="mt-2">{movie.overview}</p>
                <p className="mt-2">{LABELS[room.status]} · {participants.length} watching{room.isLocked && ' · Locked'}</p>
              </div>
            </div>
          </details>
        )}
        <InvitePanel room={room} status={`${LABELS[room.status]}${room.isLocked ? ' · Locked' : ''}${room.hasPassword ? ' · Password' : ''}`}>
          {isHost && (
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
          <Button variant="ghost" size="sm" className="self-start" disabled={busy} onClick={leave}>Leave room</Button>
        </InvitePanel>
      </div>

      <RoomSettings open={dialog === 'settings'} onClose={() => setDialog('')} room={room} onSave={(changes) => act('', 'PATCH', changes)} />
      <MoviePicker open={dialog === 'movie'} onClose={() => setDialog('')} busy={busy} confirmLabel="Use this movie"
        onConfirm={async (m) => { if (await act('', 'PATCH', { tmdbId: m.id })) setDialog('') }} />
    </div>
  )
}
