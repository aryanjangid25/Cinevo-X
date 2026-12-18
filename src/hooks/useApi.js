import { useEffect, useState } from 'react'
import { api, buildPath, isAbort } from '../lib/api'

// Loads one endpoint. Status is derived from which request the stored result belongs to,
// so changing the path/params shows "loading" immediately without setState-in-effect.
export default function useApi(path, params, { enabled = true } = {}) {
  const key = buildPath(path, params)
  const [attempt, setAttempt] = useState(0)
  const requestId = `${key}#${attempt}`
  const [result, setResult] = useState({ id: null })

  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    api(key, { signal: controller.signal }).then(
      (data) => setResult({ id: requestId, data }),
      (error) => { if (!isAbort(error)) setResult({ id: requestId, error }) },
    )
    return () => controller.abort()
  }, [key, requestId, enabled])

  const settled = result.id === requestId
  return {
    data: settled ? result.data : undefined,
    error: settled ? result.error : undefined,
    loading: !settled,
    retry: () => setAttempt((n) => n + 1),
  }
}
