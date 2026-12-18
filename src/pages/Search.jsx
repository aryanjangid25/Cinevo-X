import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LoaderCircle, Search as SearchIcon, SearchX, X } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'
import InfiniteMovieGrid from '../components/movie/InfiniteMovieGrid'
import useDebouncedValue from '../hooks/useDebouncedValue'
import useDocumentTitle from '../hooks/useDocumentTitle'

export default function Search() {
  useDocumentTitle('Search')
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const debounced = useDebouncedValue(text, 400).trim()
  const waiting = text.trim() !== debounced

  // Keep the URL shareable, but only after the user pauses typing.
  useEffect(() => {
    setParams(debounced ? { q: debounced } : {}, { replace: true })
  }, [debounced, setParams])

  return (
    <div className="container-page pt-24">
      <PageHeader title="Search" />
      <form role="search" onSubmit={(e) => e.preventDefault()} className="relative mb-8">
        <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-muted" size={20} />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} autoFocus maxLength={100}
          aria-label="Search movies" placeholder="Search by movie title"
          className="h-14 w-full rounded-full border border-line bg-surface pl-12 pr-14 text-lg placeholder:text-muted [&::-webkit-search-cancel-button]:hidden" />
        {waiting && <LoaderCircle size={20} className="absolute right-14 top-1/2 -translate-y-1/2 animate-spin text-muted" aria-label="Searching" />}
        {text && (
          <button type="button" onClick={() => setText('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-2 hover:bg-white/10"><X size={20} /></button>
        )}
      </form>

      {debounced ? (
        <InfiniteMovieGrid key={debounced} path="/movies/search" params={{ q: debounced }}
          summary={(n) => `${n.toLocaleString()} ${n === 1 ? 'result' : 'results'} for “${debounced}”`}
          empty={<EmptyState icon={SearchX} title="No matches"><p>We found nothing for “{debounced}”. Check the spelling or try another title.</p></EmptyState>} />
      ) : (
        <>
          <h2 className="mb-4 text-xl font-bold">Trending right now</h2>
          <InfiniteMovieGrid path="/movies/trending" />
        </>
      )}
    </div>
  )
}
