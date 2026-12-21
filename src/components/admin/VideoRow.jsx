import { useState } from 'react'
import { Captions, ChevronDown, CircleCheck, Eye, EyeOff, Loader2, Power, ShieldCheck, Trash2 } from 'lucide-react'
import Button from '../ui/Button'
import { useToast } from '../../context/ToastContext'
import { api } from '../../lib/api'
import { formatBytes, formatClock, timeAgo } from '../../lib/format'
import VerificationReport from './VerificationReport'

const STATUS = { verified: ['Verified', 'text-emerald-300'], failed: ['Failed verification', 'text-ember'], pending: ['Not verified yet', 'text-muted'] }
const chip = 'rounded-full px-2.5 py-0.5 text-xs font-bold'

// One stored video and everything an admin does with it, in the order it happens:
// 1. Verify (checks the real file)  2. Playback on (activate)  3. Publish the movie (admin approval).
export default function VideoRow({ video, onChanged, onDelete, onSubtitles }) {
  const { notify } = useToast()
  const [busy, setBusy] = useState(null)
  const [open, setOpen] = useState(false)
  const verified = video.verification.status === 'verified'
  const movie = video.movieInfo
  const published = movie?.availability === 'available'
  const [label, tone] = STATUS[video.verification.status]
  const noAudioFailure = video.verification.status === 'failed' && /allow no audio/i.test(video.verification.notes ?? '')

  const run = async (name, fn, done) => {
    setBusy(name)
    try { const r = await fn(); if (done) notify(typeof done === 'function' ? done(r) : done); onChanged() } catch (err) { notify(err.message, { type: 'error' }) } finally { setBusy(null) }
  }
  const verify = (allowNoAudio = false) => run('verify',
    () => api(`/video-assets/${video.id}/verify`, { method: 'POST', body: { allowNoAudio } }),
    (r) => (r.report.passed ? `Verified: ${r.asset.quality}.` : 'Verification failed. Open the report for the reason.'))
  const setActive = (isActive) => run('active', () => api(`/video-assets/${video.id}`, { method: 'PATCH', body: { isActive } }), isActive ? 'Playback is on for this video.' : 'Playback is off for this video.')
  const setPublished = (status) => run('publish', () => api(`/catalog/movies/${movie.id}/availability`, { method: 'PATCH', body: { status } }), status === 'available' ? 'Published: the movie is now available to watch.' : 'Unpublished: the movie is no longer shown.')

  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{movie?.title ?? 'Unknown movie'} <span className="font-normal text-muted">· {video.fileName}</span></p>
          <p className="text-sm text-muted">
            {formatBytes(video.fileSize)} · {video.storage.accountId} · uploaded {timeAgo(video.createdAt)}
            {verified && <> · <strong className="text-amber">{video.quality}</strong> · {formatClock(video.durationSeconds)}</>}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <span className={`${chip} bg-white/5 ${tone}`}>{label}</span>
            <span className={`${chip} ${video.isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-muted'}`}>Playback {video.isActive ? 'on' : 'off'}</span>
            <span className={`${chip} ${published ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-muted'}`}>{published ? 'Published' : 'Not published'}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={verified ? 'secondary' : 'primary'} onClick={() => verify(false)} disabled={busy !== null}>
            {busy === 'verify' ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />} {verified ? 'Re-verify' : 'Verify'}
          </Button>
          {noAudioFailure && <Button size="sm" variant="secondary" onClick={() => verify(true)} disabled={busy !== null} title="Accept a film that has no sound">Verify as silent</Button>}
          <Button size="sm" variant="secondary" onClick={() => setActive(!video.isActive)} disabled={busy !== null || (!verified && !video.isActive)} title={verified ? undefined : 'Only a verified video can be switched on'}>
            {busy === 'active' ? <Loader2 size={16} className="animate-spin" /> : <Power size={16} />} {video.isActive ? 'Turn off' : 'Turn on'}
          </Button>
          {movie && (published
            ? <Button size="sm" variant="secondary" onClick={() => setPublished('unavailable')} disabled={busy !== null}>{busy === 'publish' ? <Loader2 size={16} className="animate-spin" /> : <EyeOff size={16} />} Unpublish</Button>
            : <Button size="sm" onClick={() => setPublished('available')} disabled={busy !== null || !verified || !video.isActive} title={verified && video.isActive ? undefined : 'Verify the video and turn playback on first'}>
              {busy === 'publish' ? <Loader2 size={16} className="animate-spin" /> : <Eye size={16} />} Publish
            </Button>)}
          <Button size="sm" variant="ghost" onClick={() => onSubtitles(video)} aria-label={`Subtitles for ${video.fileName}`}><Captions size={16} /> Subtitles</Button>
          <Button size="sm" variant="ghost" onClick={() => onDelete(video)} aria-label={`Delete ${video.fileName}`}><Trash2 size={16} /> Delete</Button>
        </div>
      </div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex items-center gap-1 text-sm font-bold text-amber hover:underline">
        <ChevronDown size={16} className={`transition ${open ? 'rotate-180' : ''}`} aria-hidden="true" /> {open ? 'Hide' : 'Show'} verification report
      </button>
      {open && <div className="rounded-xl bg-ink/60 p-4"><VerificationReport video={video} /></div>}
      {published && video.verification.status === 'verified' && <p className="flex items-center gap-1.5 text-xs text-emerald-300"><CircleCheck size={14} aria-hidden="true" /> Viewers can watch this movie now.</p>}
    </li>
  )
}
