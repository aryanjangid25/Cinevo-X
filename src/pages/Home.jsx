import HeroBanner from '../components/movie/HeroBanner'
import MovieCarousel from '../components/movie/MovieCarousel'
import MoodPicker from '../components/movie/MoodPicker'
import MovieRow from '../components/movie/MovieRow'
import PersonalizedRows from '../components/movie/PersonalizedRows'
import SurpriseMe from '../components/movie/SurpriseMe'
import AvailableCard from '../components/movie/AvailableCard'
import { HeroSkeleton } from '../components/movie/MovieSkeletons'
import ErrorState from '../components/ui/ErrorState'
import { useAuth } from '../context/AuthContext'
import useApi from '../hooks/useApi'
import useDocumentTitle from '../hooks/useDocumentTitle'

const featuredToMovie = (m) => ({
  id: m.tmdbId,
  title: m.title,
  overview: m.overview ?? '',
  posterPath: m.posterPath ?? null,
  backdropPath: m.backdropPath ?? null,
  releaseDate: m.releaseDate ? String(m.releaseDate).slice(0, 10) : null,
  year: m.releaseYear ?? null,
  rating: m.rating ?? 0,
  voteCount: m.voteCount ?? 0,
  runtime: m.runtime ?? null,
  genres: (m.genres ?? []).map((g) => ({ id: g.tmdbId, name: g.name })),
})

// Genre rows are looked up by name in TMDB's own genre list (not hardcoded ids).
const GENRE_ROWS = ['Action', 'Comedy', 'Science Fiction', 'Drama', 'Horror']

// Movies that can be watched right now. Renders nothing until at least one movie has been published.
function AvailableRow() {
  const { data, error, loading, retry } = useApi('/available', { limit: 20 })
  if (!loading && !error && !data?.results.length) return null
  return <MovieCarousel title="Currently available to watch" movies={data?.results ?? []} loading={loading} error={error} onRetry={retry} seeAllTo="/available" Card={AvailableCard} />
}

export default function Home() {
  useDocumentTitle()
  const { user } = useAuth()
  const trending = useApi('/movies/trending')
  const genres = useApi('/movies/genres')
  const picked = useApi('/catalog/movies', { featured: true, sort: 'recent', limit: 5 }) // movies an admin featured

  // Featured movies come back in the catalogue's shape; the banner (like every movie component) expects TMDB's.
  const adminFeatured = (picked.data?.results ?? []).filter((m) => m.backdropPath).map(featuredToMovie)
  const trendingPicks = (trending.data?.results ?? []).filter((m) => m.backdropPath).slice(0, 5)
  const featured = adminFeatured.length > 0 ? adminFeatured : trendingPicks
  const genreRows = GENRE_ROWS
    .map((name) => genres.data?.genres.find((g) => g.name === name))
    .filter(Boolean)

  return (
    <>
      {trending.loading || picked.loading ? <HeroSkeleton />
        : adminFeatured.length > 0 ? <HeroBanner movies={featured} label="Featured" />
          : trending.error ? <div className="container-page pt-24"><ErrorState error={trending.error} title="Could not load featured movies" onRetry={trending.retry} /></div>
            : featured.length > 0 && <HeroBanner movies={featured} />}

      <div className="mt-8 space-y-10 sm:space-y-14">
        <SurpriseMe />
        {/* keyed by account so rows never show another person's data after switching accounts */}
        {user && <PersonalizedRows key={user.id} />}
        <AvailableRow />
        <MovieCarousel title="Trending this week" movies={trending.data?.results ?? []} loading={trending.loading}
          error={trending.error} onRetry={trending.retry} seeAllTo="/movies?list=trending" />
        <section aria-labelledby="mood-heading" className="container-page">
          <h2 id="mood-heading" className="mb-3 text-lg font-bold sm:text-2xl">Discover by Mood</h2>
          <MoodPicker />
        </section>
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
