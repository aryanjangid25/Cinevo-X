import { Bookmark } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'
import Button from '../components/ui/Button'
import MovieGrid from '../components/movie/MovieGrid'
import { useMyList } from '../context/MyListContext'
import useDocumentTitle from '../hooks/useDocumentTitle'

export default function MyList() {
  useDocumentTitle('My List')
  const { items } = useMyList()

  return (
    <div className="container-page pt-24">
      <PageHeader title="My List" subtitle="Saved in this browser." />
      {items.length ? <MovieGrid movies={items} /> : (
        <EmptyState icon={Bookmark} title="Your list is empty">
          <p>Tap the plus button on any movie to save it here.</p>
          <Button to="/movies">Browse movies</Button>
        </EmptyState>
      )}
    </div>
  )
}
