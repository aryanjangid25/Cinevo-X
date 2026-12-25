import { useEffect, useRef, useState } from 'react'
import { CircleCheck, FileVideo, Loader2, RotateCw, Search, Trash2, UploadCloud, X } from 'lucide-react'
import Button from '../ui/Button'
import Poster from '../movie/Poster'
import { useToast } from '../../context/ToastContext'
import useDebouncedValue from '../../hooks/useDebouncedValue'
import { api, isAbort } from '../../lib/api'
import { formatBytes, formatEta } from '../../lib/format'
import { runUpload, UploadError, xhrPutPart } from '../../lib/uploader'

const ACCEPT = '.mp4,.m4v,.webm,.mov,.mkv,video/mp4,video/webm,video/quicktime,video/x-matroska'
export const field = 'h-11 w-full rounded-xl border border-line bg-raised px-4 text-sm outline-none transition focus:border-amber'

// Pick a movie from TMDB. Choosing one adds it to the Cinevo-X catalogue (or refreshes it) so a video can be attached.
export function MoviePicker({ value, onChange, disabled }) {
  const [text, setText] = useState('')
  const q = useDebouncedValue(text.trim(), 400)
  const [state, setState] = useState({ q: '', results: [], error: null })
  const [busy, setBusy] = useState(false)
  const { notify } = useToast()

  useEffect(() => {
    if (q.length < 2) return undefined
    const controller = new AbortController()
    api(`/movies/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
      .then((data) => setState({ q, results: data.results.slice(0, 6), error: null }))
      .catch((error) => { if (!isAbort(error)) setState({ q, results: [], error }) })
    return () => controller.abort()
  }, [q])

  const choose = async (movie) => {
    setBusy(true)
    try {
      const saved = await api('/catalog/movies/import', { method: 'POST', body: { tmdbId: movie.id } })
      onChange({ id: saved.id, title: saved.title, year: saved.releaseYear, posterPath: saved.posterPath })
      setText('')
    } catch (error) { notify(error.message, { type: 'error' }) } finally { setBusy(false) }
  }

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-line bg-raised p-2 pr-3">
        <div className="h-16 w-11 shrink-0 overflow-hidden rounded-lg"><Poster movie={value} sizes="44px" /></div>
        <p className="min-w-0 flex-1 truncate font-bold">{value.title} {value.year && <span className="font-normal text-muted">({value.year})</span>}</p>
        {!disabled && <button type="button" onClick={() => onChange(null)} aria-label="Choose a different movie" className="rounded-full p-2 hover:bg-white/10"><X size={18} /></button>}
      </div>
    )
  }
  const results = q.length >= 2 && state.q === q ? state.results : []
  return (
    <div className="relative">
      <Search size={18} className="pointer-events-none absolute left-4 top-3 text-muted" />
      <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search for the movie this video belongs to" aria-label="Search movies" className={`${field} pl-11`} disabled={disabled || busy} />
      {state.error && q.length >= 2 && state.q === q && <p role="alert" className="mt-2 text-sm text-ember">{state.error.message}</p>}
      {results.length > 0 && (
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {results.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => choose(m)} disabled={busy} className="flex w-full items-center gap-3 p-2 text-left transition hover:bg-white/10 disabled:opacity-60">
                <div className="h-14 w-10 shrink-0 overflow-hidden rounded-md"><Poster movie={m} sizes="40px" /></div>
                <span className="min-w-0 truncate font-bold">{m.title}</span>
                <span className="ml-auto shrink-0 text-sm text-muted">{m.year ?? ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.length >= 2 && state.q === q && !state.error && results.length === 0 && <p className="mt-2 text-sm text-muted">No movies found.</p>}
    </div>
  )
}

function ProgressPanel({ progress, fileName, onCancel, cancelling }) {
  const pct = Math.round((progress?.fraction ?? 0) * 100)
  const eta = formatEta(progress?.secondsLeft)
  return (
    <div className="rounded-2xl border border-line bg-raised p-4" aria-live="polite">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 font-bold"><FileVideo size={18} className="shrink-0 text-amber" /><span className="truncate">{fileName}</span></p>
        <span className="font-extrabold tabular-nums">{pct}%</span>
      </div>
      <div role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-3 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-gradient-to-r from-amber to-ember transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-sm text-muted">
        {formatBytes(progress?.loaded ?? 0)} of {formatBytes(progress?.total ?? 0)}
        {progress?.bytesPerSecond > 0 && ` · ${formatBytes(progress.bytesPerSecond)}/s`}
        {eta && ` · ${eta} left`}
        {progress?.partCount > 1 && ` · part ${Math.min(progress.partsDone + 1, progress.partCount)} of ${progress.partCount}`}
      </p>
      <Button variant="secondary" size="sm" className="mt-3" onClick={onCancel} disabled={cancelling}>
        {cancelling ? <Loader2 size={16} className="animate-spin" /> : <X size={16} />} Cancel upload
      </Button>
    </div>
  )
}

// `resume` = an unfinished upload chosen from the list: the admin picks the same file again to continue it.
export default function UploadForm({ storage, resume, onResumeHandled, onChanged, onActiveChange }) {
  const { notify } = useToast()
  const [movie, setMovie] = useState(null)
  const [file, setFile] = useState(null)
  const [accountId, setAccountId] = useState('')
  const [phase, setPhase] = useState('idle') // idle | uploading | failed | done
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState(null)
  const [cancelling, setCancelling] = useState(false)
  const [assetId, setAssetId] = useState(null)
  const controller = useRef(null)
  const fileInput = useRef(null)

  // Close the tab mid-upload -> the browser asks first (the upload can be resumed from the list afterwards).
  useEffect(() => {
    if (phase !== 'uploading') return undefined
    const warn = (e) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [phase])
  useEffect(() => () => controller.current?.abort(), [])
  // Lets the page hide this upload from the "unfinished" list while it is running here.
  useEffect(() => { onActiveChange?.(phase === 'uploading' ? assetId : null) }, [phase, assetId, onActiveChange])

  const readyAccounts = storage.data?.accounts.filter((a) => a.status === 'ready' && a.id !== 'drive') ?? [] // Drive takes links, not uploads
  const resuming = Boolean(resume)
  const canStart = file && (resuming || movie) && readyAccounts.length > 0 && phase !== 'uploading'

  const reset = () => {
    setPhase('idle'); setProgress(null); setError(null); setAssetId(null); setFile(null); setMovie(null)
    if (fileInput.current) fileInput.current.value = ''
  }

  const start = async (existingAssetId) => {
    controller.current = new AbortController()
    setPhase('uploading'); setError(null); setProgress(null)
    try {
      await runUpload({
        file, api, putPart: xhrPutPart, signal: controller.current.signal,
        movieId: movie?.id, accountId: accountId || undefined, assetId: existingAssetId,
        onStart: ({ asset }) => { setAssetId(asset.id); onChanged() },
        onProgress: setProgress,
      })
      setPhase('done')
      notify('Upload complete. The video still needs verification before it can be played.')
      onResumeHandled?.()
    } catch (err) {
      if (err.name === 'AbortError') return // cancel() handles the clean-up and the screen
      setError(err); setPhase('failed')
      if (err instanceof UploadError && err.assetId) setAssetId(err.assetId)
    } finally { onChanged() }
  }

  // Cancelling stops the transfer, then tells the server to throw away the partial upload.
  const cancel = async () => {
    setCancelling(true)
    controller.current?.abort()
    await discard('cancelled')
    setCancelling(false)
  }
  const discard = async (reason, message) => {
    try {
      if (assetId) await api(`/uploads/${assetId}/abort`, { method: 'POST', body: { reason, ...(message ? { message } : {}) } })
      notify(reason === 'cancelled' ? 'Upload cancelled and partial data removed.' : 'Upload discarded.')
    } catch (err) { notify(`Could not clean up: ${err.message}`, { type: 'error' }) }
    reset(); onResumeHandled?.(); onChanged()
  }

  if (phase === 'done') {
    return (
      <div className="flex flex-col items-start gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-400/10 p-5">
        <p className="flex items-center gap-2 font-extrabold"><CircleCheck className="text-emerald-300" size={22} /> Upload complete</p>
        <p className="text-sm text-muted">The file is stored privately and its size was checked. It is not playable until it has been verified and approved.</p>
        <Button onClick={reset}><UploadCloud size={18} /> Upload another</Button>
      </div>
    )
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (canStart) start(resume?.id) }} className="space-y-4">
      {resuming ? (
        phase !== 'uploading' && <p className="rounded-xl border border-amber/40 bg-amber/10 p-3 text-sm">
          Resuming <strong>{resume.fileName}</strong> ({formatBytes(resume.fileSize)}). Choose the same file again; parts already stored are skipped.
          <button type="button" onClick={onResumeHandled} className="ml-2 font-bold underline">Never mind</button>
        </p>
      ) : (
        <div>
          <label className="mb-1.5 block text-sm font-bold">Movie</label>
          <MoviePicker value={movie} onChange={setMovie} disabled={phase === 'uploading'} />
        </div>
      )}

      <div>
        <label htmlFor="video-file" className="mb-1.5 block text-sm font-bold">Video file</label>
        <input id="video-file" ref={fileInput} type="file" accept={ACCEPT} disabled={phase === 'uploading'}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className={`${field} cursor-pointer py-2 file:mr-3 file:rounded-full file:border-0 file:bg-white/10 file:px-3 file:py-1 file:font-bold file:text-cream`} />
        {file && <p className="mt-1.5 text-sm text-muted">{file.name} · {formatBytes(file.size)}{storage.data && file.size > storage.data.limits.maxFileBytes ? ` · over the ${formatBytes(storage.data.limits.maxFileBytes)} limit` : ''}</p>}
      </div>

      {!resuming && readyAccounts.length > 0 && (
        <div>
          <label htmlFor="storage-account" className="mb-1.5 block text-sm font-bold">Store in</label>
          <select id="storage-account" value={accountId} onChange={(e) => setAccountId(e.target.value)} disabled={phase === 'uploading'} className={field}>
            <option value="">Automatic ({storage.data.strategy === 'least-used' ? 'least used account' : 'default account, then others'})</option>
            {readyAccounts.map((a) => <option key={a.id} value={a.id}>{a.label} ({a.bucket})</option>)}
          </select>
        </div>
      )}

      <p className="text-sm text-muted">Only upload videos you have the rights to host and stream.</p>

      {phase === 'uploading' && <ProgressPanel progress={progress} fileName={file.name} onCancel={cancel} cancelling={cancelling} />}

      {phase === 'failed' && (
        <div role="alert" className="rounded-2xl border border-ember/40 bg-ember/10 p-4">
          <p className="font-bold">The upload stopped</p>
          <p className="mt-1 text-sm">{error?.message}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {error?.retryable !== false && assetId && <Button size="sm" onClick={() => start(assetId)}><RotateCw size={16} /> Resume</Button>}
            <Button size="sm" variant="secondary" onClick={() => discard('failed', error?.message)}><Trash2 size={16} /> Discard</Button>
          </div>
        </div>
      )}

      {phase !== 'uploading' && phase !== 'failed' && (
        <Button type="submit" disabled={!canStart}><UploadCloud size={18} /> {resuming ? 'Resume upload' : 'Start upload'}</Button>
      )}
    </form>
  )
}
