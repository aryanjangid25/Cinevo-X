import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LoaderCircle, Shuffle } from 'lucide-react'
import Button from '../ui/Button'
import { api, isAbort } from '../../lib/api'

const PAGES = 10 // the 200 best rated films: random, but still worth watching
let lastPick = null // so two clicks in a row never open the same film

const randomFrom = (list) => list[Math.floor(Math.random() * list.length)]

export default function SurpriseMe() {
  const navigate = useNavigate()
  const request = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Leaving the page cancels a pick in progress, so it cannot pull the visitor back.
  useEffect(() => () => request.current?.abort(), [])

  const pick = async () => {
    request.current = new AbortController()
    setBusy(true)
    setError('')
    try {
      const page = 1 + Math.floor(Math.random() * PAGES)
      const { results } = await api(`/movies/top-rated?page=${page}`, { signal: request.current.signal })
      const movie = randomFrom(results.filter((m) => m.id !== lastPick))
      if (!movie) throw new Error('No movie found. Please try again.')
      lastPick = movie.id
      navigate(`/movie/${movie.id}`)
    } catch (err) {
      if (isAbort(err)) return
      setError(err.message)
      setBusy(false)
    }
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
    </section>
  )
}
