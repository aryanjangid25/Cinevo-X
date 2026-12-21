import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Menu, Search, X } from 'lucide-react'
import Logo from './Logo'
import { navLinks } from './navLinks'
import Button from '../ui/Button'
import UserMenu from './UserMenu'
import { useAuth } from '../../context/AuthContext'
import { useMyList } from '../../context/MyListContext'

export default function Navbar() {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const { pathname } = useLocation()
  const [lastPath, setLastPath] = useState(pathname)
  const { count } = useMyList()
  const { user, loading } = useAuth()

  // Close the mobile menu whenever the route changes
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(false)
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const linkClass = ({ isActive }) =>
    `flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition ${isActive ? 'bg-white/10 text-amber' : 'text-muted hover:text-cream'}`

  const links = navLinks.map(({ to, label, icon: Icon }) => (
    <NavLink key={to} to={to} end={to === '/'} className={linkClass} onClick={() => setOpen(false)}>
      <Icon size={18} className="lg:hidden" /> {label}
      {to === '/my-list' && count > 0 && <span className="rounded-full bg-amber px-1.5 text-xs text-ink" aria-label={`${count} saved`}>{count}</span>}
    </NavLink>
  ))

  return (
    <header className={`fixed inset-x-0 top-0 z-40 border-b transition ${scrolled || open ? 'border-line bg-ink/95 backdrop-blur' : 'border-transparent bg-gradient-to-b from-ink/80 to-transparent'}`}>
      <div className="container-page flex h-16 items-center gap-3">
        <Logo />
        <nav aria-label="Main" className="ml-6 hidden gap-1 lg:flex">{links}</nav>
        <div className="ml-auto flex items-center gap-1">
          <NavLink to="/search" aria-label="Search" className="rounded-full p-2 hover:bg-white/10"><Search size={21} /></NavLink>
          {user && <UserMenu />}
          {!user && !loading && (
            <>
              <Button to="/login" variant="ghost" size="sm" className="hidden! sm:inline-flex!">Log in</Button>
              <Button to="/signup" size="sm" className="hidden! sm:inline-flex!">Sign up</Button>
            </>
          )}
          <button type="button" className="rounded-full p-2 hover:bg-white/10 lg:hidden" onClick={() => setOpen(!open)}
            aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? 'Close menu' : 'Open menu'}>
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobile-menu" aria-label="Mobile" className="container-page flex flex-col gap-1 pb-4 lg:hidden">
          {links}
          {!user && !loading && (
            <div className="mt-2 grid grid-cols-2 gap-3 sm:hidden">
              <Button to="/login" variant="secondary" onClick={() => setOpen(false)}>Log in</Button>
              <Button to="/signup" onClick={() => setOpen(false)}>Sign up</Button>
            </div>
          )}
        </nav>
      )}
    </header>
  )
}
