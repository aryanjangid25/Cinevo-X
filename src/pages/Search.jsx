import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LoaderCircle, Search as SearchIcon, SearchX, SlidersHorizontal, X } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'
import Button from '../components/ui/Button'
import InfiniteMovieGrid from '../components/movie/InfiniteMovieGrid'
import useApi from '../hooks/useApi'
import useDebouncedValue from '../hooks/useDebouncedValue'
import useDocumentTitle from '../hooks/useDocumentTitle'

const SORT_LABELS = { relevance: 'Best match', popularity: 'Most popular', rating: 'Highest rated', newest: 'Newest' }
const MIN_YEAR = 1900
const select = 'w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-cream'

export default function Search() {
  useDocumentTitle('Search')
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const debounced = useDebouncedValue(text, 400).trim()
  const waiting = text.trim() !== debounced
  const { data } = useApi('/movies/genres')
  const genres = data?.genres ?? []

  // Keep the URL shareable, but only after the user pauses typing. Only `q` is touched: filters stay.
  useEffect(() => {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      if (debounced) next.set('q', debounced)
      else next.delete('q')
      return next
    }, { replace: true })
  }, [debounced, setParams])

  // Filters live in the URL (so results can be shared/bookmarked) and are validated before use.
  const maxYear = new Date().getFullYear() + 1
  const genreParam = /^\d+$/.test(params.get('genre') ?? '') ? params.get('genre') : ''
  const yearNumber = Number(params.get('year'))
  const yearParam = /^\d{4}$/.test(params.get('year') ?? '') && yearNumber >= MIN_YEAR && yearNumber <= maxYear ? String(yearNumber) : ''
  // "Best match" only exists when there is text to match.
  const sortOptions = debounced ? ['relevance', 'popularity', 'rating', 'newest'] : ['popularity', 'rating', 'newest']
  const sortParam = sortOptions.includes(params.get('sort')) ? params.get('sort') : sortOptions[0]
  const sortChanged = sortParam !== sortOptions[0]

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const filtered = Boolean(genreParam || yearParam || sortChanged)
  const reset = () => {
    const next = new URLSearchParams()
    if (debounced) next.set('q', debounced)
    setParams(next, { replace: true })
  }

  const browsing = Boolean(debounced || filtered)
  const years = Array.from({ length: maxYear - MIN_YEAR + 1 }, (_, i) => maxYear - i)
  const genreName = genres.find((g) => String(g.id) === genreParam)?.name
  const refined = Boolean(debounced && (genreParam || sortParam !== 'relevance'))

  const describe = (n) => {
    const count = `${n.toLocaleString()} ${n === 1 ? 'result' : 'results'}`
    return debounced ? `${count} for “${debounced}”` : count
  }

  return (
    <div className="container-page pt-24">
      <PageHeader title="Search" />
      <form role="search" onSubmit={(e) => e.preventDefault()} className="relative mb-4">
        <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-muted" size={20} />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} autoFocus maxLength={100}
          aria-label="Search movies" placeholder="Search by movie title"
          className="h-14 w-full rounded-full border border-line bg-surface pl-12 pr-14 text-lg placeholder:text-muted [&::-webkit-search-cancel-button]:hidden" />
        {waiting && <LoaderCircle size={20} className="absolute right-14 top-1/2 -translate-y-1/2 animate-spin text-muted" aria-label="Searching" />}
        {text && (
          <button type="button" onClick={() => setText('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-2 hover:bg-white/10"><X size={20} /></button>
        )}
      </form>

      <div role="group" aria-label="Filters" className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end">
        <label className="text-sm text-muted">Genre
          <select value={genreParam} onChange={(e) => setFilter('genre', e.target.value)} className={`${select} mt-1`}>
            <option value="">All genres</option>
            {genres.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        <label className="text-sm text-muted">Release year
          <select value={yearParam} onChange={(e) => setFilter('year', e.target.value)} className={`${select} mt-1`}>
            <option value="">Any year</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label className="text-sm text-muted">Sort by
          <select value={sortParam} onChange={(e) => setFilter('sort', e.target.value === sortOptions[0] ? '' : e.target.value)} className={`${select} mt-1`}>
            {sortOptions.map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
          </select>
        </label>
        <Button variant="ghost" onClick={reset} disabled={!filtered} className="sm:mb-px"><SlidersHorizontal size={16} /> Reset filters</Button>
      </div>
      {refined && <p className="-mt-3 mb-5 text-xs text-muted">Genre and sorting apply to the 100 best matches for “{debounced}”.</p>}

      {browsing ? (
        <InfiniteMovieGrid key={`${debounced}|${genreParam}|${yearParam}|${sortParam}`} path="/movies/discover"
          params={{ q: debounced, genre: genreParam, year: yearParam, sort: sortChanged ? sortParam : '' }}
          summary={describe}
          empty={(
            <EmptyState icon={SearchX} title="No matches">
              <p>
                {debounced ? `We found nothing for “${debounced}”` : 'We found no movies'}
                {filtered ? ` with ${[genreName, yearParam].filter(Boolean).join(' · ') || 'these filters'}` : ''}.
                {' '}{filtered ? 'Try removing a filter or ' : 'Check the spelling or '}try another title.
              </p>
              {filtered && <Button variant="secondary" onClick={reset}>Reset filters</Button>}
            </EmptyState>
          )} />
      ) : (
        <>
          <h2 className="mb-4 text-xl font-bold">Trending right now</h2>
          <InfiniteMovieGrid path="/movies/trending" />
        </>
      )}
    </div>
  )
}
