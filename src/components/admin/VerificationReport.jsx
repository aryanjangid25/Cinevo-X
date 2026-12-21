import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react'
import { formatClock } from '../../lib/format'

const codec = (c) => (c ? String(c).toUpperCase() : null)

// What verification found in the real file, check by check. Only shown for videos that have been checked.
export default function VerificationReport({ video }) {
  const c = video.verification.checks
  if (!c) return <p className="text-sm text-muted">This video has not been verified yet. Press Verify to check the file in storage.</p>

  const rows = [
    ['Format', c.format, c.format && [c.format.container, [codec(c.format.videoCodec), codec(c.format.audioCodec)].filter(Boolean).join(' + ')].filter(Boolean).join(' · ')],
    ['Duration', c.duration, c.duration?.seconds ? formatClock(c.duration.seconds) : 'not readable'],
    ['Resolution', c.resolution, c.resolution?.width ? `${c.resolution.width}×${c.resolution.height}${c.resolution.quality ? ` → ${c.resolution.quality}` : ''}` : 'not readable'],
    ['Audio', c.audio, c.audio?.present ? `${codec(c.audio.codec)} track found` : 'no audio track'],
    ['Playback', c.playback, c.playback?.ok ? 'readable through a temporary link; seeking works' : 'could not be read from storage'],
    c.delivery && ['CloudFront', c.delivery, c.delivery.message],
    c.fastStart && ['Start-up', { ok: true }, c.fastStart.fastStart ? 'index at the start (fast)' : 'index at the end (slow start)'],
  ].filter(Boolean)

  return (
    <div className="space-y-3">
      <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {rows.map(([name, check, detail]) => (
          <li key={name} className="flex items-start gap-2">
            {check?.ok ? <CircleCheck size={16} className="mt-0.5 shrink-0 text-emerald-300" aria-label="Passed" /> : <CircleAlert size={16} className="mt-0.5 shrink-0 text-ember" aria-label="Failed" />}
            <span><strong>{name}</strong> <span className="text-muted">{detail}</span></span>
          </li>
        ))}
      </ul>
      {video.verification.status === 'failed' && video.verification.notes && (
        <p role="alert" className="rounded-lg bg-ember/10 p-3 text-sm text-ember">{video.verification.notes}</p>
      )}
      {video.verification.warnings?.map((w) => (
        <p key={w} className="flex items-start gap-2 rounded-lg bg-amber/10 p-3 text-sm text-amber"><TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{w}</p>
      ))}
      {video.verification.checkedAt && <p className="text-xs text-muted">Checked {new Date(video.verification.checkedAt).toLocaleString()}</p>}
    </div>
  )
}
