import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Bookmark, Menu, Search, X } from 'lucide-react'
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
    `relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold transition-colors lg:py-2 lg:after:absolute lg:after:inset-x-3 lg:after:-bottom-0.5 lg:after:h-0.5 lg:after:rounded-full ${isActive ? 'bg-white/5 text-cream lg:bg-transparent lg:after:bg-amber' : 'text-muted hover:bg-white/5 hover:text-cream'}`

  const links = navLinks.map(({ to, label, icon: Icon }) => (
    <NavLink key={to} to={to} end={to === '/'} className={linkClass} onClick={() => setOpen(false)}>
      <Icon size={18} className="lg:hidden" /> {label}
    </NavLink>
  ))
  const iconLink = ({ isActive }) => `relative size-10 place-items-center rounded-lg transition-colors hover:bg-white/10 ${isActive ? 'bg-white/10 text-amber' : ''}`

  return (
    <header className={`fixed inset-x-0 top-0 z-40 border-b transition ${scrolled || open ? 'border-line bg-ink' : 'border-transparent bg-gradient-to-b from-ink/90 to-transparent'}`}>
      <div className="container-page flex h-16 items-center gap-2">
        <Logo />
        <nav aria-label="Main" className="ml-4 hidden gap-1 lg:flex xl:ml-8">{links}</nav>
        <div className="ml-auto flex items-center gap-0.5 sm:gap-1.5">
          <NavLink to="/search" aria-label="Search" className={({ isActive }) => `${iconLink({ isActive })} grid xl:flex xl:w-52 xl:justify-start xl:gap-2 xl:border xl:border-line xl:bg-surface/80 xl:px-3`}>
            <Search size={20} /><span className="hidden text-sm text-muted xl:inline">Search movies</span>
          </NavLink>
          <NavLink to="/my-list" aria-label={count > 0 ? `Watchlist, ${count} saved` : 'Watchlist'} title="My List" className={({ isActive }) => `${iconLink({ isActive })} hidden min-[360px]:grid`}>
            <Bookmark size={20} />
            {count > 0 && <span aria-hidden="true" className="absolute right-0 top-0 min-w-4 rounded-full bg-amber px-1 text-center text-[10px] font-extrabold leading-4 text-ink">{count > 99 ? '99+' : count}</span>}
          </NavLink>
          {user && <UserMenu />}
          {!user && !loading && (
            <>
              <Button to="/login" variant="ghost" size="sm" className="hidden! sm:inline-flex!">Log in</Button>
              <Button to="/signup" size="sm" className="hidden! sm:inline-flex!">Sign up</Button>
            </>
          )}
          <button type="button" className="grid size-10 place-items-center rounded-lg hover:bg-white/10 lg:hidden" onClick={() => setOpen(!open)}
            aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? 'Close menu' : 'Open menu'}>
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobile-menu" aria-label="Mobile" className="container-page flex max-h-[calc(100dvh-4rem)] flex-col gap-1 overflow-y-auto border-t border-line py-3 lg:hidden">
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
