import { useAuth } from '../context/AuthContext'
import useApi from './useApi'

// The signed-in person's saved playback entry for a movie ({positionSeconds, durationSeconds, completed,
// lastWatchedAt, ...}), or null when they have never played it (or are signed out).
export default function useSavedProgress(tmdbId) {
  const { user } = useAuth()
  const { data, error, loading } = useApi(`/history/${tmdbId}`, undefined, { enabled: Boolean(user) })
  // A 404 simply means "never watched"; any other error is ignored too, since resuming is a convenience.
  return { entry: user && !error ? (data ?? null) : null, loading: Boolean(user) && loading }
}
