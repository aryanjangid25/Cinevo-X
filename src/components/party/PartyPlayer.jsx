import { useEffect, useRef, useState } from 'react'
import VideoPlayer from '../player/VideoPlayer'
import Button from '../ui/Button'
import ErrorState from '../ui/ErrorState'
import LoadingSkeleton from '../ui/LoadingSkeleton'
import usePlaybackSource from '../../hooks/usePlaybackSource'
import { correction, expectedPosition } from '../../lib/partySync'

// `socket` is the room page's connection (usePartySocket), shared with chat and reactions.
export default function PartyPlayer({ socket, roomId, movieId, isHost, onFinished }) {
  const { source, error, renew, retry } = usePlaybackSource(movieId)
  const box = useRef(null)
  const join = useRef(() => {})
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

    const apply = () => {
      const v = video()
      if (!state || !v || v.readyState < 1) return
      const target = expectedPosition(state, received, performance.now())
      const { seek, rate } = correction(v.currentTime, target, state.playing)
      // While buffering, wait; correcting now would only restart the download.
      if (seek !== null && !v.seeking && (v.readyState >= 3 || !synced || !state.playing)) v.currentTime = seek
      v.playbackRate = rate
      if (state.playing && v.paused) v.play().then(() => setBlocked(false), (e) => { if (e.name === 'NotAllowedError') setBlocked(true) })
      else if (!state.playing && !v.paused) v.pause()
      synced = true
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
        if (failed || reply.error) return setNotice(reply?.error ?? 'Connection is slow. Retrying…')
        accept(reply.state, (performance.now() - sent) / 2)
        then?.()
      })
    }
    // Heartbeat: rejoins after reconnects and recovers any missed event. The host is the source, so is not corrected.
    const sync = () => { if (socket.connected) send('playback:join', {}, () => { if (!isHost || !synced) apply() }) }
    join.current = () => { synced = false; state = null; sync() }

    const publish = () => {
      clearTimeout(timer)
      timer = setTimeout(() => { // debounced, so dragging the seek bar sends one seek
        const v = video()
        if (!synced || !v || v.readyState < 1 || v.seeking) return
        const playing = !v.paused && !v.ended
        const drift = Math.abs(v.currentTime - expectedPosition(state, received, performance.now()))
        if (playing !== state.playing || drift > 1) send('playback:update', { position: v.currentTime, playing })
      }, 250)
    }
    const onMedia = (e) => {
      if (e.target.tagName !== 'VIDEO') return
      if (isHost && synced) publish()
      else if (e.type === 'loadedmetadata' || e.type === 'playing' || !isHost) setTimeout(apply, 0) // guests are snapped back
    }
    const events = ['play', 'pause', 'seeked', 'playing', 'loadedmetadata']
    const el = box.current
    events.forEach((n) => el.addEventListener(n, onMedia, true))
    const listeners = {
      connect: sync,
      disconnect: () => setNotice('Reconnecting…'),
      connect_error: () => setNotice('Cannot reach the party server. Retrying…'),
      'playback:state': (next) => { accept(next); apply() },
    }
    for (const [name, fn] of Object.entries(listeners)) socket.on(name, fn)
    sync() // the socket is usually connected already
    const beat = setInterval(sync, 4000)
    return () => {
      clearInterval(beat)
      clearTimeout(timer)
      events.forEach((n) => el.removeEventListener(n, onMedia, true))
      for (const [name, fn] of Object.entries(listeners)) socket.off(name, fn)
    }
  }, [ready, socket, roomId, isHost, movieId])

  if (error) return <ErrorState error={{ message: 'This video could not be loaded.' }} title="Playback unavailable" onRetry={retry} />
  if (!source) return <LoadingSkeleton />
  return (
    <div ref={box}>
      <VideoPlayer movieId={movieId} title={source.title} source={source} onRenew={renew} />
      <p role="status" className="mt-2 text-sm text-muted">{notice || (isHost ? 'You control playback for everyone.' : 'The host controls playback.')}</p>
      {blocked && <Button className="mt-2" onClick={() => { setBlocked(false); join.current() }}>Join playback</Button>}
    </div>
  )
}
