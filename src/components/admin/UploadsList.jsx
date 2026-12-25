import { useState } from 'react'
import { CircleAlert, CircleCheck, CircleSlash, Clock, Loader2, RotateCw, Trash2 } from 'lucide-react'
import Button from '../ui/Button'
import ErrorState from '../ui/ErrorState'
import Modal from '../ui/Modal'
import { useToast } from '../../context/ToastContext'
import { api } from '../../lib/api'
import { formatBytes, timeAgo } from '../../lib/format'
import SubtitleManager from './SubtitleManager'
import VideoRow from './VideoRow'

const Section = ({ title, hint, children }) => (
  <section>
    <h2 className="text-xl font-extrabold">{title}</h2>
    {hint && <p className="mb-3 mt-1 text-sm text-muted">{hint}</p>}
    <div className={hint ? '' : 'mt-3'}>{children}</div>
  </section>
)

const Row = ({ children }) => <li className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">{children}</li>
const List = ({ children }) => <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">{children}</ul>

// Uploads that were started but not finished (tab closed, connection lost): resume or discard them.
export function UnfinishedUploads({ uploads, onResume, onChanged, busyId, activeId }) {
  const { notify } = useToast()
  const [discarding, setDiscarding] = useState(null)
  if (uploads.error) return <ErrorState compact error={uploads.error} title="Could not load unfinished uploads" onRetry={uploads.retry} />
  const rows = (uploads.data?.results ?? []).filter((a) => a.id !== activeId) // the one running right now is shown in the upload panel
  if (!uploads.loading && rows.length === 0) return null

  const discard = async (asset) => {
    setDiscarding(asset.id)
    try {
      await api(`/uploads/${asset.id}/abort`, { method: 'POST', body: { reason: 'cancelled' } })
      notify('Unfinished upload removed.')
    } catch (err) { notify(err.message, { type: 'error' }) }
    setDiscarding(null); onChanged()
  }

  return (
    <Section title="Unfinished uploads" hint="Resume to continue where it stopped (choose the same file again), or discard to free the storage it reserves.">
      <List>
        {rows.map((a) => (
          <Row key={a.id}>
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold">{a.fileName}</p>
              <p className="text-sm text-muted">{formatBytes(a.fileSize)} · {a.storage.accountId} · started {timeAgo(a.upload?.startedAt ?? a.createdAt)}</p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => onResume(a)} disabled={busyId === a.id}><RotateCw size={16} /> Resume</Button>
            <Button size="sm" variant="ghost" onClick={() => discard(a)} disabled={discarding === a.id}>
              {discarding === a.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} Discard
            </Button>
          </Row>
        ))}
      </List>
    </Section>
  )
}

// Stored videos: verify, switch playback on/off, publish the movie, manage subtitles, and delete (removes the file from S3,
// then the record) after a confirmation.
export function StoredVideos({ videos, onChanged }) {
  const { notify } = useToast()
  const [target, setTarget] = useState(null)
  const [subtitles, setSubtitles] = useState(null)
  const [deleting, setDeleting] = useState(false)
  if (videos.error) return <ErrorState compact error={videos.error} title="Could not load videos" onRetry={videos.retry} />
  const rows = (videos.data?.results ?? []).filter((v) => v.upload?.status !== 'uploading')

  const remove = async () => {
    setDeleting(true)
    try {
      await api(`/video-assets/${target.id}`, { method: 'DELETE' })
      notify(target.storage.accountId === 'drive' ? 'Video removed. The file is still in your Drive.' : 'Video deleted from storage.')
      setTarget(null); onChanged()
    } catch (err) { notify(err.message, { type: 'error' }) } finally { setDeleting(false) }
  }

  return (
    <Section title="Stored videos" hint="A movie is shown to viewers only after its video is verified, playback is on, and you publish it.">
      {videos.loading ? <div className="h-24 animate-pulse rounded-2xl bg-surface" aria-busy="true" /> : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-6 text-center text-muted">No videos uploaded yet.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {rows.map((v) => <VideoRow key={v.id} video={v} onChanged={onChanged} onDelete={setTarget} onSubtitles={setSubtitles} />)}
        </ul>
      )}
      <Modal open={Boolean(subtitles)} onClose={() => setSubtitles(null)} title="Subtitles">
        {subtitles && <SubtitleManager video={subtitles} onChanged={onChanged} />}
      </Modal>
      <Modal open={Boolean(target)} onClose={() => !deleting && setTarget(null)} title="Delete this video?">
        <p className="text-muted">
          <strong className="text-cream">{target?.fileName}</strong> {target?.storage.accountId === 'drive' ? 'will be removed from Cinevo-X (the file stays in your Drive)' : `will be permanently removed from the ${target?.storage.accountId} bucket`}
          {target?.isActive && ', and the movie will stop being available'}. This cannot be undone.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setTarget(null)} disabled={deleting}>Keep it</Button>
          <Button variant="danger" onClick={remove} disabled={deleting}>{deleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} Delete permanently</Button>
        </div>
      </Modal>
    </Section>
  )
}

const LOG_ICON = { success: [CircleCheck, 'text-emerald-300'], failed: [CircleAlert, 'text-ember'], cancelled: [CircleSlash, 'text-muted'], in_progress: [Clock, 'text-amber'] }
const LOG_LABEL = { register: 'Registered', upload: 'Upload', verify: 'Verification', update: 'Update', delete: 'Delete' }

export function RecentActivity({ logs }) {
  if (logs.error) return <ErrorState compact error={logs.error} title="Could not load activity" onRetry={logs.retry} />
  const rows = logs.data?.results ?? []
  return (
    <Section title="Recent activity">
      {logs.loading ? <div className="h-24 animate-pulse rounded-2xl bg-surface" aria-busy="true" /> : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-6 text-center text-muted">Nothing yet.</p>
      ) : (
        <List>
          {rows.map((l) => {
            const [Icon, tone] = LOG_ICON[l.status]
            return (
              <Row key={l.id}>
                <Icon size={18} className={`shrink-0 ${tone}`} aria-label={l.status.replace('_', ' ')} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm"><strong>{LOG_LABEL[l.action]}</strong> {l.fileName && `· ${l.fileName}`}</p>
                  {l.message && <p className="truncate text-sm text-muted">{l.message}</p>}
                </div>
                <time dateTime={l.createdAt} className="text-sm text-muted">{timeAgo(l.createdAt)}</time>
              </Row>
            )
          })}
        </List>
      )}
    </Section>
  )
}
