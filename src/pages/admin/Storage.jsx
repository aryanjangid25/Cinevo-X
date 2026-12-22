import { useState } from 'react'
import { CircleAlert, CircleCheck, CircleSlash, Clock, Database, TriangleAlert } from 'lucide-react'
import ErrorState from '../../components/ui/ErrorState'
import PageHeader from '../../components/ui/PageHeader'
import Pager from '../../components/admin/Pager'
import Stat from '../../components/admin/Stat'
import StorageOverview from '../../components/admin/StorageOverview'
import useApi from '../../hooks/useApi'
import useDocumentTitle from '../../hooks/useDocumentTitle'
import { formatBytes, timeAgo } from '../../lib/format'

const FILTERS = [['', 'All'], ['failed', 'Failed'], ['success', 'Succeeded'], ['cancelled', 'Cancelled'], ['in_progress', 'In progress']]
const ICON = { success: [CircleCheck, 'text-emerald-300', 'Succeeded'], failed: [CircleAlert, 'text-ember', 'Failed'], cancelled: [CircleSlash, 'text-muted', 'Cancelled'], in_progress: [Clock, 'text-amber', 'In progress'] }
const ACTION = { register: 'Registered', upload: 'Upload', verify: 'Verification', update: 'Update', delete: 'Delete' }
const LEVEL_TEXT = { warning: 'is getting full', critical: 'is almost full', full: 'is full, so new uploads are blocked' }

export default function Storage() {
  useDocumentTitle('Admin · Storage')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const storage = useApi('/storage')
  const logs = useApi('/upload-logs', { status, page, limit: 15 })

  const accounts = storage.data?.accounts ?? []
  const ready = accounts.filter((a) => a.status === 'ready')
  const files = accounts.reduce((n, a) => n + a.files, 0)
  const alerts = accounts.filter((a) => ['warning', 'critical', 'full'].includes(a.level))

  return (
    <div className="space-y-10">
      <PageHeader title="Storage" subtitle="How much video storage each AWS account holds, and what happened to every upload." />

      {alerts.length > 0 && (
        <ul role="alert" className="space-y-2">
          {alerts.map((a) => (
            <li key={a.id} className="flex items-start gap-2 rounded-2xl border border-ember/40 bg-ember/10 p-4 text-sm">
              <TriangleAlert size={18} className="mt-0.5 shrink-0 text-ember" /> <span><strong>{a.label}</strong> {LEVEL_TEXT[a.level]} ({a.percentUsed}% of its limit).</span>
            </li>
          ))}
        </ul>
      )}

      {storage.data && (
        <section aria-label="Storage totals" className="grid gap-4 sm:grid-cols-3">
          <Stat icon={Database} label="Total consumption" value={formatBytes(storage.data.totalBytes)} note="Finished and reserved uploads" />
          <Stat label="Uploaded files" value={files} note={`In ${ready.length} connected account${ready.length === 1 ? '' : 's'}`} />
          <Stat label="Largest allowed file" value={formatBytes(storage.data.limits.maxFileBytes)} note={`Strategy: ${storage.data.strategy}`} />
        </section>
      )}

      {storage.data?.totalBytes > 0 && (
        <section aria-labelledby="share-h" className="rounded-2xl border border-line bg-surface p-5">
          <h2 id="share-h" className="mb-3 font-extrabold">Usage by account</h2>
          <ul className="space-y-3">
            {accounts.map((a) => {
              const share = Math.round(((a.usedBytes + a.reservedBytes) / storage.data.totalBytes) * 100)
              return (
                <li key={a.id} className="text-sm">
                  <p className="flex justify-between gap-3"><span className="truncate">{a.label}</span><span className="shrink-0 text-muted">{formatBytes(a.usedBytes + a.reservedBytes)} · {share}%</span></p>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10" aria-hidden="true"><div className="h-full bg-amber" style={{ width: `${share}%` }} /></div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="acc-h">
        <h2 id="acc-h" className="mb-3 text-xl font-extrabold">AWS accounts</h2>
        <StorageOverview storage={storage} />
      </section>

      <section aria-labelledby="hist-h">
        <h2 id="hist-h" className="text-xl font-extrabold">Upload history</h2>
        <div role="group" aria-label="Filter by result" className="mb-3 mt-3 flex flex-wrap gap-2">
          {FILTERS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={status === value} onClick={() => { setStatus(value); setPage(1) }}
              className={`rounded-full px-4 py-1.5 text-sm font-bold transition ${status === value ? 'bg-amber text-ink' : 'bg-white/10 text-muted hover:text-cream'}`}>{label}</button>
          ))}
        </div>
        {logs.error ? <ErrorState compact error={logs.error} title="Could not load upload history" onRetry={logs.retry} /> : logs.loading && !logs.data ? (
          <div className="h-40 animate-pulse rounded-2xl bg-surface" aria-busy="true" aria-label="Loading upload history" />
        ) : logs.data.results.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line p-6 text-center text-muted">{status ? 'No uploads with this result.' : 'No uploads yet.'}</p>
        ) : (
          <>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
              {logs.data.results.map((l) => {
                const [Icon, tone, label] = ICON[l.status]
                return (
                  <li key={l.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 p-4">
                    <Icon size={18} className={`mt-0.5 shrink-0 ${tone}`} aria-label={label} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm"><strong>{ACTION[l.action]}</strong>{l.fileName && ` · ${l.fileName}`}</p>
                      <p className="text-sm text-muted">{[l.fileSize != null && formatBytes(l.fileSize), l.storageAccountId].filter(Boolean).join(' · ')}</p>
                      {l.message && <p className={`mt-0.5 break-words text-sm ${l.status === 'failed' ? 'text-ember' : 'text-muted'}`}>{l.message}</p>}
                    </div>
                    <time dateTime={l.createdAt} className="text-sm text-muted">{timeAgo(l.createdAt)}</time>
                  </li>
                )
              })}
            </ul>
            <Pager data={logs.data} onChange={setPage} noun="entries" />
          </>
        )}
      </section>
    </div>
  )
}
