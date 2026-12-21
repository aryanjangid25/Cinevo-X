import { useState } from 'react'
import { History as HistoryIcon, Trash2 } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import InfiniteMovieGrid from '../components/movie/InfiniteMovieGrid'
import { useToast } from '../context/ToastContext'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { api } from '../lib/api'
import { historyToMovie } from '../lib/movies'

const PARAMS = { limit: 24 }

export default function History() {
  useDocumentTitle('Watch history')
  const { notify } = useToast()
  const [confirmClear, setConfirmClear] = useState(false)
  const [version, setVersion] = useState(0) // changing it reloads the grid from scratch

  // Must throw on failure so the grid keeps the card.
  const removeOne = async (movie) => {
    try {
      await api(`/history/${movie.id}`, { method: 'DELETE' })
    } catch (err) {
      if (err.status === 404) return // already removed elsewhere: same outcome
      notify(err.message, { type: 'error' })
      throw err
    }
  }

  const clearAll = async () => {
    try {
      await api('/history', { method: 'DELETE' })
      setVersion((v) => v + 1)
      notify('Your watch history was cleared.')
    } catch (err) {
      notify(err.message, { type: 'error' })
    } finally {
      setConfirmClear(false)
    }
  }

  return (
    <div className="container-page pt-24">
      <PageHeader title="Watch history" subtitle="Movies you have played, most recent first." />
      <InfiniteMovieGrid key={version} path="/history" params={PARAMS} map={historyToMovie} onRemove={removeOne} removeLabel="Remove from history"
        summary={(n) => (
          <div className="flex items-center justify-between gap-4">
            <span>{n.toLocaleString()} {n === 1 ? 'title' : 'titles'}</span>
            <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}><Trash2 size={16} /> Clear history</Button>
          </div>
        )}
        empty={(
          <EmptyState icon={HistoryIcon} title="Nothing watched yet">
            <p>Movies you start playing will appear here, so you can pick up where you left off.</p>
            <Button to="/movies">Browse movies</Button>
          </EmptyState>
        )} />

      <Modal open={confirmClear} onClose={() => setConfirmClear(false)} title="Clear your watch history?">
        <p className="mb-5 text-muted">This removes every entry and your saved playback positions. It cannot be undone.</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={clearAll}><Trash2 size={18} /> Clear history</Button>
          <Button variant="ghost" onClick={() => setConfirmClear(false)}>Cancel</Button>
        </div>
      </Modal>
    </div>
  )
}
