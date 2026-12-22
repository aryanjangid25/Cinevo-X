import { useRef, useState } from 'react'
import { SEEK_BIG, SEEK_SMALL, clamp } from '../../lib/playback'
import { formatClock } from '../../lib/format'

// The progress bar: click or drag to seek, shows what is downloaded, previews the time under the pointer,
// and works from the keyboard (arrows, PageUp/PageDown, Home/End).
export default function SeekBar({ current, duration, buffered, onSeek }) {
  const trackRef = useRef(null)
  const [drag, setDrag] = useState(null) // seconds while dragging
  const [hover, setHover] = useState(null) // { time, x }
  const known = Number.isFinite(duration) && duration > 0

  const timeAt = (clientX) => {
    const rect = trackRef.current.getBoundingClientRect()
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1)
    return { time: ratio * duration, x: ratio * 100 }
  }

  const shown = drag ?? current
  const pct = known ? clamp((shown / duration) * 100, 0, 100) : 0
  const bufPct = known ? clamp((buffered / duration) * 100, 0, 100) : 0

  const onKeyDown = (e) => {
    const step = { ArrowLeft: -SEEK_SMALL, ArrowRight: SEEK_SMALL, PageDown: -SEEK_BIG * 3, PageUp: SEEK_BIG * 3 }[e.key]
    let target
    if (step !== undefined) target = clamp(current + step, 0, duration)
    else if (e.key === 'Home') target = 0
    else if (e.key === 'End') target = duration
    else return
    e.preventDefault()
    e.stopPropagation() // the player's own shortcuts must not seek a second time
    onSeek(target)
  }

  return (
    <div className="group/seek relative flex h-6 cursor-pointer [@media(hover:none)]:h-8 touch-none items-center"
      ref={trackRef}
      role="slider" tabIndex={0} aria-label="Seek"
      aria-valuemin={0} aria-valuemax={Math.round(duration || 0)} aria-valuenow={Math.round(shown || 0)}
      aria-valuetext={known ? `${formatClock(shown)} of ${formatClock(duration)}` : 'Loading'}
      onKeyDown={known ? onKeyDown : undefined}
      onPointerDown={(e) => { if (!known) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag(timeAt(e.clientX).time) }}
      onPointerMove={(e) => { if (!known) return; const t = timeAt(e.clientX); setHover(t); if (drag !== null) setDrag(t.time) }}
      onPointerUp={(e) => { if (drag === null) return; onSeek(timeAt(e.clientX).time); setDrag(null) }}
      onPointerCancel={() => setDrag(null)}
      onPointerLeave={() => setHover(null)}>
      <div className="relative h-1 w-full rounded-full bg-white/25 transition-[height] group-hover/seek:h-1.5 group-focus-visible/seek:h-1.5">
        <div className="absolute inset-y-0 left-0 rounded-full bg-white/35" style={{ width: `${bufPct}%` }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-amber to-ember" style={{ width: `${pct}%` }} />
        <div className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-amber shadow transition-transform group-hover/seek:scale-100 group-focus-visible/seek:scale-100"
          style={{ left: `${pct}%`, transform: drag !== null ? 'translate(-50%, -50%) scale(1)' : undefined }} />
      </div>
      {known && hover && (
        <span className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-black/85 px-2 py-0.5 text-xs tabular-nums text-cream" style={{ left: `${hover.x}%` }}>
          {formatClock(hover.time)}
        </span>
      )}
    </div>
  )
}
