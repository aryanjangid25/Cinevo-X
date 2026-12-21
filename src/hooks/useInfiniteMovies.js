import { useCallback, useEffect, useState } from 'react'
import { api, buildPath, isAbort, withPage } from '../lib/api'

const EMPTY = { key: null, items: [], loadedPage: 0, totalPages: 1, total: 0, error: null, errorPage: 0 }

// Page-by-page loading for any paginated endpoint whose payload has `results` and `totalPages`
// (TMDB lists use `totalResults`, our own lists `total`). Changing path/params starts over from
// page 1; stale responses are aborted. `map` (keep it a stable, module-level function) converts each
// result to the movie shape the cards expect, e.g. saved entries from My List.
export default function useInfiniteMovies(path, params, { map } = {}) {
  const key = buildPath(path, params)
  const [wanted, setWanted] = useState({ key, page: 1 })
  const [attempt, setAttempt] = useState(0)
  const [data, setData] = useState(EMPTY)

  const page = wanted.key === key ? wanted.page : 1
  const fresh = data.key === key
  const loadedPage = fresh ? data.loadedPage : 0

  useEffect(() => {
    const controller = new AbortController()
    api(withPage(key, page), { signal: controller.signal }).then(
      (res) => setData((prev) => {
        const base = prev.key === key ? prev : { ...EMPTY, key }
        const seen = new Set(base.items.map((m) => m.id))
        const incoming = map ? res.results.map(map) : res.results
        return {
          ...base,
          items: [...base.items, ...incoming.filter((m) => !seen.has(m.id))],
          loadedPage: page,
          totalPages: res.totalPages,
          total: res.totalResults ?? res.total ?? 0,
          error: null,
        }
      }),
      (error) => {
        if (isAbort(error)) return
        setData((prev) => ({ ...(prev.key === key ? prev : { ...EMPTY, key }), error, errorPage: page }))
      },
    )
    return () => controller.abort()
  }, [key, page, attempt, map])

  const errored = fresh && data.error && data.errorPage === page
  const loading = !errored && loadedPage < page
  const hasMore = fresh && loadedPage > 0 && loadedPage < data.totalPages

  const loadMore = useCallback(() => {
    if (!loading && !errored && hasMore) setWanted({ key, page: loadedPage + 1 })
  }, [loading, errored, hasMore, key, loadedPage])

  // Drops an item the caller just deleted on the server, without refetching.
  const remove = useCallback((id) => {
    setData((prev) => (prev.key === key ? { ...prev, items: prev.items.filter((m) => m.id !== id), total: Math.max(0, prev.total - 1) } : prev))
  }, [key])

  const retry = useCallback(() => {
    setData((prev) => ({ ...prev, error: null }))
    setAttempt((n) => n + 1)
  }, [])

  return {
    items: fresh ? data.items : [],
    total: fresh ? data.total : 0,
    initialLoading: loading && loadedPage === 0,
    loadingMore: loading && loadedPage > 0,
    error: errored ? data.error : null,
    hasMore,
    loadMore,
    retry,
    remove,
  }
}
