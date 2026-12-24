import { useContext, useEffect, useState } from 'react'
import ApiCacheContext from '../context/ApiCacheContext'
import { api, buildPath, isAbort } from '../lib/api'

// Loads one endpoint. Status is derived from which request the stored result belongs to,
// so changing the path/params shows "loading" immediately without setState-in-effect.
// Changing `version` reloads the same request but keeps showing the previous answer until the new one arrives.
export default function useApi(path, params, { enabled = true, version = '' } = {}) {
  const key = buildPath(path, params)
  const [attempt, setAttempt] = useState(0)
  const requestId = `${key}#${attempt}#${version}`
  const [result, setResult] = useState({ id: null })
  const cache = useContext(ApiCacheContext)
  const cacheKey = key.replace(/([?&])v=\d+&?/, '$1') // `v` only forces a reload; the answer is for the same thing

  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    api(key, { signal: controller.signal }).then(
      (data) => { cache?.set(cacheKey, data); setResult({ id: requestId, data }) },
      (error) => { if (!isAbort(error)) setResult({ id: requestId, error }) },
    )
    return () => controller.abort()
  }, [key, requestId, enabled, cache, cacheKey])

  const settled = result.id === requestId
  const refreshing = !settled && version !== '' && result.data !== undefined && result.id?.startsWith(`${key}#${attempt}#`)
  // Not after "retry": that is someone asking for a reload, so it should look like one.
  const remembered = !settled && !refreshing && attempt === 0 ? cache?.get(cacheKey) : undefined
  return {
    data: settled || refreshing ? result.data : remembered,
    error: settled ? result.error : undefined,
    loading: !settled && !refreshing && remembered === undefined,
    refreshing: refreshing || remembered !== undefined,
    retry: () => setAttempt((n) => n + 1),
  }
}
