import { useSearchParams } from 'react-router-dom'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'
import InfiniteMovieGrid from '../components/movie/InfiniteMovieGrid'
import { Clapperboard } from 'lucide-react'
import GenreFilter from '../components/movie/GenreFilter'
import FilterSelect from '../components/movie/FilterSelect'
import Button from '../components/ui/Button'
import useApi from '../hooks/useApi'
import useDocumentTitle from '../hooks/useDocumentTitle'

const lists = {
  popular: 'Popular',
  trending: 'Trending',
  'top-rated': 'Top rated',
  upcoming: 'Upcoming',
}

export default function Movies() {
  useDocumentTitle('Movies')
  const [params, setParams] = useSearchParams()
  const { data } = useApi('/movies/genres')
  const genres = data?.genres ?? []

  const list = Object.hasOwn(lists, params.get('list')) ? params.get('list') : 'popular'
  const genreParam = /^\d+$/.test(params.get('genre') ?? '') ? params.get('genre') : ''
  const genre = genres.find((g) => String(g.id) === genreParam)

  // Year and sort use the discover endpoint, which has its own ordering, so they replace the list choice.
  const year = /^(19|20)\d\d$/.test(params.get('year') ?? '') ? params.get('year') : ''
  const sort = ['popularity', 'rating', 'newest'].includes(params.get('sort')) ? params.get('sort') : ''
  const discover = Boolean(year || sort)
  const thisYear = new Date().getFullYear()

  const set = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key === 'list') { next.delete('year'); next.delete('sort') }
    if ((key === 'year' || key === 'sort') && value) next.delete('list')
    setParams(next, { replace: true })
  }

  return (
    <div className="container-page pt-24">
      <PageHeader title="Movies" subtitle={`${discover ? 'Filtered movies' : `${lists[list]} movies`}${genre ? ` in ${genre.name}` : ''}${year ? ` from ${year}` : ''}`} />
      <div className="mb-8 space-y-4 rounded-xl border border-line bg-surface/50 p-3 sm:p-4">
        <GenreFilter genres={genres} value={genreParam} onChange={(v) => set('genre', v)} />
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[repeat(3,minmax(0,14rem))_auto]">
          <FilterSelect label="List" value={discover ? '' : list} onChange={(v) => set('list', v === 'popular' ? '' : v)}>
            {discover && <option value="" disabled>Custom filter</option>}
            {Object.entries(lists).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </FilterSelect>
          <FilterSelect label="Release year" value={year} onChange={(v) => set('year', v)}>
            <option value="">Any year</option>
            {Array.from({ length: thisYear - 1899 }, (_, i) => thisYear + 1 - i).map((y) => <option key={y}>{y}</option>)}
          </FilterSelect>
          <FilterSelect label="Sort by" value={sort} onChange={(v) => set('sort', v)}>
            <option value="">List order</option>
            <option value="popularity">Most popular</option>
            <option value="rating">Highest rated</option>
            <option value="newest">Newest</option>
          </FilterSelect>
          <Button variant="ghost" disabled={!(discover || genreParam || list !== 'popular')} className="disabled:opacity-40" onClick={() => setParams({}, { replace: true })}>Clear filters</Button>
        </div>
      </div>
      <InfiniteMovieGrid key={`${list}|${genreParam}|${year}|${sort}`} path={discover ? '/movies/discover' : `/movies/${list}`}
        params={discover ? { genre: genreParam, year, sort } : { genre: genreParam }}
        empty={<EmptyState icon={Clapperboard} title="No movies found"><p>Try a different genre, year or list.</p></EmptyState>} />
    </div>
  )
}
