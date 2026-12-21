import { useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import Avatar from '../../components/ui/Avatar'
import ErrorState from '../../components/ui/ErrorState'
import Modal from '../../components/ui/Modal'
import PageHeader from '../../components/ui/PageHeader'
import Pager from '../../components/admin/Pager'
import UserPanel from '../../components/admin/UserPanel'
import { chipOff, chipOn, chipWarn, field } from '../../components/admin/styles'
import useApi from '../../hooks/useApi'
import useDebouncedValue from '../../hooks/useDebouncedValue'
import useDocumentTitle from '../../hooks/useDocumentTitle'
import { timeAgo } from '../../lib/format'

export default function Users() {
  useDocumentTitle('Admin · Users')
  const [filters, setFilters] = useState({ q: '', role: '', status: '' })
  const [page, setPage] = useState(1)
  const [version, setVersion] = useState(0)
  const [selected, setSelected] = useState(null)
  const q = useDebouncedValue(filters.q.trim(), 350)
  const list = useApi('/users', { q, role: filters.role, status: filters.status, page, limit: 12, v: version })
  const setFilter = (name, value) => { setFilters((f) => ({ ...f, [name]: value })); setPage(1) }
  const filtered = Boolean(q || filters.role || filters.status)

  return (
    <>
      <PageHeader title="Users" subtitle="See who has an account, suspend access and manage admins." />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input type="search" aria-label="Search by name or email" placeholder="Search by name or email" value={filters.q} onChange={(e) => setFilter('q', e.target.value)} className={`${field} pl-11`} />
        </div>
        <select aria-label="Filter by role" value={filters.role} onChange={(e) => setFilter('role', e.target.value)} className={field}>
          <option value="">All roles</option><option value="admin">Admins</option><option value="user">Users</option>
        </select>
        <select aria-label="Filter by status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} className={field}>
          <option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option>
        </select>
      </div>

      {list.error ? <ErrorState error={list.error} title="Could not load users" onRetry={list.retry} /> : list.loading && !list.data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading users">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[4.5rem] animate-pulse rounded-2xl bg-surface" />)}</div>
      ) : list.data.results.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-10 text-center text-muted">{filtered ? 'No one matches these filters.' : 'No accounts yet.'}</p>
      ) : (
        <>
          <ul className={`divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface transition ${list.loading ? 'opacity-60' : ''}`}>
            {list.data.results.map((u) => (
              <li key={u.id}>
                <button type="button" onClick={() => setSelected(u.id)} aria-label={`Open ${u.name}’s account`} className="flex w-full items-center gap-4 p-4 text-left transition hover:bg-white/5">
                  <Avatar user={u} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{u.name}</span>
                    <span className="block truncate text-sm text-muted">{u.email}</span>
                    <span className="mt-1 block text-xs text-muted sm:hidden">{u.lastLoginAt ? `Signed in ${timeAgo(u.lastLoginAt)}` : 'Never signed in'}</span>
                  </span>
                  <span className="hidden text-sm text-muted sm:block">{u.lastLoginAt ? `Signed in ${timeAgo(u.lastLoginAt)}` : 'Never signed in'}</span>
                  <span className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row">
                    <span className={u.role === 'admin' ? chipOn : chipOff}>{u.role === 'admin' ? 'Admin' : 'User'}</span>
                    {u.status === 'suspended' && <span className={chipWarn}>Suspended</span>}
                  </span>
                  <ChevronRight size={18} className="hidden shrink-0 text-muted sm:block" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <Pager data={list.data} onChange={setPage} noun="accounts" />
        </>
      )}

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Account">
        {selected && <UserPanel key={selected} userId={selected} onChanged={() => setVersion((v) => v + 1)} />}
      </Modal>
    </>
  )
}
