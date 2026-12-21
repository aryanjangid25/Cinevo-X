import { useState } from 'react'
import { Ban, Loader2, ShieldCheck, ShieldOff, UserCheck } from 'lucide-react'
import Avatar from '../ui/Avatar'
import Button from '../ui/Button'
import ErrorState from '../ui/ErrorState'
import FieldsForm from '../ui/FieldsForm'
import { chipOff, chipOn, chipWarn } from './styles'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import useApi from '../../hooks/useApi'
import { api } from '../../lib/api'
import { formatDate, timeAgo } from '../../lib/format'

const Fact = ({ label, children }) => (
  <div className="min-w-0"><dt className="text-sm text-muted">{label}</dt><dd className="mt-0.5 break-words font-bold">{children}</dd></div>
)
const day = (iso) => (iso ? formatDate(String(iso).slice(0, 10)) : 'Never')

// One person's account: details, a little of their activity, and the admin controls (suspend, change role).
// Server rules shown here too: you cannot change yourself, and changing a role needs your own password.
export default function UserPanel({ userId, onChanged }) {
  const { user: me } = useAuth()
  const { notify } = useToast()
  const [version, setVersion] = useState(0)
  const [step, setStep] = useState(null) // 'suspend' | 'role'
  const [busy, setBusy] = useState(false)
  const { data, error, loading, retry } = useApi(`/users/${userId}`, { v: version })

  if (error) return <ErrorState compact error={error} title="Could not load this account" onRetry={retry} />
  if (loading && !data) return <div className="h-48 animate-pulse rounded-2xl bg-raised" aria-busy="true" aria-label="Loading account" />
  const { user, stats } = data
  const isMe = user.id === me.id
  const isAdmin = user.role === 'admin'
  const suspended = user.status === 'suspended'
  const nextRole = isAdmin ? 'user' : 'admin'

  const changed = (message) => { notify(message); setStep(null); setVersion((v) => v + 1); onChanged() }
  const setStatus = async (status) => {
    setBusy(true)
    try {
      await api(`/users/${user.id}`, { method: 'PATCH', body: { status } })
      changed(status === 'suspended' ? `${user.name} is suspended and signed out everywhere.` : `${user.name} can sign in again.`)
    } catch (err) { notify(err.message, { type: 'error' }) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Avatar user={user} size="md" />
        <div className="min-w-0">
          <p className="truncate text-lg font-extrabold">{user.name}</p>
          <p className="truncate text-sm text-muted">{user.email}</p>
        </div>
        <span className="ml-auto flex shrink-0 flex-wrap justify-end gap-2">
          <span className={isAdmin ? chipOn : chipOff}>{isAdmin ? 'Admin' : 'User'}</span>
          <span className={suspended ? chipWarn : chipOn}>{suspended ? 'Suspended' : 'Active'}</span>
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl border border-line bg-raised p-4">
        <Fact label="Joined">{day(user.createdAt)}</Fact>
        <Fact label="Last signed in">{user.lastLoginAt ? timeAgo(user.lastLoginAt) : 'Never'}</Fact>
        <Fact label="Last watched">{stats.lastWatchedAt ? timeAgo(stats.lastWatchedAt) : 'Nothing yet'}</Fact>
        <Fact label="Saved to My List">{stats.watchlist}</Fact>
        <Fact label="Titles watched">{stats.history}</Fact>
        <Fact label="Reviews written">{stats.reviews}</Fact>
      </dl>

      {isMe ? (
        <p className="rounded-xl border border-line p-4 text-sm text-muted">This is your own account. To protect you from locking yourself out, another admin has to change your role or status.</p>
      ) : (
        <div className="space-y-3">
          {step === 'suspend' ? (
            <div role="alert" className="rounded-xl border border-ember/40 bg-ember/10 p-4">
              <p className="text-sm">Suspend <strong>{user.name}</strong>? They are signed out on every device and cannot sign in until you reactivate the account. Their list, history and reviews are kept.</p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" onClick={() => setStatus('suspended')} disabled={busy}>{busy ? <Loader2 size={16} className="animate-spin" /> : <Ban size={16} />} Suspend account</Button>
                <Button size="sm" variant="ghost" onClick={() => setStep(null)} disabled={busy}>Cancel</Button>
              </div>
            </div>
          ) : step === 'role' ? (
            <div className="rounded-xl border border-line p-4">
              <p className="mb-4 text-sm">{nextRole === 'admin' ? <>Give <strong>{user.name}</strong> full admin access: they can manage movies, videos, storage and other users.</> : <>Remove admin access from <strong>{user.name}</strong>. They become a regular user.</>} Enter your own password to confirm.</p>
              <FieldsForm
                fields={[{ name: 'password', label: 'Your password', type: 'password', autoComplete: 'current-password', validate: (v) => (v ? '' : 'Enter your password to continue.') }]}
                submitLabel={nextRole === 'admin' ? 'Make admin' : 'Make regular user'}
                onSubmit={async ({ password }) => {
                  await api(`/users/${user.id}`, { method: 'PATCH', body: { role: nextRole, password } })
                  changed(nextRole === 'admin' ? `${user.name} is now an admin.` : `${user.name} is now a regular user.`)
                }}
              >
                <Button variant="ghost" size="sm" onClick={() => setStep(null)}>Cancel</Button>
              </FieldsForm>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {suspended
                ? <Button variant="secondary" onClick={() => setStatus('active')} disabled={busy}>{busy ? <Loader2 size={16} className="animate-spin" /> : <UserCheck size={16} />} Reactivate account</Button>
                : <Button variant="secondary" onClick={() => setStep('suspend')}><Ban size={16} /> Suspend account</Button>}
              <Button variant="secondary" onClick={() => setStep('role')}>{isAdmin ? <ShieldOff size={16} /> : <ShieldCheck size={16} />} {isAdmin ? 'Remove admin access' : 'Make admin'}</Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
