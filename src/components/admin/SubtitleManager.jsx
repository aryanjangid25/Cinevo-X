import { useEffect, useState } from 'react'
import { Loader2, Trash2, Upload } from 'lucide-react'
import Button from '../ui/Button'
import { useToast } from '../../context/ToastContext'
import { api } from '../../lib/api'

const MAX_BYTES = 300 * 1024
const field = 'h-10 rounded-lg border border-line bg-ink px-3 text-sm'

// Subtitle tracks for one video. .srt and .vtt files are accepted (SRT is converted to WebVTT by the server).
export default function SubtitleManager({ video, onChanged }) {
  const { notify } = useToast()
  const [tracks, setTracks] = useState(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ language: 'en', label: 'English', file: null })
  const [version, setVersion] = useState(0)
  const [confirmId, setConfirmId] = useState(null)

  useEffect(() => {
    let live = true
    api(`/video-assets/${video.id}/subtitles`).then((r) => live && setTracks(r.results), () => live && setTracks([]))
    return () => { live = false }
  }, [video.id, version])

  const add = async (e) => {
    e.preventDefault()
    const { file } = form
    if (!file) return notify('Choose a subtitle file first.', { type: 'error' })
    const format = file.name.toLowerCase().endsWith('.vtt') ? 'vtt' : file.name.toLowerCase().endsWith('.srt') ? 'srt' : null
    if (!format) return notify('Subtitles must be a .srt or .vtt file.', { type: 'error' })
    if (file.size > MAX_BYTES) return notify('That file is larger than 300 KB.', { type: 'error' })
    setBusy(true)
    try {
      await api(`/video-assets/${video.id}/subtitles`, { method: 'POST', body: { language: form.language.trim(), label: form.label.trim(), format, content: await file.text() } })
      notify('Subtitles added.')
      setForm({ ...form, file: null }); setVersion((v) => v + 1); onChanged()
    } catch (err) { notify(err.fieldErrors?.language ?? err.fieldErrors?.label ?? err.fieldErrors?.content ?? err.message, { type: 'error' }) } finally { setBusy(false) }
  }

  const remove = async (t) => {
    try { await api(`/video-assets/${video.id}/subtitles/${t.id}`, { method: 'DELETE' }); setVersion((v) => v + 1); onChanged() } catch (err) { notify(err.message, { type: 'error' }) }
  }

  return (
    <div className="space-y-5">
      {tracks === null ? <div className="h-10 animate-pulse rounded-lg bg-raised" aria-busy="true" /> : tracks.length === 0 ? <p className="text-sm text-muted">No subtitles yet.</p> : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {tracks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 p-3 text-sm">
              <span className="flex-1"><strong>{t.label}</strong> <span className="text-muted">({t.language}) · {Math.ceil(t.sizeBytes / 1024)} KB</span></span>
              <Button size="sm" variant="ghost" onClick={() => (confirmId === t.id ? remove(t) : setConfirmId(t.id))} aria-label={confirmId === t.id ? `Confirm deleting ${t.label} subtitles` : `Delete ${t.label} subtitles`}><Trash2 size={15} /> {confirmId === t.id ? 'Confirm delete' : 'Delete'}</Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="grid gap-3 sm:grid-cols-[6rem_1fr]">
        <label className="text-sm text-muted">Language code
          <input className={`${field} mt-1 w-full`} value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} placeholder="en" maxLength={14} required />
        </label>
        <label className="text-sm text-muted">Name shown to viewers
          <input className={`${field} mt-1 w-full`} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="English" maxLength={40} required />
        </label>
        <label className="text-sm text-muted sm:col-span-2">Subtitle file (.srt or .vtt, up to 300 KB)
          <input type="file" accept=".srt,.vtt" className={`${field} mt-1 w-full py-1.5`} onChange={(e) => setForm({ ...form, file: e.target.files[0] ?? null })} />
        </label>
        <div className="sm:col-span-2"><Button type="submit" size="sm" disabled={busy}>{busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} Add subtitles</Button></div>
      </form>
      <p className="text-xs text-muted">Only upload subtitles you have the right to use.</p>
    </div>
  )
}
