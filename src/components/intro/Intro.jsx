import { useCallback, useEffect, useRef, useState } from 'react'
import './intro.css'

// Milliseconds. The exit times must match the transition durations in intro.css.
const HOLD = 1800 // the 1.5s animation, then a short look at the finished logo
const EXIT = 400
const REDUCED_HOLD = 500
const REDUCED_EXIT = 250
const LOAD_LIMIT = 1000 // never keep the site waiting for the font

// Read once, when the page loads. A direct load of a player page skips the intro,
// so a film never starts playing behind it.
const skipOnThisLoad = window.location.pathname.startsWith('/watch/')
let played = false // survives re-renders and remounts; resets only on a full page load

export default function Intro() {
  const [phase, setPhase] = useState(() => (played || skipOnThisLoad ? 'done' : 'loading')) // loading > play > leave > done
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const overlay = useRef(null)
  const leave = useCallback(() => setPhase((p) => (p === 'done' ? p : 'leave')), [])

  // Start once the lettering font is ready, so it doesn't swap mid-animation.
  useEffect(() => {
    if (phase !== 'loading') return
    let cancelled = false
    const start = () => { if (!cancelled) setPhase((p) => (p === 'loading' ? 'play' : p)) }
    const limit = setTimeout(start, LOAD_LIMIT)
    document.fonts.load("67px 'Cinevo Intro'").then(start, start)
    return () => { cancelled = true; clearTimeout(limit) }
  }, [phase])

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
      <div className="intro-glow" />
      <svg viewBox="-3 0 636 636" focusable="false">
       <defs>
        <linearGradient id="cx-silver" x1="0" y1="0" x2="1" y2="1">
         <stop offset="0" stopColor="#fff"/><stop offset=".45" stopColor="#d8d9dc"/><stop offset="1" stopColor="#85878c"/>
        </linearGradient>
        <linearGradient id="cx-shine">
         <stop offset="0" stopColor="#fff" stopOpacity="0"/><stop offset=".5" stopColor="#fff" stopOpacity=".9"/><stop offset="1" stopColor="#fff" stopOpacity="0"/>
        </linearGradient>
        <clipPath id="cx-topclip"><rect x="150" y="120" width="330" height="32" rx="4"/></clipPath>
        <clipPath id="cx-lowclip"><rect x="150" y="164" width="330" height="31" rx="4"/></clipPath>
        <clipPath id="cx-logo">
         <rect x="150" y="120" width="330" height="32"/><rect x="150" y="164" width="330" height="31"/>
         <path d="M158 202H472V346Q472 364 454 364H176Q158 364 158 346Z"/>
         <text x="106" y="465" fontSize="67" textLength="420" lengthAdjust="spacingAndGlyphs" fontFamily="'Cinevo Intro', 'Arial Black', sans-serif">CINEVO-X</text>
         <text x="121" y="516" fontSize="34" textLength="393" fontFamily="'Cinevo Intro', 'Arial Black', sans-serif">SINCE 2026</text>
         <text x="315" y="556" fontSize="21" textAnchor="middle" letterSpacing="4" fontFamily="'Cinevo Intro', 'Arial Black', sans-serif">Founder: Arsney</text>
        </clipPath>
       </defs>
     
       <g className="cx-clap">
        <rect x="150" y="164" width="330" height="31" rx="4" fill="url(#cx-silver)"/>
        <path clipPath="url(#cx-lowclip)" fill="#050505" d="M229 164h24l-26 31h-24ZM277 164h24l-26 31h-24ZM325 164h24l-26 31h-24ZM373 164h24l-26 31h-24ZM421 164h24l-26 31h-24Z"/>
        <g className="cx-arm">
         <rect x="150" y="120" width="330" height="32" rx="4" fill="url(#cx-silver)"/>
         <path clipPath="url(#cx-topclip)" fill="#050505" d="M185 120h24l28 32h-24ZM234 120h24l28 32h-24ZM283 120h24l28 32h-24ZM332 120h24l28 32h-24ZM381 120h24l28 32h-24ZM430 120h24l28 32h-24Z"/>
        </g>
        <path d="M150 135H184L216 154V181H150Z" fill="url(#cx-silver)" stroke="#000" strokeWidth="3"/>
        <g fill="#111"><circle cx="160" cy="144" r="4"/><circle cx="160" cy="171" r="4"/><circle cx="201" cy="171" r="4"/></g>
       </g>
     
       <path className="cx-face" fill="url(#cx-silver)" d="M158 202H472V346Q472 364 454 364H176Q158 364 158 346Z"/>
       <path className="cx-outline cx-draw" pathLength="1" fill="none" stroke="#fff" strokeWidth="2.5" d="M158 202H472V346Q472 364 454 364H176Q158 364 158 346Z"/>
       <g stroke="#0a0a0a" strokeWidth="6" fill="none">
        <path className="cx-line cx-draw" pathLength="1" d="M166 238H464"/>
        <path className="cx-line cx-draw" pathLength="1" d="M166 289H464"/>
        <path className="cx-line cx-draw" pathLength="1" d="M166 338H464"/>
        <path className="cx-line cx-draw" pathLength="1" d="M260 238V289"/>
        <path className="cx-line cx-draw" pathLength="1" d="M383 238V289"/>
       </g>
     
       <text className="cx-name" x="106" y="465" fontSize="67" textLength="420" lengthAdjust="spacingAndGlyphs" fill="#fff">CINEVO-X</text>
       <text className="cx-since" x="121" y="516" fontSize="34" textLength="393" lengthAdjust="spacing" fill="#b9bbc0">SINCE 2020</text>
       <text className="cx-founder" x="315" y="556" fontSize="21" textAnchor="middle" letterSpacing="4" fill="#a4a6ab">Founder: Arsney</text>
     
       <g clipPath="url(#cx-logo)"><rect className="cx-sweep" x="-40" y="90" width="110" height="450" fill="url(#cx-shine)"/></g>
      </svg>
    </div>
  )
}
