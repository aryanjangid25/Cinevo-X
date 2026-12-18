import { Bookmark, Clapperboard, House, LayoutGrid } from 'lucide-react'

export const navLinks = [
  { to: '/', label: 'Home', icon: House },
  { to: '/movies', label: 'Movies', icon: Clapperboard },
  { to: '/categories', label: 'Categories', icon: LayoutGrid },
  { to: '/my-list', label: 'My List', icon: Bookmark },
]
