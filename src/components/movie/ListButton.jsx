import { Check, Plus } from 'lucide-react'
import Button from '../ui/Button'
import { useMyList } from '../../context/MyListContext'

export default function ListButton({ movie, compact = false, size = 'md' }) {
  const { ids, toggle } = useMyList()
  const saved = ids.includes(movie.id)
  const Icon = saved ? Check : Plus
  const label = `${saved ? 'Remove' : 'Add'} ${movie.title} ${saved ? 'from' : 'to'} My List`

  if (compact) {
    return (
      <button type="button" onClick={() => toggle(movie)} aria-label={label} aria-pressed={saved} title={label}
        className={`grid size-9 place-items-center rounded-full backdrop-blur transition hover:scale-110 ${saved ? 'bg-amber text-ink' : 'bg-black/60 text-white'}`}>
        <Icon size={18} />
      </button>
    )
  }
  return (
    <Button variant="secondary" size={size} onClick={() => toggle(movie)} aria-pressed={saved}>
      <Icon size={18} /> {saved ? 'In My List' : 'Add to My List'}
    </Button>
  )
}
