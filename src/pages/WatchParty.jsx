import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Clapperboard, LogIn, Plus, Send, Users } from 'lucide-react'
import Button from '../components/ui/Button'
import MoviePicker from '../components/party/MoviePicker'
import { inputClass, panelClass } from '../components/party/styles'
import { useAuth } from '../context/AuthContext'
import useApi from '../hooks/useApi'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { api } from '../lib/api'

const STEPS = [
  [Clapperboard, 'Pick a movie', 'Choose any title that is ready to stream on Cinevo-X.'],
  [Send, 'Invite friends', 'Share your private room code or invitation link.'],
  [Users, 'Gather and start', 'Everyone marks ready, then the host starts the party.'],
]

function JoinPanel({ initialCode }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [input, setInput] = useState(initialCode)
  const [code, setCode] = useState(initialCode)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const preview = useApi(`/watch-party/code/${encodeURIComponent(code)}`, undefined, { enabled: Boolean(code && user) })
  const room = code ? preview.data : null

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!user) return navigate('/login', { state: { from: `/watch-party/join/${encodeURIComponent(input.trim())}` } })
    // First press looks the room up; the second joins it.
    if (!room) {
      if (code === input.trim()) preview.retry()
      return setCode(input.trim())
    }
    setBusy(true)
    try {
      const joined = await api('/watch-party/join', { method: 'POST', body: { code: room.code, ...(password && { password }) } })
      navigate(`/watch-party/room/${joined.id}`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className={`${panelClass} flex flex-col gap-3`}>
      <h2 className="flex items-center gap-2 text-xl font-bold"><LogIn size={20} className="text-amber" /> Join a Watch Party</h2>
      <input value={input} required maxLength={20} aria-label="Room code" placeholder="Enter room code" autoComplete="off"
        onChange={(e) => { setInput(e.target.value.toUpperCase()); setCode(''); setError('') }} className={`${inputClass} font-mono tracking-widest`} />
      {room && <p className="text-sm text-muted"><b className="text-cream">{room.movie?.title}</b> · hosted by {room.hostName}</p>}
      {room?.hasPassword && !room.isMember && (
        <input type="password" required maxLength={64} aria-label="Room password" placeholder="Room password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
      )}
      {(error || (code && preview.error)) && <p role="alert" className="text-sm text-ember">{error || preview.error.message}</p>}
      <Button type="submit" variant="secondary" disabled={busy || Boolean(code && user && preview.loading)} className="mt-auto">
        {room ? (room.isMember ? 'Return to room' : 'Join room') : user ? 'Find room' : 'Log in to join'}
      </Button>
    </form>
  )
}

export default function WatchParty() {
  useDocumentTitle('Watch Party')
  const { code = '' } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [picking, setPicking] = useState(false)
  const [password, setPassword] = useState('')
  const [limit, setLimit] = useState(8)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const create = async (movie) => {
    setBusy(true)
    setError('')
    try {
      const room = await api('/watch-party/rooms', { method: 'POST', body: { tmdbId: movie.id, participantLimit: Number(limit), ...(password && { password }) } })
      navigate(`/watch-party/room/${room.id}`)
    } catch (err) {
      setError(Object.values(err.fieldErrors)[0] ?? err.message)
      setBusy(false)
    }
  }

  return (
    <div className="container-page pb-16 pt-24">
      <header className="rounded-2xl bg-gradient-to-br from-raised to-ink px-6 py-12 text-center">
        <h1 className="text-4xl font-extrabold sm:text-5xl">Watch Party</h1>
        <p className="mt-3 text-muted">Watch movies together with your friends, wherever they are.</p>
      </header>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <section className={`${panelClass} flex flex-col gap-3`}>
          <h2 className="flex items-center gap-2 text-xl font-bold"><Plus size={20} className="text-amber" /> Create a Watch Party</h2>
          <p className="text-sm text-muted">Choose a movie, get a private room code and become the host.</p>
          <Button className="mt-auto" onClick={() => (user ? setPicking(true) : navigate('/login', { state: { from: '/watch-party' } }))}>
            {user ? 'Create room' : 'Log in to create'}
          </Button>
        </section>
        <JoinPanel key={code} initialCode={code} />
      </div>
      <h2 className="mb-4 mt-12 text-2xl font-bold">How it works</h2>
      <ol className="grid gap-4 sm:grid-cols-3">
        {STEPS.map(([Icon, title, text]) => (
          <li key={title} className={panelClass}>
            <Icon className="text-amber" />
            <h3 className="mt-3 font-bold">{title}</h3>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </li>
        ))}
      </ol>
      <MoviePicker open={picking} onClose={() => setPicking(false)} onConfirm={create} busy={busy} confirmLabel={busy ? 'Creating…' : 'Create Watch Party'}>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <input type="password" autoComplete="new-password" maxLength={64} aria-label="Room password (optional)" placeholder="Password (optional)" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          <label className="flex items-center gap-2 text-sm text-muted">Limit <input type="number" min={2} max={20} value={limit} onChange={(e) => setLimit(e.target.value)} className={inputClass} /></label>
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-ember">{error}</p>}
      </MoviePicker>
    </div>
  )
}
