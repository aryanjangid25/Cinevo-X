import { Check, Plus } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import Button from '../ui/Button'
import { useAuth } from '../../context/AuthContext'
import { useMyList } from '../../context/MyListContext'

export default function ListButton({ movie, compact = false, short = false, size = 'md' }) {
  const { user } = useAuth()
  const { has, toggle } = useMyList()
  const navigate = useNavigate()
  const location = useLocation()
  const saved = Boolean(user) && has(movie.id)
  const Icon = saved ? Check : Plus
  const label = !user
    ? `Sign in to add ${movie.title} to My List`
    : `${saved ? 'Remove' : 'Add'} ${movie.title} ${saved ? 'from' : 'to'} My List`

  // My List belongs to an account: visitors are sent to sign in and come straight back here afterwards.
  const onClick = () => {
    if (user) toggle(movie)
    else navigate('/login', { state: { from: `${location.pathname}${location.search}`, notice: 'Sign in to save movies to your list.' } })
  }

  if (compact) {
    return (
      <button type="button" onClick={onClick} aria-label={label} aria-pressed={user ? saved : undefined} title={label}
        className={`grid size-9 place-items-center rounded-full backdrop-blur transition hover:scale-110 ${saved ? 'bg-amber text-ink' : 'bg-black/60 text-white'}`}>
        <Icon size={18} />
      </button>
    )
  }
  if (short) {
    return (
      <Button variant="secondary" size="sm" onClick={onClick} aria-pressed={user ? saved : undefined} className="w-full"
        aria-label={`${saved ? 'Saved in Watchlist' : 'Add to Watchlist'}: ${movie.title}`}>
        <Icon size={16} /> {saved ? 'Saved' : 'Watchlist'}
      </Button>
    )
  }
  return (
    <Button variant="secondary" size={size} onClick={onClick} aria-pressed={user ? saved : undefined}>
      <Icon size={18} /> {saved ? 'In My List' : 'Add to My List'}
    </Button>
  )
}
