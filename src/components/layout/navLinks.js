import { Bookmark, Clapperboard, House, LayoutGrid, PlayCircle, Users } from 'lucide-react'

export const navLinks = [
  { to: '/', label: 'Home', icon: House },
  { to: '/available', label: 'Available', icon: PlayCircle, Users },
  { to: '/watch-party', label: 'Watch Party', icon: Users },
  { to: '/movies', label: 'Movies', icon: Clapperboard },
  { to: '/categories', label: 'Categories', icon: LayoutGrid },
  { to: '/my-list', label: 'My List', icon: Bookmark },
]
