import { useCallback, useEffect, useState } from 'react'
import { api, buildPath, isAbort, withPage } from '../lib/api'

const EMPTY = { key: null, items: [], loadedPage: 0, totalPages: 1, total: 0, error: null, errorPage: 0 }

// Page-by-page loading for any paginated movie endpoint. Changing path/params
// starts over from page 1; stale responses are aborted.
export default function useInfiniteMovies(path, params) {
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
        return {
          ...base,
          items: [...base.items, ...res.results.filter((m) => !seen.has(m.id))],
          loadedPage: page,
          totalPages: res.totalPages,
          total: res.totalResults,
          error: null,
        }
      }),
      (error) => {
        if (isAbort(error)) return
        setData((prev) => ({ ...(prev.key === key ? prev : { ...EMPTY, key }), error, errorPage: page }))
      },
    )
    return () => controller.abort()
  }, [key, page, attempt])

  const errored = fresh && data.error && data.errorPage === page
  const loading = !errored && loadedPage < page
  const hasMore = fresh && loadedPage > 0 && loadedPage < data.totalPages

  const loadMore = useCallback(() => {
    if (!loading && !errored && hasMore) setWanted({ key, page: loadedPage + 1 })
  }, [loading, errored, hasMore, key, loadedPage])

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
  }
}
