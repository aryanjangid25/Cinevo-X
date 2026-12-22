import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import MovieCarousel from './MovieCarousel'
import GenrePicker from './GenrePicker'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import { useAuth } from '../../context/AuthContext'
import { useMyList } from '../../context/MyListContext'
import useApi from '../../hooks/useApi'

const SUBTITLES = {
  activity: 'Based on what you watch, rate and save.',
  preferences: 'Based on your favourite genres. It gets sharper as you watch, rate and save.',
  trending: 'Popular this week. Tell us what you like to make this yours.',
}

// Signed-in only: the personalised rows from /api/recommendations, plus genre onboarding.
export default function MadeForYou({ historyRevision = 0 }) {
  const { user } = useAuth()
  const { revision } = useMyList()
  const [picking, setPicking] = useState(false)
  // Reload when My List, history or the favourite genres change here (watching and rating happen on other pages).
  const version = `${revision}:${historyRevision}:${(user.favouriteGenres ?? []).join('.')}`
  const { data, error, loading, retry } = useApi('/recommendations', undefined, { version })

  if (loading) return <MovieCarousel title="Made For You" loading />
  if (error) return <MovieCarousel title="Made For You" error={error} onRetry={retry} />

  const [main, ...more] = data.sections[0]?.id === 'made-for-you' ? data.sections : [null, ...data.sections]
  const chosen = user.favouriteGenres?.length > 0

  const editLabel = chosen ? 'Edit genres' : 'Choose genres'
  const edit = (
    <Button variant={chosen || data.basis === 'activity' ? 'ghost' : 'primary'} size="sm" className="shrink-0" aria-label={chosen ? 'Edit genres' : 'Choose favourite genres'} onClick={() => setPicking(true)}>
      <SlidersHorizontal size={15} aria-hidden="true" /> <span className="hidden sm:inline">{editLabel}</span>
    </Button>
  )

  return (
    <>
      {main ? <MovieCarousel title={main.title} subtitle={SUBTITLES[data.basis]} action={edit} movies={main.results} /> : (
        <div className="container-page flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">You have seen everything we found for you. Try other genres.</p>
          {edit}
        </div>
      )}
      {more.map((s) => <MovieCarousel key={s.id} title={s.title} movies={s.results} seeAllTo={`/movie/${s.seed.id}`} />)}
      <Modal open={picking} onClose={() => setPicking(false)} title="Your favourite genres">
        <GenrePicker onDone={() => setPicking(false)} />
      </Modal>
    </>
  )
}
