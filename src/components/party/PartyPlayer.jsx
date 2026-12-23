import { memo, useEffect, useRef, useState } from 'react'
import { Play } from 'lucide-react'
import VideoPlayer from '../player/VideoPlayer'
import Button from '../ui/Button'
import ErrorState from '../ui/ErrorState'
import LoadingSkeleton from '../ui/LoadingSkeleton'
import usePlaybackSource from '../../hooks/usePlaybackSource'
import { correction, expectedPosition } from '../../lib/partySync'

// `socket` is the room page's connection (usePartySocket), shared with chat and reactions.
function PartyPlayer({ socket, roomId, movieId, isHost, onFinished }) {
  const { source, error, renew, retry } = usePlaybackSource(movieId)
  const box = useRef(null)
  const join = useRef(() => {})
  const held = useRef(false) // the room is playing but this browser has not managed to start yet
  const finished = useRef(onFinished)
  useEffect(() => { finished.current = onFinished })
  const [notice, setNotice] = useState('Connecting…')
  const [blocked, setBlocked] = useState(false)
  const ready = Boolean(source)

  useEffect(() => {
    if (!ready || !socket) return undefined
    const video = () => box.current?.querySelector('video')
    let state = null
    let received = 0
    let synced = false // the host publishes nothing until it has adopted the room's state
    let timer
    // Following someone else's change (another tab of the host): do not publish position differences until the
    // person uses this tab, or two tabs could keep "correcting" each other.
    let obeying = false
    let started = false
    let unsent = false // the host changed something that did not reach the server

    // Autoplay refusal is normal browser behaviour, not an error: offer a button instead.
    const play = (v) => {
      held.current = true
      v.play().then(() => { held.current = false; setBlocked(false) }, (e) => {
        if (e.name === 'NotAllowedError') setBlocked(true)
        else held.current = false
      })
    }
    const apply = () => {
      const v = video()
      if (!state || !v || v.readyState < 1) return
      const target = expectedPosition(state, received, performance.now())
      const { seek, rate } = correction(v.currentTime, target, state.playing)
      // While buffering, wait; correcting now would only restart the download.
      if (seek !== null && !v.seeking && (v.readyState >= 3 || !synced || !state.playing)) v.currentTime = seek
      v.playbackRate = rate
      // A room that has never been controlled: the party has just started and the host's player is the source,
      // so it gets started (once) and is never paused to match the room.
      const untouched = isHost && state.version === 0 && !state.playing && !state.ended
      synced = true
      if ((state.playing || (untouched && !started)) && v.paused) play(v)
      else if (untouched && !v.paused) { started = true; publish() } // started before the room's state arrived
      else if (!state.playing) {
        held.current = false
        setBlocked(false)
        if (!v.paused) v.pause()
      }
      setNotice(state.ended ? 'The movie has finished.' : '')
    }
    const accept = (next, delay = 0) => {
      if (state && next.version < state.version) return // stale
      state = next
      received = performance.now() - delay
      finished.current?.(Boolean(next.ended))
    }
    const send = (event, extra, then) => {
      const sent = performance.now()
      socket.timeout(8000).emit(event, { roomId, ...extra }, (failed, reply) => {
        if (failed || reply.error) {
          if (event === 'playback:update') unsent = true
          return setNotice(reply?.error ?? 'Connection is slow. Retrying…')
        }
        accept(reply.state, (performance.now() - sent) / 2)
        then?.()
      })
    }
    // Heartbeat: rejoins after reconnects and recovers any missed event. The host is the source, so is not corrected.
    const sync = () => {
      if (!socket.connected) return
      send('playback:join', {}, () => {
        // The host's browser can cut the very first play() short (the video was still loading), so keep
        // trying until it has started once, and keep reporting until the room has heard about it.
        if (!isHost || !synced || held.current || (state.version === 0 && !started)) return apply()
        setNotice(state.ended ? 'The movie has finished.' : '')
        if (unsent || state.version === 0) { unsent = false; publish() }
        return undefined
      })
    }
    join.current = sync

    const publish = () => {
      clearTimeout(timer)
      timer = setTimeout(() => { // debounced, so dragging the seek bar sends one seek
        const v = video()
        if (!synced || !v || v.readyState < 1 || v.seeking) return
        const playing = !v.paused && !v.ended
        // A host whose own browser could not start yet must not pause everyone else.
        // While obeying, only a real play/pause change counts (a headset or picture-in-picture button gives no
        // tap or key to notice); drift after a slow seek or buffering must not be sent back.
        if ((held.current && !playing) || (obeying && playing === state.playing)) return
        obeying = false
        const drift = Math.abs(v.currentTime - expectedPosition(state, received, performance.now()))
        if (playing === state.playing && drift <= 1) return
        if (socket.connected) send('playback:update', { position: v.currentTime, playing })
        else unsent = true
      }, 250)
    }
    // First successful start after play() was asked for, or refused: a party that was never controlled begins
    // here; otherwise jump to where everyone else is, instead of sending them back to our old position.
    const resume = () => {
      if (state) started = true
      held.current = false
      setBlocked(false)
      if (isHost && state && state.version === 0 && !state.playing) return publish()
      if (isHost && state) obeying = true
      return setTimeout(apply, 0)
    }
    const onMedia = (e) => {
      const v = e.target
      if (v.tagName !== 'VIDEO') return
      if (e.type === 'ratechange') {
        // Everyone watches at the same speed; guests are corrected by the drift rules.
        if (isHost && v.playbackRate !== 1) v.playbackRate = 1
        return
      }
      if (e.type === 'playing' && state && !held.current) started = true
      if (held.current && e.type !== 'loadedmetadata') {
        if (e.type === 'playing') resume()
        return
      }
      if (isHost && synced) publish()
      else if (e.type === 'loadedmetadata' || e.type === 'playing' || !isHost) setTimeout(apply, 0) // guests are snapped back
    }
    const events = ['play', 'pause', 'seeked', 'playing', 'loadedmetadata', 'ratechange']
    const el = box.current
    events.forEach((n) => el.addEventListener(n, onMedia, true))
    const listeners = {
      connect: sync,
      disconnect: () => setNotice('Reconnecting…'),
      connect_error: () => setNotice('Cannot reach the party server. Retrying…'),
      'playback:state': (next) => {
        if (isHost) obeying = true
        accept(next)
        apply()
      },
    }
    for (const [name, fn] of Object.entries(listeners)) socket.on(name, fn)
    const takeOver = (e) => { if (!e.target.closest?.('textarea, input')) obeying = false }
    window.addEventListener('keydown', takeOver, true)
    el.addEventListener('pointerdown', takeOver, true)
    sync() // the socket is usually connected already
    const beat = setInterval(sync, 4000)
    return () => {
      clearInterval(beat)
      clearTimeout(timer)
      events.forEach((n) => el.removeEventListener(n, onMedia, true))
      window.removeEventListener('keydown', takeOver, true)
      el.removeEventListener('pointerdown', takeOver, true)
      for (const [name, fn] of Object.entries(listeners)) socket.off(name, fn)
    }
  }, [ready, socket, roomId, isHost, movieId])

  // play() must be called inside the tap itself (iOS), then the room's position is fetched.
  const startHere = () => {
    setBlocked(false)
    held.current = true
    box.current?.querySelector('video')?.play().catch(() => setBlocked(true))
    join.current()
  }

  if (error) return <ErrorState error={{ message: 'This video could not be loaded.' }} title="Playback unavailable" onRetry={retry} />
  if (!source) return <LoadingSkeleton />
  return (
    <div ref={box}>
      <VideoPlayer movieId={movieId} title={source.title} source={source} onRenew={renew} />
      <p role="status" className="mt-2 text-sm text-muted">{notice || (isHost ? 'You control playback for everyone.' : 'The host controls playback.')}</p>
      {blocked && (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-3 rounded-xl border border-amber/50 bg-amber/10 p-3 text-sm">
          <span className="flex-1">Your browser needs one tap before it can play the movie.</span>
          <Button onClick={startHere}><Play size={18} /> Start watching</Button>
        </div>
      )}
    </div>
  )
}

// Chat messages and reactions re-render the page; the player does not need to.
export default memo(PartyPlayer)
