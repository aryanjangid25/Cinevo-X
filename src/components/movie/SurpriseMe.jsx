import { useCallback, useEffect, useRef, useState } from 'react'
import { Shuffle, Sparkles, Star } from 'lucide-react'
import Poster from './Poster'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import { useAuth } from '../../context/AuthContext'
import { api, isAbort } from '../../lib/api'

const RANDOM_PAGES = 100 // "completely random" draws from the 2,000 most popular films

const CARDS = 5
const LAPS = 2 // times the highlight goes round before it settles

// Films already offered in this browser, oldest first, so that new hands can avoid them (even after a reload).
const SHOWN_KEY = 'surprise-shown'
const SHOWN_LIMIT = 300
let shown = null

function shownBefore() {
  if (shown) return shown
  try { shown = JSON.parse(localStorage.getItem(SHOWN_KEY)) } catch { /* storage blocked or damaged */ }
  if (!Array.isArray(shown)) shown = []
  return shown
}

function remember(ids) {
  shown = [...shownBefore().filter((id) => !ids.includes(id)), ...ids].slice(-SHOWN_LIMIT)
  try { localStorage.setItem(SHOWN_KEY, JSON.stringify(shown)) } catch { /* remembered until the page closes */ }
}

// Five films, never-offered ones first (in random order). Only when those run out do the
// ones offered longest ago come back. One of the five is the winner.
function deal(list) {
  const before = shownBefore()
  const movies = list
    .map((movie) => ({ movie, age: before.indexOf(movie.id), luck: Math.random() }))
    .sort((a, b) => a.age - b.age || a.luck - b.luck)
    .slice(0, CARDS)
    .map((entry) => entry.movie)
  remember(movies.map((m) => m.id))
  return { movies, winner: Math.floor(Math.random() * movies.length) }
}

// The cards, with a highlight that slows down and stops on the winner before its details open.
function CardPick({ movies, winner, onDone }) {
  const last = LAPS * movies.length + winner
  const [step, setStep] = useState(() => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? last : 0))
  const landed = step >= last
  const active = step % movies.length

  // Once it lands, the winner stays lit for a moment.
  useEffect(() => {
    const timer = setTimeout(landed ? onDone : () => setStep(step + 1), landed ? 700 : 70 + 230 * (step / last) ** 3)
    return () => clearTimeout(timer)
  }, [step, last, landed, onDone])

  return (
    <div className="flex min-h-72 flex-col items-center justify-center gap-6">
      <ul className="grid w-full grid-cols-5 gap-2 sm:gap-3" aria-hidden="true">
        {movies.map((m, i) => (
          <li key={m.id} className="card-in min-w-0" style={{ animationDelay: `${i * 60}ms` }}>
            <div className={`aspect-[2/3] overflow-hidden rounded-lg ring-2 transition duration-200 ${i === active ? 'scale-110 ring-amber shadow-lg shadow-amber/20' : `ring-transparent ${landed ? 'opacity-30' : 'opacity-60'}`}`}>
              <Poster movie={m} sizes="120px" priority />
            </div>
          </li>
        ))}
      </ul>
      <p role="status" className="text-sm text-muted">{landed ? movies[winner].title : 'Picking a movie…'}</p>
    </div>
  )
}

// One film shown in full, with the other suggestions underneath to choose from.
function Suggestions({ movies, winner, onAgain, busy }) {
  const [selected, setSelected] = useState(winner)
  const movie = movies[selected]
  const facts = [movie.year, movie.genres?.slice(0, 2).map((g) => g.name).join(', ')].filter(Boolean)

  return (
    <div className="card-in">
      <div key={movie.id} className="card-in flex gap-4 sm:gap-6" aria-live="polite">
        <div className="aspect-[2/3] w-28 shrink-0 self-start overflow-hidden rounded-xl ring-1 ring-white/10 sm:w-44">
          <Poster movie={movie} sizes="180px" priority />
        </div>
        <div className="flex min-w-0 flex-col">
          {movie.reason && <p className="text-xs text-muted">{movie.reason}</p>}
          <h3 className="mt-1 text-xl font-extrabold leading-tight sm:text-2xl">{movie.title}</h3>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted sm:text-sm">
            {movie.rating > 0 && (
              <span className="flex items-center gap-1 font-bold text-cream">
                <Star size={14} className="fill-amber text-amber" aria-hidden="true" /> {movie.rating.toFixed(1)}
              </span>
            )}
            {facts.map((fact) => <span key={fact}>{fact}</span>)}
          </p>
          {movie.match > 0 && (
            <div className="mt-3 max-w-56">
              <p className="text-xs font-bold text-amber">{movie.match}% similar</p>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                <div className="bar-grow h-full rounded-full bg-amber" style={{ width: `${movie.match}%` }} />
              </div>
            </div>
          )}
          {movie.overview && <p className="mt-3 hidden text-sm leading-relaxed text-cream/80 sm:line-clamp-3">{movie.overview}</p>}
        </div>
      </div>
      {movie.overview && <p className="mt-4 line-clamp-3 text-sm leading-relaxed text-cream/80 sm:hidden">{movie.overview}</p>}

      <div className="mt-5 grid grid-cols-2 gap-3 sm:flex">
        <Button to={`/movie/${movie.id}`}>View details</Button>
        <Button variant="secondary" onClick={onAgain} disabled={busy}><Shuffle size={16} aria-hidden="true" /> Shuffle</Button>
      </div>

      {movies.length > 1 && (
        <div className="mt-6 border-t border-line pt-4">
          <h4 className="text-sm font-bold">More suggestions</h4>
          <ul className="mt-3 grid grid-cols-5 gap-2 sm:flex sm:gap-3">
            {movies.map((m, i) => (
              <li key={m.id} className="min-w-0 sm:w-20">
                <button type="button" onClick={() => setSelected(i)} aria-label={m.title} aria-pressed={i === selected} title={m.title}
                  className={`block aspect-[2/3] w-full overflow-hidden rounded-lg ring-2 transition ${i === selected ? 'ring-amber' : 'opacity-60 ring-transparent hover:opacity-100'}`}>
                  <Poster movie={m} sizes="110px" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Reveal(props) {
  const [picked, setPicked] = useState(false)
  const done = useCallback(() => setPicked(true), [])
  if (!picked) return <CardPick {...props} onDone={done} />
  return (
    <>
      <Suggestions {...props} />
      {props.note && <p className="mt-4 text-xs text-muted">{props.note}</p>}
    </>
  )
}

// The shape of a suggestion, shown while one is being found.
function Loading() {
  return (
    <div role="status" aria-label="Finding movies" className="animate-pulse">
      <div className="flex gap-4 sm:gap-6">
        <div className="aspect-[2/3] w-28 shrink-0 rounded-xl bg-raised sm:w-44" />
        <div className="flex-1 space-y-3 pt-2">
          <div className="h-3 w-1/3 rounded bg-raised" />
          <div className="h-6 w-3/4 rounded bg-raised" />
          <div className="h-3 w-1/2 rounded bg-raised" />
          <div className="h-16 rounded bg-raised" />
        </div>
      </div>
      <div className="mt-5 h-11 rounded-lg bg-raised sm:w-64" />
    </div>
  )
}

// New films based on up to five from the viewer's list, ratings and history. Returns null when there is nothing to go on.
async function fromMyFilms(signal) {
  const { basedOn, results } = await api('/recommendations/surprise', { signal })
  if (!results.length) return null
  const count = basedOn.length === 1 ? '1 film' : `${basedOn.length} films`
  return { list: results, note: `Based on ${count} from your list, ratings and history: ${basedOn.map((f) => f.title).join(', ')}` }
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
      className={`flex-1 rounded-md px-1 py-2 text-xs font-bold transition sm:px-3 sm:text-sm disabled:cursor-not-allowed disabled:opacity-40 ${mode === value ? 'bg-white/10 text-cream shadow-sm' : 'text-muted hover:text-cream'}`}>
      {label}
    </button>
  )

  return (
    <>
      {/* Stays in the corner while the page scrolls */}
      <button type="button" onClick={start} aria-haspopup="dialog"
        className="card-in fixed bottom-5 right-5 z-40 flex h-12 items-center gap-2 rounded-full border border-white/15 bg-surface/90 px-5 text-sm font-bold text-cream shadow-lg shadow-black/50 backdrop-blur transition hover:border-amber/60 hover:bg-raised">
        <Sparkles size={18} className="text-amber" aria-hidden="true" /> Surprise me
      </button>
      <Modal open={open} onClose={close} title="Surprise Me">
        <div className="flex gap-1 rounded-lg bg-raised p-1">
          {tab('history', 'For you', !user)}
          {tab('random', 'Random')}
        </div>
        {!user && <p className="mt-2 text-center text-xs text-muted">Log in to get picks based on what you watch and save.</p>}
        <div className="mt-5 min-h-72">
          {hand && <Reveal key={round} {...hand} onAgain={() => pick(mode)} busy={busy} />}
          {busy && !hand && <Loading />}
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
