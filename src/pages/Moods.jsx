import { useSearchParams } from 'react-router-dom'
import MoodPicker from '../components/movie/MoodPicker'
import LoadMoreGrid from '../components/movie/LoadMoreGrid'
import PageHeader from '../components/ui/PageHeader'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { MOODS } from '../lib/moods'

export default function Moods() {
  const [params] = useSearchParams()
  const mood = MOODS.find((m) => m.id === params.get('mood')) ?? MOODS[0]
  useDocumentTitle(`${mood.label} movies`)

  return (
    <div className="container-page pb-10 pt-24">
      <PageHeader title="Discover by Mood" subtitle="Moods are discovery categories based on genres and themes. How a movie feels is up to you." />
      <MoodPicker active={mood.id} />
      <h2 className="mb-4 mt-10 text-lg font-bold sm:text-2xl">{mood.label} picks</h2>
      <LoadMoreGrid key={mood.id} path={`/movies/mood/${mood.id}`} errorTitle="Could not load these movies" emptyText="No movies found for this mood right now." />
    </div>
  )
}
