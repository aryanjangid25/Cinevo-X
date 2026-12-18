import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

// v2 stores small movie snapshots (not just ids) so My List can render without
// re-fetching every title. The v1 key held ids of the Phase 1 fictional samples.
const KEY = 'cineverse:my-list:v2'
const MyListContext = createContext(null)

const snapshot = (m) => ({
  id: m.id, title: m.title, overview: m.overview ?? '', posterPath: m.posterPath ?? null, backdropPath: m.backdropPath ?? null,
  releaseDate: m.releaseDate ?? null, year: m.year ?? null, rating: m.rating ?? 0, voteCount: m.voteCount ?? 0, genres: m.genres ?? [],
})

// Local to this browser until a later phase adds accounts.
const load = () => {
  try {
    const value = JSON.parse(localStorage.getItem(KEY))
    return Array.isArray(value) ? value.filter((m) => Number.isInteger(m?.id) && typeof m?.title === 'string') : []
  } catch {
    return []
  }
}

export function MyListProvider({ children }) {
  const [items, setItems] = useState(load)

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(items)) } catch { /* storage unavailable */ }
  }, [items])

  const toggle = useCallback((movie) => setItems((list) => (
    list.some((m) => m.id === movie.id) ? list.filter((m) => m.id !== movie.id) : [snapshot(movie), ...list]
  )), [])

  const value = useMemo(() => ({ items, ids: items.map((m) => m.id), toggle }), [items, toggle])
  return <MyListContext value={value}>{children}</MyListContext>
}

// oxlint-disable-next-line react/only-export-components
export const useMyList = () => useContext(MyListContext)
