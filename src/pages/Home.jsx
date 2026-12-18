import HeroBanner from '../components/movie/HeroBanner'
import MovieCarousel from '../components/movie/MovieCarousel'
import MovieRow from '../components/movie/MovieRow'
import { HeroSkeleton } from '../components/movie/MovieSkeletons'
import ErrorState from '../components/ui/ErrorState'
import useApi from '../hooks/useApi'
import useDocumentTitle from '../hooks/useDocumentTitle'

// Genre rows are looked up by name in TMDB's own genre list (not hardcoded ids).
const GENRE_ROWS = ['Action', 'Comedy', 'Science Fiction', 'Drama', 'Horror']

export default function Home() {
  useDocumentTitle()
  const trending = useApi('/movies/trending')
  const genres = useApi('/movies/genres')

  const featured = (trending.data?.results ?? []).filter((m) => m.backdropPath).slice(0, 5)
  const genreRows = GENRE_ROWS
    .map((name) => genres.data?.genres.find((g) => g.name === name))
    .filter(Boolean)

  return (
    <>
      {trending.loading ? <HeroSkeleton />
        : trending.error ? <div className="container-page pt-24"><ErrorState error={trending.error} title="Could not load featured movies" onRetry={trending.retry} /></div>
          : featured.length > 0 && <HeroBanner movies={featured} />}

      <div className="mt-4 space-y-10">
        <MovieCarousel title="Trending this week" movies={trending.data?.results ?? []} loading={trending.loading}
          error={trending.error} onRetry={trending.retry} seeAllTo="/movies?list=trending" />
        <MovieRow lazy title="Popular" path="/movies/popular" seeAllTo="/movies?list=popular" />
        <MovieRow lazy title="Top rated" path="/movies/top-rated" seeAllTo="/movies?list=top-rated" />
        <MovieRow lazy title="Upcoming" path="/movies/upcoming" seeAllTo="/movies?list=upcoming" />
        {genreRows.map((g) => (
          <MovieRow key={g.id} lazy title={g.name} path="/movies/popular" params={{ genre: g.id }} seeAllTo={`/movies?genre=${g.id}`} />
        ))}
      </div>
    </>
  )
}
