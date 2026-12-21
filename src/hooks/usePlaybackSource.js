import { useCallback, useEffect, useState } from 'react'
import { api, isAbort } from '../lib/api'

// Asks the server for a temporary playback link. `renew()` gets a fresh one (the player calls it when the
// current link expires) without touching the loading/error state, so playback is not torn down.
export default function usePlaybackSource(tmdbId) {
  const [state, setState] = useState({ key: null, source: null, error: null })
  const [attempt, setAttempt] = useState(0)
  const key = `${tmdbId}#${attempt}`

  useEffect(() => {
    const controller = new AbortController()
    api(`/playback/${tmdbId}`, { signal: controller.signal }).then(
      (source) => setState({ key, source, error: null }),
      (error) => { if (!isAbort(error)) setState({ key, source: null, error }) },
    )
    return () => controller.abort()
  }, [tmdbId, key])

  const renew = useCallback(async () => {
    const source = await api(`/playback/${tmdbId}`)
    setState((s) => ({ ...s, source }))
    return source
  }, [tmdbId])

  const settled = state.key === key
  return {
    source: settled ? state.source : null,
    error: settled ? state.error : null,
    loading: !settled,
    renew,
    retry: () => setAttempt((n) => n + 1),
  }
}
