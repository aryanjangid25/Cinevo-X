import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, isAbort } from '../lib/api'

// Which TMDB movies can be watched right now (verified, approved, active). Loaded once from the public
// /api/available/ids endpoint so every movie card anywhere in the app can show an "Available" badge.
const EMPTY = new Set()
const AvailabilityContext = createContext({ isAvailable: () => false, refresh: () => {} })
const REFRESH_AFTER_MS = 60_000

export function AvailabilityProvider({ children }) {
  const [ids, setIds] = useState(EMPTY)
  const loadedAt = useRef(0)

  const refresh = useCallback((signal) => {
    loadedAt.current = Date.now()
    return api('/available/ids', { signal }).then(
      ({ ids: list }) => setIds(new Set(list)),
      (err) => { if (!isAbort(err)) loadedAt.current = 0 }, // a badge is a nicety: stay quiet and retry later
    )
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    refresh(controller.signal)
    // Coming back to the tab after a while: pick up newly published movies.
    const onVisible = () => { if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > REFRESH_AFTER_MS) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { controller.abort(); document.removeEventListener('visibilitychange', onVisible) }
  }, [refresh])

  const value = useMemo(() => ({ isAvailable: (id) => ids.has(id), refresh }), [ids, refresh])
  return <AvailabilityContext.Provider value={value}>{children}</AvailabilityContext.Provider>
}

export const useAvailability = () => useContext(AvailabilityContext)
