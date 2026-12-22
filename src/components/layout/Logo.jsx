import { Link } from 'react-router-dom'

export default function Logo() {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2 rounded-lg" aria-label="Cinevo-X home">
      <img src="/favicon.svg" alt="" className="size-8 sm:size-9" />
      <span className="font-display text-lg font-extrabold tracking-tight sm:text-xl">Cinevo<span className="text-amber">-X</span></span>
    </Link>
  )
}
