import { Bookmark } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'
import Button from '../components/ui/Button'
import InfiniteMovieGrid from '../components/movie/InfiniteMovieGrid'
import { useMyList } from '../context/MyListContext'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { savedToMovie } from '../lib/movies'

const PARAMS = { limit: 24 }

// The list itself comes from MongoDB (newest first). Removing a movie with the check button hides it here
// at once, because the card follows the shared "saved" state.
export default function MyList() {
  useDocumentTitle('My List')
  const { has, ready } = useMyList()

  return (
    <div className="container-page pt-24">
      <PageHeader title="My List" subtitle="Saved to your account, available on any device." />
      <InfiniteMovieGrid path="/watchlist" params={PARAMS} map={savedToMovie} filter={(m) => !ready || has(m.id)}
        summary={(n) => `${n.toLocaleString()} ${n === 1 ? 'movie' : 'movies'} saved`}
        empty={(
          <EmptyState icon={Bookmark} title="Your list is empty">
            <p>Tap the plus button on any movie to save it here.</p>
            <Button to="/movies">Browse movies</Button>
          </EmptyState>
        )} />
    </div>
  )
}
