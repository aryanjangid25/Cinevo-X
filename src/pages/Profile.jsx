import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { LayoutGrid, LogOut, ShieldCheck, ShieldHalf, UserRound } from 'lucide-react'
import EditProfile from '../components/profile/EditProfile'
import Overview from '../components/profile/Overview'
import Security from '../components/profile/Security'
import Avatar from '../components/ui/Avatar'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import useDocumentTitle from '../hooks/useDocumentTitle'

const SECTIONS = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'profile', label: 'Edit profile', icon: UserRound },
  { id: 'security', label: 'Security', icon: ShieldHalf },
]

export default function Profile() {
  useDocumentTitle('Your account')
  const { user, logout } = useAuth()
  const { notify } = useToast()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [confirmLogout, setConfirmLogout] = useState(false)
  const section = SECTIONS.some((s) => s.id === params.get('section')) ? params.get('section') : 'overview'

  const signOut = async () => {
    setConfirmLogout(false)
    navigate('/') // leave first: otherwise the sign-in guard on this page redirects to /login
    try {
      await logout()
    } catch (err) {
      notify(`You are signed out here, but the server could not be told: ${err.message}`, { type: 'error' })
    }
  }

  return (
    <div className="container-page max-w-5xl pt-24">
      <header className="relative mb-6 overflow-hidden rounded-3xl border border-line bg-surface p-5 sm:p-8">
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(60%_120%_at_0%_0%,rgba(242,169,59,0.14),transparent_70%)]" />
        <div className="relative flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
          <Avatar user={user} size="xl" />
          <div className="w-full min-w-0 flex-1">
            <h1 className="truncate text-3xl font-extrabold">{user.name}</h1>
            <p className="truncate text-muted">{user.email}</p>
            {user.role === 'admin' && <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber/15 px-2 py-0.5 text-xs font-bold text-amber"><ShieldCheck size={14} aria-hidden="true" /> Admin</span>}
          </div>
          <Button variant="secondary" onClick={() => setConfirmLogout(true)}><LogOut size={18} aria-hidden="true" /> Log out</Button>
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label="Account sections" className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-surface p-1.5 lg:sticky lg:top-24 lg:grid-cols-1">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <Link key={id} to={id === 'overview' ? '/profile' : `/profile?section=${id}`} replace aria-current={section === id ? 'page' : undefined}
              className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-center text-xs font-bold transition sm:flex-row sm:gap-2.5 sm:text-sm lg:justify-start lg:px-3 ${section === id ? 'bg-amber/15 text-amber' : 'text-muted hover:bg-white/5 hover:text-cream'}`}>
              <Icon size={18} aria-hidden="true" /> {label}
            </Link>
          ))}
        </nav>
        <div className="min-w-0 space-y-6">
          {section === 'overview' && <Overview user={user} />}
          {section === 'profile' && <EditProfile />}
          {section === 'security' && <Security onLogout={() => setConfirmLogout(true)} />}
        </div>
      </div>

      <Modal open={confirmLogout} onClose={() => setConfirmLogout(false)} title="Log out of Cinevo-X?">
        <p className="mb-5 text-muted">You will need your email and password to get back in.</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={signOut}><LogOut size={18} aria-hidden="true" /> Yes, log out</Button>
          <Button variant="ghost" onClick={() => setConfirmLogout(false)}>Stay logged in</Button>
        </div>
      </Modal>
    </div>
  )
}
