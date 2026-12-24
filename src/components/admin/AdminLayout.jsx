import { Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router-dom'
import { ArrowLeft, ChartColumn, Clapperboard, HardDrive, LayoutDashboard, Menu, UploadCloud, Users, X } from 'lucide-react'
import Logo from '../layout/Logo'
import UserMenu from '../layout/UserMenu'
import TmdbAttribution from '../layout/TmdbAttribution'
import ApiCacheContext from '../../context/ApiCacheContext'

const groups = [
  ['Dashboard', [['/admin', 'Overview', LayoutDashboard], ['/admin/analytics', 'Analytics', ChartColumn]]],
  ['Library', [['/admin/movies', 'Movies', Clapperboard], ['/admin/videos', 'Videos', UploadCloud]]],
  ['System', [['/admin/storage', 'Storage', HardDrive], ['/admin/users', 'Users', Users]]],
]

const link = ({ isActive }) => `flex items-center gap-3 rounded-lg border-l-2 px-3 py-2.5 text-sm font-bold transition ${isActive ? 'border-amber bg-amber/10 text-amber' : 'border-transparent text-muted hover:bg-white/5 hover:text-cream'}`

function Sidebar({ onNavigate }) {
  return (
    <div className="flex min-h-full flex-col gap-6 p-4">
      <div className="flex items-center gap-2"><Logo /><span className="text-sm text-muted">Admin</span></div>
      <nav aria-label="Admin sections" className="space-y-5">
        {groups.map(([group, items]) => (
          <div key={group}>
            <p className="mb-1 px-3 text-xs text-muted">{group}</p>
            {items.map(([to, label, Icon]) => (
              <NavLink key={to} to={to} end={to === '/admin'} className={link} onClick={onNavigate}><Icon size={18} aria-hidden="true" /> {label}</NavLink>
            ))}
          </div>
        ))}
      </nav>
      <Link to="/" className="mt-auto flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold text-muted hover:bg-white/5 hover:text-cream"><ArrowLeft size={18} aria-hidden="true" /> Back to site</Link>
      <TmdbAttribution />
    </div>
  )
}

// Admin shell, separate from the customer layout. The route is guarded in App.jsx and the server checks the role again.
export default function AdminLayout() {
  const [open, setOpen] = useState(false)
  const drawer = useRef(null)
  const [cache] = useState(() => new Map())
  const { pathname } = useLocation()
  const current = groups.flatMap(([, items]) => items).find(([to]) => to === pathname.replace(/\/$/, ''))

  // Native <dialog> traps focus and closes on Escape
  useEffect(() => {
    if (!open) return undefined
    const dialog = drawer.current
    dialog.showModal()
    return () => dialog.close()
  }, [open])

  return (
    <div className="min-h-dvh lg:pl-60">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-amber focus:p-3 focus:text-ink">Skip to content</a>
      <aside className="fixed inset-y-0 left-0 hidden w-60 overflow-y-auto border-r border-line bg-surface lg:block"><Sidebar /></aside>
      <dialog ref={drawer} aria-label="Admin menu" onClose={() => setOpen(false)} onClick={(e) => e.target === drawer.current && setOpen(false)}
        className="m-0 h-dvh max-h-none w-64 max-w-[85vw] border-r border-line bg-surface p-0 text-cream backdrop:bg-black/70">
        <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="absolute right-2 top-4 rounded-lg p-2 hover:bg-white/10"><X size={18} /></button>
        <Sidebar onNavigate={() => setOpen(false)} />
      </dialog>
      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-ink/90 px-4 backdrop-blur sm:px-6">
        <button type="button" onClick={() => setOpen(true)} aria-label="Open admin menu" aria-expanded={open} className="rounded-lg p-2 hover:bg-white/10 lg:hidden"><Menu size={20} /></button>
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1 truncate text-sm">
          <Link to="/admin" className="text-muted hover:text-cream">Admin</Link>
          {current && <><span className="mx-2 text-muted" aria-hidden="true">/</span><span aria-current="page" className="font-bold">{current[1]}</span></>}
        </nav>
        <UserMenu />
      </header>
      <main id="content" className="mx-auto w-full min-w-0 max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <ApiCacheContext.Provider value={cache}>
          <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-surface" role="status" aria-label="Loading" />}><Outlet /></Suspense>
        </ApiCacheContext.Provider>
      </main>
      <ScrollRestoration />
    </div>
  )
}
