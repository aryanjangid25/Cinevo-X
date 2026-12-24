import { useState } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import Button from '../ui/Button'
import ErrorState from '../ui/ErrorState'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import useApi from '../../hooks/useApi'

export const MAX_FAVOURITES = 8 // the server enforces the same limit

// Choose favourite genres. Used for onboarding (homepage) and editing (account page).
export default function GenrePicker({ onDone }) {
  const { user, updateProfile } = useAuth()
  const { notify } = useToast()
  const { data, error, loading, retry } = useApi('/movies/genres')
  const [picked, setPicked] = useState(user.favouriteGenres ?? [])
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState('')

  const toggle = (id) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  const save = async () => {
    setBusy(true)
    setSaveError('')
    try {
      await updateProfile({ favouriteGenres: picked })
      notify('Favourite genres saved.')
      onDone?.()
    } catch (err) {
      setSaveError(err.message) // shown here: a toast would be hidden behind the dialog
    } finally {
      setBusy(false)
    }
  }

  if (error) return <ErrorState compact error={error} title="Could not load genres" onRetry={retry} />
  if (loading) return <div role="status" aria-label="Loading genres" className="h-32 animate-pulse rounded-xl bg-raised" />

  return (
    <div>
      <fieldset>
        <legend className="mb-3 text-sm text-muted">Pick up to {MAX_FAVOURITES}. We use these to choose films for you.</legend>
        <div className="flex flex-wrap gap-2">
          {data.genres.map((g) => {
            const on = picked.includes(g.id)
            return (
              <button key={g.id} type="button" aria-pressed={on} onClick={() => toggle(g.id)} disabled={busy || (!on && picked.length >= MAX_FAVOURITES)}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${on ? 'border-amber bg-amber/15 text-amber' : 'border-line bg-ink/60 hover:border-white/35'}`}>
                {on && <Check size={15} aria-hidden="true" />} {g.name}
              </button>
            )
          })}
        </div>
      </fieldset>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={busy}>{busy && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />} {busy ? 'Saving…' : 'Save genres'}</Button>
        {onDone && <Button variant="ghost" onClick={onDone} disabled={busy}>Cancel</Button>}
        <span className="text-sm text-muted" aria-live="polite">{picked.length} selected</span>
      </div>
      {saveError && <p role="alert" className="mt-3 text-sm text-ember">{saveError}</p>}
    </div>
  )
}
