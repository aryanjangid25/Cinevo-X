import { useState } from 'react'
import { CircleAlert, CircleCheck, Cloud, Database, Loader2, PlugZap } from 'lucide-react'
import Button from '../ui/Button'
import ErrorState from '../ui/ErrorState'
import { api } from '../../lib/api'
import { formatBytes } from '../../lib/format'

const STATUS_TEXT = { ready: 'Connected', not_configured: 'Not configured', misconfigured: 'Needs attention', disabled: 'Disabled' }
const LEVEL = {
  none: { bar: 'bg-amber', text: 'No Cinevo-X limit set' },
  ok: { bar: 'bg-amber', text: '' },
  warning: { bar: 'bg-ember', text: 'Getting full' },
  critical: { bar: 'bg-red-500', text: 'Almost full' },
  full: { bar: 'bg-red-500', text: 'Full: new uploads are blocked' },
}
const CHECK_LABELS = { listBucket: 'List bucket', multipartUpload: 'Start/cancel upload', presign: 'Sign upload URL', blockPublicAccess: 'Block Public Access' }

function ConnectionTest({ accountId }) {
  const [state, setState] = useState({ phase: 'idle' })
  const run = async () => {
    setState({ phase: 'running' })
    try { setState({ phase: 'done', result: await api(`/storage/${accountId}/test`, { method: 'POST', body: {} }) }) }
    catch (error) { setState({ phase: 'error', error }) }
  }
  return (
    <div className="mt-4 border-t border-line pt-4">
      <Button variant="secondary" size="sm" onClick={run} disabled={state.phase === 'running'}>
        {state.phase === 'running' ? <Loader2 size={16} className="animate-spin" /> : <PlugZap size={16} />} Test connection
      </Button>
      {state.phase === 'error' && <p role="alert" className="mt-3 text-sm text-ember">{state.error.message}</p>}
      {state.phase === 'done' && (
        <ul className="mt-3 space-y-1.5 text-sm" aria-live="polite">
          {Object.entries(state.result.checks).map(([name, c]) => (
            <li key={name} className="flex items-start gap-2">
              {c.ok ? <CircleCheck size={16} className="mt-0.5 shrink-0 text-emerald-400" /> : <CircleAlert size={16} className="mt-0.5 shrink-0 text-ember" />}
              <span><span className="font-bold">{CHECK_LABELS[name] ?? name}</span>{c.ok ? '' : ` - ${c.error ?? 'failed'}`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AccountCard({ account }) {
  const used = account.usedBytes + account.reservedBytes
  const level = LEVEL[account.level] ?? LEVEL.ok
  const ready = account.status === 'ready'
  return (
    <article className="min-w-0 rounded-2xl border border-line bg-surface p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-extrabold"><Cloud size={18} className="shrink-0 text-amber" /> <span className="truncate">{account.label}</span></h3>
          <p className="truncate text-xs text-muted">{account.id === 'drive' ? 'Read-only Google Drive folder' : account.bucket ? `${account.bucket} · ${account.region}` : 'No bucket'}{account.isDefault ? ' · default' : ''}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${ready ? 'bg-emerald-400/15 text-emerald-300' : 'bg-white/10 text-muted'}`}>{STATUS_TEXT[account.status]}</span>
      </header>

      {account.problems.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ember">{account.problems.map((p) => <li key={p}>{p}</li>)}</ul>
      )}

      {ready && (
        <>
          <p className="mt-4 text-2xl font-extrabold">{formatBytes(used)} <span className="text-sm font-bold text-muted">{account.limitBytes ? `of ${formatBytes(account.limitBytes)}` : 'used'}</span></p>
          {account.limitBytes > 0 && (
            <div role="progressbar" aria-label={`${account.label} storage used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(account.percentUsed))}
              className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
              <div className={`h-full rounded-full transition-all ${level.bar}`} style={{ width: `${Math.min(100, account.percentUsed)}%` }} />
            </div>
          )}
          {level.text && <p className={`mt-2 text-sm font-bold ${account.level === 'none' ? 'text-muted' : 'text-ember'}`} role={account.level === 'none' ? undefined : 'status'}>{level.text}</p>}
          <p className="mt-2 text-sm text-muted">{account.files} file{account.files === 1 ? '' : 's'}{account.uploading ? ` · ${account.uploading} uploading (${formatBytes(account.reservedBytes)} reserved)` : ''}</p>
          {account.id !== 'drive' && <ConnectionTest accountId={account.id} />}
        </>
      )}
    </article>
  )
}

export default function StorageOverview({ storage }) {
  if (storage.error) return <ErrorState compact error={storage.error} title="Could not load storage" onRetry={storage.retry} />
  if (storage.loading) return <div className="h-40 animate-pulse rounded-2xl bg-surface" aria-busy="true" aria-label="Loading storage" />
  const { data } = storage
  return (
    <div>
      {!data.configured && (
        <p role="alert" className="mb-4 flex items-start gap-2 rounded-2xl border border-ember/40 bg-ember/10 p-4 text-sm">
          <CircleAlert size={18} className="mt-0.5 shrink-0 text-ember" />
          <span>No S3 account is configured on the server, so uploads are switched off. Add the <code>S3_ACCOUNT1_*</code> settings (see docs/AWS_SETUP.md); the rest of Cinevo-X keeps working.</span>
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {data.accounts.map((a) => <AccountCard key={a.id} account={a} />)}
      </div>
      <p className="mt-3 flex items-center gap-2 text-sm text-muted"><Database size={16} /> Total tracked: <strong className="text-cream">{formatBytes(data.totalBytes)}</strong>. Limits are Cinevo-X&apos;s own safety limits, not AWS&apos;s: set a billing alert in AWS too.</p>
    </div>
  )
}
