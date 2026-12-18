// Thin client for the CineVerse backend. The browser never talks to TMDB for data and
// never sees TMDB credentials - everything goes through /api on our own server.
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  // `fieldErrors` maps form field names to messages when the server rejected specific fields.
  constructor(message, status = 0, fieldErrors = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

export function buildPath(path, params = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value))
  }
  const qs = query.toString()
  return qs ? `${path}?${qs}` : path
}

export const withPage = (path, page) => `${path}${path.includes('?') ? '&' : '?'}page=${page}`

// `path` is relative to /api, e.g. "/movies/popular?page=2". Pass `body` (any JSON-serialisable value)
// with a `method` for writes. The session lives in an httpOnly cookie that the browser attaches itself
// (`credentials: 'include'`), so no token is ever handled by JavaScript.
export async function api(path, { signal, method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let response
  try {
    response = await fetch(`${BASE}/api${path}`, {
      signal, method, headers, credentials: 'include', body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new ApiError('We could not reach the server. Check your connection and try again.')
  }

  let payload = null
  try { payload = await response.json() } catch { /* empty (204) or non-JSON error page */ }

  if (!response.ok) {
    const details = Array.isArray(payload?.error?.details) ? payload.error.details : []
    const fieldErrors = Object.fromEntries(details.filter((d) => d?.field).map((d) => [d.field, d.message]))
    throw new ApiError(payload?.error?.message ?? 'Something went wrong. Please try again.', response.status, fieldErrors)
  }
  if (response.status === 204) return null
  if (payload === null) throw new ApiError('The server sent an unreadable response.', response.status)
  return payload
}

export const isAbort = (err) => err?.name === 'AbortError'
