import { Suspense } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { ChartColumn, Clapperboard, HardDrive, LayoutDashboard, UploadCloud, Users } from 'lucide-react'

const sections = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/movies', label: 'Movies', icon: Clapperboard },
  { to: '/admin/videos', label: 'Videos', icon: UploadCloud },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/storage', label: 'Storage', icon: HardDrive },
  { to: '/admin/analytics', label: 'Analytics', icon: ChartColumn },
]

const link = ({ isActive }) => `flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-bold transition ${isActive ? 'bg-amber/15 text-amber' : 'text-muted hover:bg-white/10 hover:text-cream'}`

// Frame of every admin screen: a side menu on large screens, a scrolling tab bar on phones and tablets.
// The route is wrapped in <RequireAuth role="admin"> (App.jsx); the server checks the role again on every request.
export default function AdminLayout() {
  return (
    <div className="container-page pb-16 pt-24 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <nav aria-label="Admin sections" className="no-scrollbar -mx-4 mb-6 flex gap-1 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:sticky lg:top-24 lg:mx-0 lg:mb-0 lg:flex-col lg:self-start lg:overflow-visible lg:px-0">
        {sections.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={link}><Icon size={18} aria-hidden="true" /> {label}</NavLink>
        ))}
      </nav>
      <div className="min-w-0">
        <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-surface" aria-busy="true" aria-label="Loading" />}><Outlet /></Suspense>
      </div>
    </div>
  )
}
