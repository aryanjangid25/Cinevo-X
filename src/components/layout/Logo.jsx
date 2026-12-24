import { useId } from 'react'
import { Link } from 'react-router-dom'

const FONT = { fontFamily: "'Cinevo Intro', 'Arial Black', sans-serif" } // loaded by components/intro/intro.css
const TOP = 'M185 120h24l28 32h-24ZM234 120h24l28 32h-24ZM283 120h24l28 32h-24ZM332 120h24l28 32h-24ZM381 120h24l28 32h-24ZM430 120h24l28 32h-24Z'
const LOW = 'M229 164h24l-26 31h-24ZM277 164h24l-26 31h-24ZM325 164h24l-26 31h-24ZM373 164h24l-26 31h-24ZM421 164h24l-26 31h-24Z'

// The static clapperboard from the intro. `full` adds the lettering underneath, as on the opening screen.
function Mark({ full, className }) {
  const id = useId()
  return (
    <svg viewBox={full ? '100 114 434 450' : '146 116 338 252'} className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" /><stop offset=".45" stopColor="#d8d9dc" /><stop offset="1" stopColor="#85878c" />
        </linearGradient>
        <clipPath id={`${id}t`}><rect x="150" y="120" width="330" height="32" rx="4" /></clipPath>
        <clipPath id={`${id}l`}><rect x="150" y="164" width="330" height="31" rx="4" /></clipPath>
      </defs>
      <g fill={`url(#${id}s)`}>
        <rect x="150" y="120" width="330" height="32" rx="4" />
        <rect x="150" y="164" width="330" height="31" rx="4" />
        <path d="M158 202H472V346Q472 364 454 364H176Q158 364 158 346Z" />
      </g>
      <path d={TOP} fill="#050505" clipPath={`url(#${id}t)`} />
      <path d={LOW} fill="#050505" clipPath={`url(#${id}l)`} />
      <path d="M150 135H184L216 154V181H150Z" fill={`url(#${id}s)`} stroke="#000" strokeWidth="3" />
      <g fill="#111"><circle cx="160" cy="144" r="4" /><circle cx="160" cy="171" r="4" /><circle cx="201" cy="171" r="4" /></g>
      <path d="M166 238H464M166 289H464M166 338H464M260 238V289M383 238V289" stroke="#0a0a0a" strokeWidth="6" fill="none" />
      {full && (
        <g style={FONT}>
          <text x="106" y="465" fontSize="67" textLength="420" lengthAdjust="spacingAndGlyphs" fill="#fff">CINEVO-X</text>
          <text x="121" y="516" fontSize="34" textLength="393" lengthAdjust="spacing" fill="#b9bbc0">SINCE 2020</text>
          <text x="315" y="556" fontSize="21" textAnchor="middle" letterSpacing="4" fill="#a4a6ab">Founder: Arsney</text>
        </g>
      )}
    </svg>
  )
}

export default function Logo({ full = false }) {
  return (
    <Link to="/" className={`flex shrink-0 items-center gap-2 rounded-lg ${full ? 'w-fit' : ''}`} aria-label="Cinevo-X home">
      {full ? <Mark full className="h-36 w-auto" /> : (
        <>
          <Mark className="h-6 w-auto sm:h-7" />
          <span className="text-base tracking-wide text-cream sm:text-lg" style={FONT}>CINEVO-X</span>
        </>
      )}
    </Link>
  )
}
