import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { LoaderCircle, Shuffle } from 'lucide-react'
import Poster from './Poster'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import { useAuth } from '../../context/AuthContext'
import { api, isAbort } from '../../lib/api'

const RANDOM_PAGES = 100 // "completely random" draws from the 2,000 most popular films
let lastPick = null // so two clicks in a row never open the same film

const CARDS = 5
const LAPS = 3 // times the highlight goes round before it settles

// A random handful of different films, one of which is the winner.
function deal(list) {
  const pool = list.filter((m) => m.id !== lastPick)
  const movies = []
  while (movies.length < CARDS && pool.length) movies.push(...pool.splice(Math.floor(Math.random() * pool.length), 1))
  return { movies, winner: Math.floor(Math.random() * movies.length) }
}

// The cards, with a highlight that slows down and stops on the winner.
function Shuffler({ movies, winner, onAgain, busy }) {
  const last = LAPS * movies.length + winner
  const [step, setStep] = useState(() => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? last : 0))
  const done = step >= last
  const active = step % movies.length
  const movie = movies[winner]

  useEffect(() => {
    if (done) return undefined
    const timer = setTimeout(() => setStep(step + 1), 70 + 260 * (step / last) ** 3)
    return () => clearTimeout(timer)
  }, [step, last, done])

  return (
    <>
      <ul className="grid grid-cols-5 gap-2 py-3 sm:gap-3">
        {movies.map((m, i) => (
          <li key={m.id} className="card-in min-w-0" style={{ animationDelay: `${i * 60}ms` }}>
            <Link to={`/movie/${m.id}`} aria-label={m.title} title={m.title} inert={!done}
              className={`block aspect-[2/3] overflow-hidden rounded-lg ring-2 transition duration-200 ${i === active ? 'scale-110 ring-amber shadow-lg shadow-amber/25' : 'ring-transparent'} ${i !== active ? (done ? 'opacity-75 hover:opacity-100' : 'opacity-60') : ''}`}>
              <Poster movie={m} sizes="120px" priority />
            </Link>
            {done && <p className="mt-3 line-clamp-2 text-center text-xs text-muted" aria-hidden="true">{m.title}</p>}
          </li>
        ))}
      </ul>
      <p className="mt-3 min-h-14 text-center" aria-live="polite">
        {done ? (
          <>
            <span className="block text-sm text-muted">Tonight&apos;s pick</span>
            <span className="block text-lg font-bold text-amber">{movie.title}</span>
            {movie.match > 0 && <span className="block text-sm font-bold text-cream">{movie.match}% similar</span>}
            {movie.reason && <span className="block text-xs text-muted">{movie.reason}</span>}
          </>
        ) : <span className="text-sm text-muted">Picking a movie…</span>}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        <Button to={`/movie/${movie.id}`} className={done ? '' : 'invisible'}>View details</Button>
        <Button variant="secondary" onClick={onAgain} disabled={!done || busy}><Shuffle size={16} aria-hidden="true" /> Pick again</Button>
      </div>
    </>
  )
}

// New films based on up to five the viewer watched or saved. Returns null when there is nothing to go on.
async function fromMyFilms(signal) {
  const { basedOn, results } = await api('/recommendations/surprise', { signal })
  if (!results.length) return null
  const count = basedOn.length === 1 ? '1 film' : `${basedOn.length} films`
  return { list: results, note: `Based on ${count} you watched or saved: ${basedOn.map((f) => f.title).join(', ')}` }
}

async function anyMovie(signal) {
  const page = 1 + Math.floor(Math.random() * RANDOM_PAGES)
  const { results } = await api(`/movies/discover?sort=popularity&page=${page}`, { signal })
  const today = new Date().toISOString().slice(0, 10)
  return results.filter((m) => m.releaseDate && m.releaseDate <= today)
}

export default function SurpriseMe() {
  const { user } = useAuth()
  const request = useRef(null)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState('history')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [hand, setHand] = useState(null)
  const [round, setRound] = useState(0)

  // Leaving the page cancels a pick in progress.
  useEffect(() => () => request.current?.abort(), [])

  const pick = async (wanted) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setMode(wanted)
    setHand(null)
    setBusy(true)
    setError('')
    try {
      const similar = wanted === 'history' ? await fromMyFilms(controller.signal) : null
      const list = similar?.list ?? await anyMovie(controller.signal)
      const next = deal(list)
      if (!next.movies.length) throw new Error('No movie found. Please try again.')
      lastPick = next.movies[next.winner].id
      const fallback = wanted === 'history' ? 'Watch or save a few films to get personal picks. Here are some random ones.' : ''
      setHand({ ...next, note: similar?.note ?? fallback })
      setRound((n) => n + 1)
    } catch (err) {
      if (isAbort(err)) return
      setError(err.message)
    }
    if (request.current === controller) setBusy(false)
  }

  const start = () => {
    setOpen(true)
    pick(user ? 'history' : 'random')
  }

  const close = () => {
    request.current?.abort()
    setOpen(false)
    setHand(null)
  }

  const tab = (value, label, disabled = false) => (
    <button type="button" onClick={() => pick(value)} disabled={disabled} aria-pressed={mode === value}
      className={`flex-1 rounded-md px-1 py-2 text-xs font-bold transition sm:px-3 sm:text-sm disabled:cursor-not-allowed disabled:opacity-40 ${mode === value ? 'bg-amber text-ink' : 'text-muted hover:text-cream'}`}>
      {label}
    </button>
  )

  return (
    <>
      {/* A "?" circle floating above the page. Hover or keyboard focus opens it into the full button. */}
      <button type="button" onClick={start} aria-haspopup="dialog" aria-label="Surprise me"
        className="group card-in fixed bottom-5 right-5 z-40 flex h-14 min-w-14 items-center justify-center rounded-full bg-gradient-to-r from-amber to-ember font-bold text-ink shadow-xl shadow-amber/30 ring-1 ring-white/30 transition hover:brightness-110 active:scale-95">
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-amber motion-safe:animate-[pulse-ring_2.4s_ease-out_infinite] group-hover:hidden group-focus-visible:hidden" />
        <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center font-display text-3xl font-extrabold transition-transform duration-300 group-hover:rotate-[360deg] group-focus-visible:rotate-[360deg]">?</span>
        <span aria-hidden="true" className="flex max-w-0 items-center gap-2 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-300 group-hover:max-w-48 group-hover:pr-6 group-hover:opacity-100 group-focus-visible:max-w-48 group-focus-visible:pr-6 group-focus-visible:opacity-100">
          <Shuffle size={20} /> Surprise me
        </span>
      </button>
      <Modal open={open} onClose={close} title="Surprise Me">
        <div className="flex gap-1 rounded-lg bg-raised p-1">
          {tab('history', 'Watched & saved', !user)}
          {tab('random', 'Completely random')}
        </div>
        {!user && <p className="mt-2 text-center text-xs text-muted">Log in to get picks based on what you watch and save.</p>}
        <div className="mt-3 min-h-72">
          {hand && (
            <>
              {hand.note && <p className="text-center text-sm text-muted">{hand.note}</p>}
              <Shuffler key={round} movies={hand.movies} winner={hand.winner} onAgain={() => pick(mode)} busy={busy} />
            </>
          )}
          {busy && !hand && (
            <p role="status" className="flex min-h-72 items-center justify-center gap-2 text-sm text-muted">
              <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> Finding movies…
            </p>
          )}
          {error && (
            <div role="alert" className="flex min-h-72 flex-col items-center justify-center gap-3 text-center text-sm text-ember">
              {error}
              <Button variant="secondary" size="sm" onClick={() => pick(mode)}>Try again</Button>
            </div>
          )}
        </div>
      </Modal>
    </>
  )
}
