import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Film, LoaderCircle, Search, X } from 'lucide-react'
import ListButton from './ListButton'
import Poster from './Poster'
import useApi from '../../hooks/useApi'
import useDebouncedValue from '../../hooks/useDebouncedValue'
import { formatYear } from '../../lib/format'

const SUGGESTIONS = 6

// The search box with a dropdown of the closest titles: open one, or save it to the Watchlist without leaving.
export default function SearchBar({ value, onChange, waiting }) {
  const [open, setOpen] = useState(false)
  const form = useRef(null)
  const input = useRef(null)
  const q = useDebouncedValue(value.trim(), 300)
  const typed = value.trim().length >= 2
  const { data } = useApi('/movies/discover', { q }, { enabled: open && typed && q.length >= 2 })
  // Never show the titles of an earlier query under newer text.
  const movies = open && typed && q === value.trim() ? (data?.results ?? []).slice(0, SUGGESTIONS) : []

  useEffect(() => {
    if (!open) return
    const outside = (e) => { if (!form.current.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const keys = (e) => {
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      input.current.focus()
      setOpen(false)
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && movies.length) {
      e.preventDefault()
      const links = [...form.current.querySelectorAll('[data-suggestion]')]
      const at = links.indexOf(document.activeElement)
      const next = at + (e.key === 'ArrowDown' ? 1 : -1)
      if (next < 0) input.current.focus()
      else links[Math.min(next, links.length - 1)].focus()
    }
  }

  return (
    <form ref={form} role="search" onSubmit={(e) => { e.preventDefault(); setOpen(false) }} onKeyDown={keys}
      onBlur={(e) => { if (e.relatedTarget && !form.current.contains(e.relatedTarget)) setOpen(false) }} className="relative mb-4">
      <Search className="pointer-events-none absolute left-4 top-7 -translate-y-1/2 text-muted" size={20} />
      <input ref={input} type="search" value={value} onChange={(e) => { onChange(e.target.value); setOpen(true) }} autoFocus maxLength={100}
        aria-label="Search movies" placeholder="Search by movie title" autoComplete="off" aria-controls="search-suggestions"
        className="h-14 w-full rounded-xl border border-line bg-surface pl-12 pr-24 text-base placeholder:text-muted focus:border-amber sm:text-lg [&::-webkit-search-cancel-button]:hidden" />
      {waiting && <LoaderCircle size={20} className="absolute right-14 top-7 -translate-y-1/2 animate-spin text-muted" aria-label="Searching" />}
      {value && <button type="button" onClick={() => { onChange(''); input.current.focus() }} aria-label="Clear search" className="absolute right-2 top-7 -translate-y-1/2 rounded-lg p-2.5 hover:bg-white/10"><X size={20} /></button>}
      <div id="search-suggestions">
        {movies.length > 0 && (
          <ul aria-label="Suggestions" className="absolute inset-x-0 top-full z-30 mt-2 max-h-[60vh] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-2xl shadow-black/70">
            {movies.map((movie) => (
              <li key={movie.id} className="flex items-center gap-2 rounded-lg pr-2 hover:bg-white/5 focus-within:bg-white/5">
                <Link to={`/movie/${movie.id}`} data-suggestion className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1.5">
                  <span className="aspect-[2/3] w-9 shrink-0 overflow-hidden rounded bg-raised" aria-hidden="true">{movie.posterPath ? <Poster movie={movie} sizes="36px" /> : <span className="grid h-full place-items-center"><Film size={16} className="text-amber" /></span>}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{movie.title}</span>
                    <span className="block text-xs text-muted">{formatYear(movie)}</span>
                  </span>
                </Link>
                <ListButton movie={movie} compact />
              </li>
            ))}
          </ul>
        )}
      </div>
    </form>
  )
}
