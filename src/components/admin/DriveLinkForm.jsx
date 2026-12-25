import { useState } from 'react'
import { Link2, Loader2 } from 'lucide-react'
import Button from '../ui/Button'
import { useToast } from '../../context/ToastContext'
import { api } from '../../lib/api'
import { MoviePicker, field } from './UploadForm'

// Adds a video that already sits in the shared Google Drive folder. Nothing is uploaded: the server reads the
// file's name, size and type from Drive. It then goes through the same Verify -> Turn on -> Publish steps.
export default function DriveLinkForm({ storage, onChanged }) {
  const { notify } = useToast()
  const [movie, setMovie] = useState(null)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const account = storage.data?.accounts.find((a) => a.id === 'drive')
  if (storage.loading) return <div className="h-32 animate-pulse rounded-2xl bg-raised" aria-busy="true" />
  if (account?.status !== 'ready') {
    return (
      <p className="rounded-xl border border-line bg-raised p-4 text-sm">
        Google Drive is not ready on the server. {account?.problems?.join('. ') || 'Add the GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY and GOOGLE_DRIVE_FOLDER_ID settings.'}
      </p>
    )
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!movie || !link.trim() || busy) return
    setBusy(true); setError(null)
    try {
      await api('/video-assets', { method: 'POST', body: { movie: movie.id, storage: { accountId: 'drive', bucket: 'drive', objectKey: link.trim() } } })
      notify('Drive video added. Verify it below before it can be played.')
      setMovie(null); setLink('')
      onChanged()
    } catch (err) { setError(err) } finally { setBusy(false) }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="mb-1.5 block text-sm font-bold">Movie</label>
        <MoviePicker value={movie} onChange={setMovie} disabled={busy} />
      </div>
      <div>
        <label htmlFor="drive-link" className="mb-1.5 block text-sm font-bold">Google Drive link</label>
        {/* text, not url: a bare file id is accepted too */}
        <input id="drive-link" type="text" value={link} onChange={(e) => setLink(e.target.value)} disabled={busy} maxLength={1024}
          placeholder="https://drive.google.com/file/d/…/view" aria-describedby="drive-link-help" className={field} />
        <p id="drive-link-help" className="mt-1.5 text-sm text-muted">The file must sit directly inside the folder shared with the service account.</p>
      </div>
      <p className="text-sm text-muted">Only add videos you have the rights to host and stream.</p>
      {error && <p role="alert" className="rounded-xl border border-ember/40 bg-ember/10 p-3 text-sm">{error.message}</p>}
      <Button type="submit" disabled={!movie || !link.trim() || busy}>
        {busy ? <Loader2 size={18} className="animate-spin" /> : <Link2 size={18} />} Add Drive video
      </Button>
    </form>
  )
}
