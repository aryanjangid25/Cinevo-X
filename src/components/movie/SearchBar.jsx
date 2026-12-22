import { LoaderCircle, Search, X } from 'lucide-react'

export default function SearchBar({ value, onChange, waiting }) {
  return (
    <form role="search" onSubmit={(e) => e.preventDefault()} className="relative mb-4">
      <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" size={20} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} autoFocus maxLength={100}
        aria-label="Search movies" placeholder="Search by movie title"
        className="h-14 w-full rounded-xl border border-line bg-surface pl-12 pr-24 text-base placeholder:text-muted focus:border-amber sm:text-lg [&::-webkit-search-cancel-button]:hidden" />
      {waiting && <LoaderCircle size={20} className="absolute right-14 top-1/2 -translate-y-1/2 animate-spin text-muted" aria-label="Searching" />}
      {value && <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2.5 hover:bg-white/10"><X size={20} /></button>}
    </form>
  )
}
