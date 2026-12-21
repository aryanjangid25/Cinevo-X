import { useCallback, useEffect, useState } from 'react'
import { api, isAbort } from '../lib/api'

const PAGE_SIZE = 10
const EMPTY = { key: null, items: [], page: 0, totalPages: 1, total: 0, summary: { average: null, count: 0 }, mine: null, error: null }

// Reviews of one movie: the public list (paged), the average, and the signed-in person's own review.
// `userId` is part of the key because the server tailors `mine` to the caller.
export default function useReviews(tmdbId, userId) {
  const key = `${tmdbId}:${userId ?? 'guest'}`
  const [state, setState] = useState(EMPTY)
  const [loadingMore, setLoadingMore] = useState(false)

  // Loads page 1. Never rejects: a failure is kept in `error` (existing data stays on screen).
  const load = useCallback(async (signal) => {
    try {
      const res = await api(`/reviews/movie/${tmdbId}?limit=${PAGE_SIZE}`, { signal })
      setState({ key, items: res.results, page: res.page, totalPages: res.totalPages, total: res.total, summary: res.summary, mine: res.mine, error: null })
    } catch (error) {
      if (!isAbort(error)) setState((prev) => ({ ...(prev.key === key ? prev : EMPTY), key, error }))
    }
  }, [tmdbId, key])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const fresh = state.key === key
  const loadMore = useCallback(async () => {
    setLoadingMore(true)
    try {
      const res = await api(`/reviews/movie/${tmdbId}?limit=${PAGE_SIZE}&page=${state.page + 1}`)
      setState((prev) => {
        if (prev.key !== key) return prev
        const seen = new Set(prev.items.map((r) => r.id))
        return { ...prev, page: res.page, totalPages: res.totalPages, items: [...prev.items, ...res.results.filter((r) => !seen.has(r.id))] }
      })
    } finally {
      setLoadingMore(false)
    }
  }, [tmdbId, key, state.page])

  return {
    ...(fresh ? state : EMPTY),
    loading: !fresh,
    hasMore: fresh && state.page < state.totalPages,
    loadingMore,
    loadMore,
    refresh: () => load(), // after a change: reload from page 1 so averages and order are right; resolves when done
  }
}
