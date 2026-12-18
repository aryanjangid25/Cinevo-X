import { Link } from 'react-router-dom'

export default function Logo() {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2 rounded-lg" aria-label="CineVerse home">
      <img src="/favicon.svg" alt="" className="size-9" />
      <span className="font-display text-xl font-extrabold tracking-tight">Cine<span className="text-amber">Verse</span></span>
    </Link>
  )
}
