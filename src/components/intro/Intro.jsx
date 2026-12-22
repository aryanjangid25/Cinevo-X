import { useCallback, useEffect, useRef, useState } from 'react'
import './intro.css'

const LOGO = '/cinevo-x-logo.jpg' // your file, unchanged. Also preloaded in index.html.

// Milliseconds. The exit times must match the transition durations in intro.css.
const HOLD = 1800
const EXIT = 650
const REDUCED_HOLD = 1000
const REDUCED_EXIT = 250
const LOAD_LIMIT = 2000 // never keep the site waiting for a slow or missing logo

// Read once, when the page loads. A direct load of a player page skips the intro,
// so a film never starts playing behind it.
const skipOnThisLoad = window.location.pathname.startsWith('/watch/')
let played = false // survives re-renders and remounts; resets only on a full page load

export default function Intro() {
  const [phase, setPhase] = useState(() => (played || skipOnThisLoad ? 'done' : 'loading')) // loading > play > leave > done
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const overlay = useRef(null)
  const logo = useRef(null)
  const leave = useCallback(() => setPhase((p) => (p === 'done' ? p : 'leave')), [])

  // Start the sequence only when the logo is decoded, so it never pops in half-loaded.
  useEffect(() => {
    if (phase !== 'loading') return
    let cancelled = false
    const limit = setTimeout(leave, LOAD_LIMIT)
    logo.current.decode().then(
      () => { if (!cancelled) setPhase((p) => (p === 'loading' ? 'play' : p)) },
      () => { if (!cancelled) leave() },
    )
    return () => { cancelled = true; clearTimeout(limit) }
  }, [phase, leave])

  // Timers rather than animationend events, so it also finishes when animations are switched off.
  useEffect(() => {
    if (phase === 'done') { played = true; return }
    if (phase === 'loading') return
    const timer = phase === 'play'
      ? setTimeout(leave, reduced ? REDUCED_HOLD : HOLD)
      : setTimeout(() => setPhase('done'), reduced ? REDUCED_EXIT : EXIT)
    return () => clearTimeout(timer)
  }, [phase, reduced, leave])

  // Any key skips. Also stops the wheel from scrolling the page underneath.
  const active = phase !== 'done'
  useEffect(() => {
    if (!active) return
    const node = overlay.current
    const onKey = (e) => {
      if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation() }
      leave()
    }
    const block = (e) => e.preventDefault()
    window.addEventListener('keydown', onKey, true)
    node.addEventListener('wheel', block, { passive: false })
    return () => {
      window.removeEventListener('keydown', onKey, true)
      node.removeEventListener('wheel', block)
    }
  }, [active, leave])

  if (!active) return null

  return (
    <div ref={overlay} className="intro" data-phase={phase} onClick={leave} aria-hidden="true">
      {/* Alpha follows brightness (R + G + B), so the dark background drops out. */}
      <svg width="0" height="0" focusable="false">
        <filter id="intro-glow" x="-25%" y="-25%" width="150%" height="150%" colorInterpolationFilters="sRGB">
          <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  1.2 1.2 1.2 0 -0.65" />
          <feGaussianBlur stdDeviation="16" />
        </filter>
        <filter id="intro-shine" colorInterpolationFilters="sRGB">
          <feColorMatrix values="1.3 0 0 0 0.2  0 1.3 0 0 0.2  0 0 1.3 0 0.2  1.2 1.2 1.2 0 -0.65" />
        </filter>
      </svg>
      <div className="intro-light intro-light-cyan" />
      <div className="intro-light intro-light-purple" />
      <div className="intro-light intro-light-pink" />
      <div className="intro-pool" />
      <div className="intro-stage">
        <div className="intro-logo">
          <img ref={logo} className="intro-art" src={LOGO} alt="" width="900" height="900" fetchPriority="high" draggable="false" />
          {/* Light effects are separate layers over the same file; the logo itself is never filtered. */}
          {!reduced && <img className="intro-bloom" src={LOGO} alt="" draggable="false" />}
          {!reduced && <img className="intro-sweep" src={LOGO} alt="" draggable="false" />}
        </div>
      </div>
    </div>
  )
}
