import { useCallback, useEffect, useRef, useState } from 'react'
import { Captions, Gauge, Loader2, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, TriangleAlert, Volume1, Volume2, VolumeX } from 'lucide-react'
import usePlaybackProgress from '../../hooks/usePlaybackProgress'
import { api, apiText, resolveMediaUrl } from '../../lib/api'
import { formatClock } from '../../lib/format'
import {
  SEEK_BIG, SPEEDS, STALL_MS, bufferedEnd, chooseSubtitle, clamp, decideOnError, keyboardCommand, linkLifetimeMs, loadPrefs, nextSpeed, savePrefs, seekTarget, shouldRenewLink,
} from '../../lib/playback'
import PlayerMenu from './PlayerMenu'
import SeekBar from './SeekBar'

const IDLE_HIDE_MS = 3000

const iconButton = 'inline-flex h-11 w-10 shrink-0 items-center sm:w-11 justify-center rounded-full text-cream transition hover:bg-white/15 focus-visible:bg-white/15 active:scale-95'

// A full custom player around a native <video>: play/pause, seek (bar, buttons, keys), volume, speed, subtitles,
// fullscreen, resume, buffering indicator and error recovery (including quietly renewing an expired link).
//
//   source   { url, expiresAt, subtitles[], quality, durationSeconds }   from GET /api/playback/:id
//   onRenew  () => Promise<source>   asks the server for a fresh link; called when the current one stops working
//   startAt  seconds to resume from (0 = start)
export default function VideoPlayer({ movieId, title, source, onRenew, startAt = 0, onBack }) {
  const containerRef = useRef(null)
  const videoRef = useRef(null)
  const hideTimer = useRef(null)
  const restore = useRef(null) // { time, play } to apply after a renewed link has loaded
  const renewals = useRef(0)
  const renewedAt = useRef(0)
  const started = useRef(false) // initial resume applied
  const countedPlay = useRef(false)
  const lastTouch = useRef(false)
  const prefs = useRef(loadPrefs())
  const onRenewRef = useRef(onRenew)
  const expiryAt = useRef(0) // when the current link expires, by THIS device's clock
  const renewing = useRef(false)
  const wantPlay = useRef(false) // what the viewer wants (the element also pauses itself when a request fails)
  const lastRenew = useRef(0)
  useEffect(() => { onRenewRef.current = onRenew }, [onRenew])
  // A new link arrived (first load or after a renewal): note when it will expire.
  useEffect(() => {
    expiryAt.current = Date.now() + linkLifetimeMs(source)
    renewing.current = false
  }, [source])

  const [state, setState] = useState({ playing: false, current: 0, duration: source.durationSeconds ?? 0, buffered: 0, waiting: true, ended: false })
  const [volume, setVolume] = useState(prefs.current.volume)
  const [muted, setMuted] = useState(prefs.current.muted)
  const [rate, setRate] = useState(1)
  const [fullscreen, setFullscreen] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [menu, setMenu] = useState(null)
  const [error, setError] = useState(null)
  const [tracks, setTracks] = useState([])
  const [subtitleId, setSubtitleId] = useState(null)
  const [resumed, setResumed] = useState(startAt > 0)

  const patch = (changes) => setState((s) => ({ ...s, ...changes }))

  usePlaybackProgress(movieId, videoRef)

  // ---- controls visibility (hide while playing and idle) --------------------------------------------------------------
  const wake = useCallback(() => {
    setControlsVisible(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setControlsVisible(false), IDLE_HIDE_MS)
  }, [])
  useEffect(() => () => clearTimeout(hideTimer.current), [])
  const keepVisible = !state.playing || menu !== null || Boolean(error)
  const showControls = controlsVisible || keepVisible

  // ---- renewing the playback link ------------------------------------------------------------------------------------------
  // Fetches a fresh link and resumes from the same moment (the new link changes <video src>; `restore` is applied once it loads).
  // `counted` renewals (errors, stalls) are limited by decideOnError; planned ones (the link is about to expire) are not.
  const renewNow = useCallback(({ time, play, counted }) => {
    if (renewing.current) return
    renewing.current = true
    lastRenew.current = Date.now()
    if (counted) renewals.current += 1
    renewedAt.current = time
    restore.current = { time, play: play ?? wantPlay.current }
    patch({ waiting: true })
    onRenewRef.current().catch((err) => {
      renewing.current = false
      restore.current = null
      patch({ waiting: false, playing: false })
      setError({ kind: 'network', message: err?.status === 404 ? 'This movie is no longer available to watch.' : 'We could not get a new playback link. Check your connection and try again.' })
    })
  }, [])

  // Browsers do not reliably report a failed request once a link has expired (Chromium just stops, silently), so a
  // fresh link is fetched BEFORE video is requested with an old one: when seeking, resuming, or nearing expiry.
  const renewIfDue = useCallback(() => {
    const v = videoRef.current
    if (renewing.current || !started.current || Date.now() - lastRenew.current < 15_000) return
    if (shouldRenewLink({ expiresAtLocal: expiryAt.current, current: v.currentTime, bufferedEnd: bufferedEnd(v.buffered, v.currentTime), duration: v.duration })) {
      renewNow({ time: v.currentTime, counted: false })
    }
  }, [renewNow])

  // ---- video events ---------------------------------------------------------------------------------------------------
  useEffect(() => {
    const v = videoRef.current
    v.volume = prefs.current.volume
    v.muted = prefs.current.muted

    const onMeta = () => {
      patch({ duration: v.duration, waiting: false })
      const pending = restore.current
      if (pending) {
        started.current = true
        v.currentTime = Math.min(pending.time, v.duration || pending.time)
        if (pending.play) v.play().catch(() => {})
        restore.current = null
      } else if (!started.current) {
        started.current = true
        if (startAt > 0) v.currentTime = startAt
        v.play().catch(() => {}) // blocked autoplay just leaves the big Play button showing
      }
    }
    const onTime = () => {
      if (restore.current) return // the element is mid-reload after a renewal (it reports 0): keep the real position on screen
      patch({ current: v.currentTime, buffered: bufferedEnd(v.buffered, v.currentTime) })
      if (renewals.current > 0 && v.currentTime - renewedAt.current > 10) renewals.current = 0 // playing steadily again
      renewIfDue() // link about to expire while playing
    }
    const onPlaying = () => {
      wantPlay.current = true
      patch({ playing: true, waiting: false, ended: false })
      setError(null)
      if (!countedPlay.current) { countedPlay.current = true; api(`/playback/${movieId}/play`, { method: 'POST' }).catch(() => {}) }
    }
    const onError = () => {
      const decision = decideOnError({ code: v.error?.code, renewals: renewals.current })
      if (decision.action === 'ignore') return
      if (decision.action === 'fail') { patch({ waiting: false, playing: false }); setError(decision); return }
      renewNow({ time: started.current ? v.currentTime || 0 : startAt, play: started.current ? undefined : true, counted: true }) // ignored if a renewal is already under way
    }
    const events = {
      loadedmetadata: onMeta, durationchange: () => patch({ duration: v.duration }), timeupdate: onTime, progress: onTime,
      play: () => { wantPlay.current = true; patch({ playing: true }); renewIfDue() }, // intent first: a renewal triggered right here must resume playing
      pause: () => { patch({ playing: false }); if (!v.error && !renewing.current && !v.seeking) wantPlay.current = false }, // a failed request pauses the element too: that is not the viewer's choice
      playing: onPlaying,
      waiting: () => patch({ waiting: true }), stalled: () => patch({ waiting: true }),
      canplay: () => patch({ waiting: false }), seeking: () => { patch({ waiting: true }); renewIfDue() }, seeked: () => patch({ waiting: false }),
      ended: () => { wantPlay.current = false; patch({ ended: true, playing: false }) }, error: onError,
      ratechange: () => setRate(v.playbackRate),
      volumechange: () => { setVolume(v.volume); setMuted(v.muted); savePrefs({ volume: v.volume, muted: v.muted, subtitle: prefs.current.subtitle }) },
    }
    for (const [name, fn] of Object.entries(events)) v.addEventListener(name, fn)
    // A cached video can finish loading its metadata before these listeners exist; do not miss it.
    if (v.readyState >= 1) onMeta()
    return () => { for (const [name, fn] of Object.entries(events)) v.removeEventListener(name, fn) }
    // The listeners read mutable refs; they only need re-creating when the movie changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movieId, renewNow, renewIfDue])

  // ---- subtitles: fetched with the viewer's session, then handed to <track> as local blobs ----------------------------------
  const subtitleKey = source.subtitles.map((s) => s.id).join(',')
  useEffect(() => {
    const controller = new AbortController()
    const urls = []
    Promise.all(source.subtitles.map(async (s) => {
      try {
        const text = await apiText(`/playback/${movieId}/subtitles/${s.id}`, { signal: controller.signal })
        const url = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }))
        urls.push(url)
        return { ...s, url }
      } catch { return null } // a missing subtitle should never stop the movie
    })).then((loaded) => {
      if (controller.signal.aborted) return
      const ok = loaded.filter(Boolean)
      setTracks(ok)
      setSubtitleId(chooseSubtitle(ok, prefs.current.subtitle))
    })
    return () => { controller.abort(); urls.forEach((u) => URL.revokeObjectURL(u)) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movieId, subtitleKey])

  useEffect(() => {
    const list = videoRef.current.textTracks
    tracks.forEach((t, i) => { if (list[i]) list[i].mode = t.id === subtitleId ? 'showing' : 'disabled' })
  }, [tracks, subtitleId])

  // ---- stall watchdog: data that never arrives is treated like a lost connection --------------------------------------------
  useEffect(() => {
    if (!state.waiting || error) return undefined
    const timer = setTimeout(() => {
      const v = videoRef.current
      const decision = decideOnError({ code: 2, renewals: renewals.current })
      if (decision.action === 'renew') renewNow({ time: started.current ? v.currentTime || 0 : startAt, play: started.current ? undefined : true, counted: true })
      else if (!renewing.current) { patch({ waiting: false, playing: false }); setError(decision) }
    }, STALL_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.waiting, error, source.url])

  // ---- fullscreen -------------------------------------------------------------------------------------------------------
  useEffect(() => {
    const change = () => setFullscreen(document.fullscreenElement === containerRef.current)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])

  // ---- actions ----------------------------------------------------------------------------------------------------------
  const video = () => videoRef.current
  const togglePlay = useCallback(() => {
    const v = video()
    if (v.ended) v.currentTime = 0
    if (v.paused || v.ended) { wantPlay.current = true; v.play().catch(() => {}) } else { wantPlay.current = false; v.pause() }
  }, [])
  // While a renewed link is loading the element sits at 0; the viewer's latest seek then becomes the point to resume from.
  const seekBy = useCallback((delta) => {
    const v = video()
    const pending = restore.current
    const target = seekTarget(pending ? pending.time : v.currentTime, delta, v.duration || source.durationSeconds)
    if (pending) { pending.time = target; patch({ current: target }) } else v.currentTime = target
  }, [source.durationSeconds])
  const seekTo = useCallback((t) => {
    const v = video()
    const target = clamp(t, 0, v.duration || source.durationSeconds || t)
    if (restore.current) { restore.current.time = target; patch({ current: target }) } else v.currentTime = target
  }, [source.durationSeconds])
  const setVolumeTo = useCallback((value) => { const v = video(); v.volume = clamp(value, 0, 1); v.muted = v.volume === 0 }, [])
  const toggleMute = useCallback(() => { const v = video(); v.muted = !v.muted; if (!v.muted && v.volume === 0) v.volume = 0.5 }, [])
  const toggleFullscreen = useCallback(() => {
    const c = containerRef.current
    if (document.fullscreenElement) document.exitFullscreen()
    else if (c.requestFullscreen) c.requestFullscreen().catch(() => {})
    else if (video().webkitEnterFullscreen) video().webkitEnterFullscreen() // iPhone Safari only fullscreens the bare <video>
  }, [])
  const chooseSpeed = useCallback((r) => { video().playbackRate = r }, [])
  const chooseSubtitleTrack = useCallback((id) => {
    const value = id === 'off' ? null : id
    setSubtitleId(value)
    const language = tracks.find((t) => t.id === value)?.language ?? null
    prefs.current = { ...prefs.current, subtitle: language }
    savePrefs({ volume: video().volume, muted: video().muted, subtitle: language })
  }, [tracks])
  const retry = () => {
    renewals.current = 0
    renewing.current = false
    setError(null)
    const v = video()
    renewNow({ time: started.current ? v.currentTime || state.current : startAt, play: true, counted: false })
  }

  // ---- keyboard ---------------------------------------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e) => {
      if (['TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable) return
      if (e.target.getAttribute?.('role') === 'slider' && ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) return
      const cmd = keyboardCommand({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, targetTag: e.target.tagName })
      if (!cmd) return
      e.preventDefault()
      wake()
      const v = video()
      switch (cmd.type) {
        case 'toggle': togglePlay(); break
        case 'seek': seekBy(cmd.value); break
        case 'volume': setVolumeTo(v.volume + cmd.value); break
        case 'mute': toggleMute(); break
        case 'fullscreen': toggleFullscreen(); break
        case 'captions': if (tracks.length) chooseSubtitleTrack(subtitleId ? 'off' : tracks[0].id); break
        case 'speed': chooseSpeed(nextSpeed(v.playbackRate, cmd.value)); break
        case 'jump': if (v.duration) v.currentTime = v.duration * cmd.value; break
        default:
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [wake, togglePlay, seekBy, setVolumeTo, toggleMute, toggleFullscreen, chooseSpeed, chooseSubtitleTrack, tracks, subtitleId])

  const closeMenu = useCallback(() => setMenu(null), [])
  const onSurfaceClick = () => {
    if (lastTouch.current && !controlsVisible) { wake(); return } // first tap on a phone only reveals the controls
    togglePlay()
    wake()
  }

  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  const speedItems = SPEEDS.map((s) => ({ value: s, label: s === 1 ? 'Normal' : `${s}×` }))
  const subtitleItems = [{ value: 'off', label: 'Off' }, ...tracks.map((t) => ({ value: t.id, label: t.label }))]
  const showBigPlay = !state.playing && !state.waiting && !error

  return (
    <div ref={containerRef} role="region" aria-label={`Video player: ${title}`}
      onPointerMove={wake} onPointerDown={(e) => { lastTouch.current = e.pointerType === 'touch' }}
      className={`group relative isolate overflow-hidden bg-black text-cream select-none ${fullscreen ? 'h-screen w-screen' : 'aspect-video w-full rounded-2xl shadow-2xl shadow-black/60'} ${showControls ? '' : 'cursor-none'}`}>
      <video ref={videoRef} src={resolveMediaUrl(source.url)} preload="metadata" playsInline
        onClick={onSurfaceClick} onDoubleClick={toggleFullscreen}
        className="player-video h-full w-full bg-black object-contain">
        {tracks.map((t) => <track key={t.id} kind="subtitles" srcLang={t.language} label={t.label} src={t.url} />)}
      </video>

      {/* Buffering / loading */}
      {state.waiting && !error && (
        <div role="status" aria-live="polite" className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Loader2 size={52} className="animate-spin text-amber drop-shadow-lg" aria-hidden="true" />
          <span className="sr-only">Loading video</span>
        </div>
      )}

      {/* Big play / replay button */}
      {showBigPlay && (
        <button type="button" onClick={togglePlay} aria-label={state.ended ? 'Watch again' : 'Play'}
          className="absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-amber ring-2 ring-amber/70 backdrop-blur transition hover:scale-105 hover:bg-black/75">
          {state.ended ? <RotateCcw size={34} aria-hidden="true" /> : <Play size={38} className="translate-x-0.5" fill="currentColor" aria-hidden="true" />}
        </button>
      )}

      {/* Resume notice */}
      {resumed && state.current > 0 && startAt > 0 && state.current < startAt + 8 && (
        <div className="absolute left-3 top-3 flex items-center gap-3 rounded-full bg-black/70 py-1.5 pl-4 pr-2 text-sm backdrop-blur" role="status">
          <span>Resumed from {formatClock(startAt)}</span>
          <button type="button" onClick={() => { seekTo(0); setResumed(false) }} className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold hover:bg-white/25">Start over</button>
        </div>
      )}

      {/* Error */}
      {error && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/85 px-6 text-center">
          <TriangleAlert size={40} className="text-ember" aria-hidden="true" />
          <p className="max-w-md text-base font-semibold">{error.message}</p>
          <div className="flex gap-3">
            <button type="button" onClick={retry} className="inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-amber to-ember px-5 text-sm font-bold text-ink hover:brightness-110"><RotateCw size={16} aria-hidden="true" /> Try again</button>
            {onBack && <button type="button" onClick={onBack} className="inline-flex h-11 items-center rounded-full bg-white/10 px-5 text-sm font-bold hover:bg-white/20">Back</button>}
          </div>
        </div>
      )}

      {/* Controls */}
      <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-3 pb-2 pt-12 transition-opacity duration-300 sm:px-4 ${showControls && !error ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        <SeekBar current={state.current} duration={state.duration} buffered={state.buffered} onSeek={seekTo} />
        <div className="mt-1 flex items-center gap-0.5 sm:gap-1">
          <button type="button" className={iconButton} onClick={togglePlay} aria-label={state.playing ? 'Pause' : 'Play'}>
            {state.playing ? <Pause size={24} fill="currentColor" aria-hidden="true" /> : <Play size={24} fill="currentColor" aria-hidden="true" />}
          </button>
          <button type="button" className={iconButton} onClick={() => seekBy(-SEEK_BIG)} aria-label={`Back ${SEEK_BIG} seconds`}><RotateCcw size={21} aria-hidden="true" /></button>
          <button type="button" className={iconButton} onClick={() => seekBy(SEEK_BIG)} aria-label={`Forward ${SEEK_BIG} seconds`}><RotateCw size={21} aria-hidden="true" /></button>
          <button type="button" className={`${iconButton} max-sm:hidden`} onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted}><VolumeIcon size={22} aria-hidden="true" /></button>
          <input type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} onChange={(e) => setVolumeTo(Number(e.target.value))} aria-label="Volume"
            className="hidden h-1 w-20 cursor-pointer accent-amber sm:block" />
          <span className="ml-1 shrink-0 whitespace-nowrap text-xs tabular-nums text-cream/90 sm:ml-2 sm:text-sm" aria-label="Time">
            {formatClock(state.current)} <span className="text-muted">/ {formatClock(state.duration)}</span>
          </span>
          <span className="min-w-0 flex-1" />
          {source.quality && <span className="mr-1 hidden rounded border border-amber/60 px-1.5 py-0.5 text-[11px] font-bold text-amber sm:inline" title="Verified video quality">{source.quality}</span>}
          {tracks.length > 0 && (
            <PlayerMenu id="menu-subtitles" label="Subtitles" icon={Captions} items={subtitleItems} selected={subtitleId ?? 'off'}
              onSelect={chooseSubtitleTrack} open={menu === 'subtitles'} onToggle={() => setMenu(menu === 'subtitles' ? null : 'subtitles')} onClose={closeMenu} />
          )}
          <PlayerMenu id="menu-speed" label="Playback speed" icon={Gauge} buttonText={rate === 1 ? '' : `${rate}×`} items={speedItems} selected={rate}
            onSelect={chooseSpeed} open={menu === 'speed'} onToggle={() => setMenu(menu === 'speed' ? null : 'speed')} onClose={closeMenu} />
          <button type="button" className={iconButton} onClick={toggleFullscreen} aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
            {fullscreen ? <Minimize size={22} aria-hidden="true" /> : <Maximize size={22} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </div>
  )
}
