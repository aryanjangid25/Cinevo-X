import { useSearchParams } from 'react-router-dom'
import { Clapperboard, LayoutGrid } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'
import ErrorState from '../components/ui/ErrorState'
import GenreFilter from '../components/movie/GenreFilter'
import InfiniteMovieGrid from '../components/movie/InfiniteMovieGrid'
import useApi from '../hooks/useApi'
import useDocumentTitle from '../hooks/useDocumentTitle'

export default function Categories() {
  useDocumentTitle('Categories')
  const [params, setParams] = useSearchParams()
  const { data, error, loading, retry } = useApi('/movies/genres')
  const genres = data?.genres ?? []
  const selected = genres.find((g) => String(g.id) === params.get('genre'))

  return (
    <div className="container-page pt-24">
      <PageHeader title="Categories" subtitle="Choose a genre to see its movies." />
      {error ? <ErrorState error={error} title="Could not load categories" onRetry={retry} />
        : loading ? <div role="status" aria-label="Loading categories" className="h-24 animate-pulse rounded-xl bg-raised" />
          : (
            <>
              <GenreFilter genres={genres} value={selected ? String(selected.id) : ''} onChange={(v) => setParams(v ? { genre: v } : {}, { replace: true })} />
              <h2 className="mb-4 mt-8 text-xl font-bold sm:text-2xl">{selected ? `${selected.name} movies` : 'All popular movies'}</h2>
              {genres.length === 0
                ? <EmptyState icon={LayoutGrid} title="No categories yet"><p>Please check back later.</p></EmptyState>
                : <InfiniteMovieGrid key={selected?.id ?? 'all'} path="/movies/popular" params={{ genre: selected?.id ?? '' }}
                    empty={<EmptyState icon={Clapperboard} title="No movies in this genre"><p>Pick another genre above.</p></EmptyState>} />}
            </>
          )}
    </div>
  )
}
