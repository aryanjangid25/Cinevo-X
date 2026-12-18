import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import ErrorState from '../components/ui/ErrorState'
import useApi from '../hooks/useApi'
import useDocumentTitle from '../hooks/useDocumentTitle'

// Deterministic colour per genre id, so every genre keeps the same look.
const tint = (id) => {
  const hue = (id * 47) % 360
  return `linear-gradient(135deg, hsl(${hue} 55% 22%), #15131d 70%, hsl(${(hue + 40) % 360} 80% 55% / .4))`
}

export default function Categories() {
  useDocumentTitle('Categories')
  const { data, error, loading, retry } = useApi('/movies/genres')

  return (
    <div className="container-page pt-24">
      <PageHeader title="Categories" subtitle="Pick a mood and dive in." />
      {error ? <ErrorState error={error} title="Could not load categories" onRetry={retry} /> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy={loading}>
          {loading
            ? Array.from({ length: 12 }, (_, i) => <li key={i} className="h-36 animate-pulse rounded-2xl bg-raised" />)
            : data.genres.map((genre) => (
              <li key={genre.id}>
                <Link to={`/movies?genre=${genre.id}`}
                  className="group flex h-36 items-end justify-between rounded-2xl p-5 ring-1 ring-white/10 transition hover:-translate-y-1 hover:ring-amber/70"
                  style={{ background: tint(genre.id) }}>
                  <span className="block font-display text-2xl font-extrabold">{genre.name}</span>
                  <ArrowRight className="transition group-hover:translate-x-1" />
                </Link>
              </li>
            ))}
        </ul>
      )}
    </div>
  )
}
