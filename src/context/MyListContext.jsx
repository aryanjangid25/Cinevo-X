import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, isAbort } from '../lib/api'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'

// My List lives in MongoDB, per account. This context only mirrors *which movies are saved* (a set of TMDB ids)
// so every card can show the right button state; the list itself is loaded by the My List page.
const EMPTY = new Set()
const MyListContext = createContext(null)

// Before accounts existed, My List was kept in this browser (Phase 2-3). Those saves are copied into the
// account the first time someone signs in, then the old copy is removed.
const LEGACY_KEY = 'cineverse:my-list:v2'
const IMPORT_LIMIT = 50

function readLegacyIds() {
  try {
    const value = JSON.parse(localStorage.getItem(LEGACY_KEY))
    return Array.isArray(value) ? value.map((m) => m?.id).filter(Number.isInteger).slice(0, IMPORT_LIMIT) : []
  } catch {
    return []
  }
}

export function MyListProvider({ children }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const { notify } = useToast()
  const [loaded, setLoaded] = useState({ userId: null, ids: EMPTY })
  const pending = useRef(new Set()) // ids with a request in flight: ignore double clicks
  const latest = useRef(EMPTY)
  const [revision, setRevision] = useState(0) // bumps after each change the server accepted

  useEffect(() => {
    if (!userId) return undefined
    const controller = new AbortController()
    ;(async () => {
      const legacy = readLegacyIds()
      if (legacy.length) {
        try {
          const { added } = await api('/watchlist/import', { method: 'POST', body: { tmdbIds: legacy }, signal: controller.signal })
          try { localStorage.removeItem(LEGACY_KEY) } catch { /* storage unavailable */ }
          if (added) notify(`${added} saved ${added === 1 ? 'movie was' : 'movies were'} moved from this browser to your account.`)
        } catch (err) {
          if (isAbort(err)) return
          // Keep the old copy so the next visit tries again; the list itself still loads below.
        }
      }
      try {
        const { tmdbIds } = await api('/watchlist/ids', { signal: controller.signal })
        setLoaded({ userId, ids: new Set(tmdbIds) })
      } catch (err) {
        if (!isAbort(err)) setLoaded({ userId, ids: EMPTY }) // buttons still work; saved state just starts empty
      }
    })()
    return () => controller.abort()
  }, [userId, notify])

  // Another account's ids must never show for this one, even for a render.
  const ids = loaded.userId === userId ? loaded.ids : EMPTY
  useEffect(() => { latest.current = ids })

  const setSaved = useCallback((id, saved) => setLoaded((cur) => {
    if (cur.userId !== userId) return cur
    const next = new Set(cur.ids)
    if (saved) next.add(id)
    else next.delete(id)
    return { ...cur, ids: next }
  }), [userId])

  // Optimistic: the button flips at once and is rolled back (with a message) if the server refuses.
  const toggle = useCallback(async (movie) => {
    if (!userId || pending.current.has(movie.id)) return
    const wasSaved = latest.current.has(movie.id)
    pending.current.add(movie.id)
    setSaved(movie.id, !wasSaved)
    try {
      if (wasSaved) {
        try { await api(`/watchlist/${movie.id}`, { method: 'DELETE' }) } catch (err) { if (err.status !== 404) throw err } // already gone: same outcome
      } else {
        await api('/watchlist', { method: 'POST', body: { tmdbId: movie.id } })
      }
      setRevision((n) => n + 1)
      notify(wasSaved ? `Removed “${movie.title}” from My List.` : `Added “${movie.title}” to My List.`)
    } catch (err) {
      setSaved(movie.id, wasSaved)
      notify(err.status === 401 ? 'Your session has expired. Please sign in again.' : err.message, { type: 'error' })
    } finally {
      pending.current.delete(movie.id)
    }
  }, [userId, setSaved, notify])

  const value = useMemo(() => ({
    has: (id) => ids.has(id),
    count: ids.size,
    ready: loaded.userId === userId,
    toggle,
    revision,
  }), [ids, loaded.userId, userId, toggle, revision])
  return <MyListContext value={value}>{children}</MyListContext>
}

// oxlint-disable-next-line react/only-export-components
export const useMyList = () => useContext(MyListContext)
