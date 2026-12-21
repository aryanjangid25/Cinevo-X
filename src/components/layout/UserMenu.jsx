import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Bookmark, ChevronDown, History, LayoutDashboard, LogOut, UserRound } from 'lucide-react'
import Avatar from '../ui/Avatar'
import { useAuth } from '../../context/AuthContext'

export default function UserMenu() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const { pathname } = useLocation()
  const [lastPath, setLastPath] = useState(pathname)

  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return undefined
    const onPointer = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const item = 'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-bold text-muted transition hover:bg-white/10 hover:text-cream'

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" aria-label="Account menu"
        className="flex items-center gap-2 rounded-lg p-1 transition hover:bg-white/10 sm:pr-2">
        <Avatar user={user} size="sm" />
        <span className="hidden max-w-28 truncate text-sm font-bold sm:block">{user.name.split(' ')[0]}</span>
        <ChevronDown size={16} className={`hidden text-muted transition sm:block ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-2 shadow-xl shadow-black/50">
          <div className="mb-1 border-b border-line px-3 pb-3 pt-2">
            <p className="truncate font-bold">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
            {user.role === 'admin' && <span className="mt-2 inline-block rounded-full bg-amber/15 px-2 py-0.5 text-xs font-bold text-amber">Admin</span>}
          </div>
          <Link to="/profile" role="menuitem" className={item}><UserRound size={18} /> Profile</Link>
          <Link to="/my-list" role="menuitem" className={item}><Bookmark size={18} /> My List</Link>
          <Link to="/history" role="menuitem" className={item}><History size={18} /> Watch history</Link>
          {user.role === 'admin' && <Link to="/admin" role="menuitem" className={item}><LayoutDashboard size={18} /> Admin dashboard</Link>}
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); logout() }}><LogOut size={18} /> Log out</button>
        </div>
      )}
    </div>
  )
}
