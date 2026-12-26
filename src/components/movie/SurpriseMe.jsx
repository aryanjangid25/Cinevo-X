import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, Shuffle } from 'lucide-react'
import Poster from './Poster'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import { api, isAbort } from '../../lib/api'

const PAGES = 10 // the 200 best rated films: random, but still worth watching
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
      <ul className="grid grid-cols-5 gap-2 py-3 sm:gap-3" aria-hidden="true">
        {movies.map((m, i) => (
          <li key={m.id} className="card-in" style={{ animationDelay: `${i * 60}ms` }}>
            <div className={`aspect-[2/3] overflow-hidden rounded-lg ring-2 transition duration-200 ${i === active ? 'scale-110 ring-amber shadow-lg shadow-amber/25' : 'ring-transparent'} ${i !== active ? (done ? 'opacity-30' : 'opacity-60') : ''}`}>
              <Poster movie={m} sizes="120px" priority />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 min-h-14 text-center" aria-live="polite">
        {done ? (
          <>
            <span className="block text-sm text-muted">Tonight&apos;s pick</span>
            <span className="block text-lg font-bold text-amber">{movie.title}</span>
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

export default function SurpriseMe() {
  const request = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [hand, setHand] = useState(null)
  const [round, setRound] = useState(0)

  // Leaving the page cancels a pick in progress, so it cannot pull the visitor back.
  useEffect(() => () => request.current?.abort(), [])

  const pick = async () => {
    request.current = new AbortController()
    setBusy(true)
    setError('')
    try {
      const page = 1 + Math.floor(Math.random() * PAGES)
      const { results } = await api(`/movies/top-rated?page=${page}`, { signal: request.current.signal })
      const next = deal(results)
      if (!next.movies.length) throw new Error('No movie found. Please try again.')
      lastPick = next.movies[next.winner].id
      setHand(next)
      setRound((n) => n + 1)
      setBusy(false)
    } catch (err) {
      if (isAbort(err)) return
      setError(err.message)
      setBusy(false)
    }
  }

  const close = () => {
    request.current?.abort()
    setBusy(false)
    setHand(null)
  }

  return (
    <section aria-labelledby="surprise-heading" className="container-page">
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h2 id="surprise-heading" className="text-lg font-bold sm:text-xl">Not sure what to watch?</h2>
          <p className="mt-1 text-sm text-muted">We will pick a highly rated movie for you.</p>
          {error && <p role="alert" className="mt-2 text-sm text-ember">{error}</p>}
        </div>
        <Button size="lg" onClick={pick} disabled={busy} className="shrink-0">
          {busy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Shuffle size={18} aria-hidden="true" />}
          Surprise me
        </Button>
      </div>
      <Modal open={hand !== null} onClose={close} title="Surprise Me">
        {hand && <Shuffler key={round} movies={hand.movies} winner={hand.winner} onAgain={pick} busy={busy} />}
        {error && <p role="alert" className="mt-3 text-center text-sm text-ember">{error}</p>}
      </Modal>
    </section>
  )
}
