import { isTmdbConfigured } from '../config.js'
import { TtlCache } from '../utils/cache.js'
import { HttpError } from '../utils/httpError.js'

// The only module that talks to TMDB. Credentials are attached here, on the server,
// and never appear in any response sent to the browser.
export function createTmdbClient(config) {
  const { tmdb } = config
  const cache = new TtlCache()

  async function request(path, params) {
    if (!isTmdbConfigured(config)) {
      throw new HttpError(503, 'Movie data is unavailable: TMDB credentials are not configured on the server.')
    }

    const url = new URL(`${tmdb.baseUrl}${path}`)
    const query = { language: tmdb.language, ...params }
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }

    const headers = { Accept: 'application/json' }
    if (tmdb.readToken) headers.Authorization = `Bearer ${tmdb.readToken}`
    else url.searchParams.set('api_key', tmdb.apiKey)

    let response
    try {
      response = await fetch(url, { headers, signal: AbortSignal.timeout(tmdb.timeoutMs) })
    } catch (err) {
      if (err.name === 'TimeoutError') throw new HttpError(504, 'TMDB took too long to respond. Please try again.')
      console.error('TMDB request failed:', err.message)
      throw new HttpError(502, 'Could not reach the movie service. Please try again.')
    }

    if (response.ok) return response.json()

    if (response.status === 404) throw new HttpError(404, 'Not found.')
    if (response.status === 429) {
      throw new HttpError(503, 'The movie service is busy. Please try again shortly.', {
        retryAfter: Number(response.headers.get('retry-after')) || 5,
      })
    }
    if (response.status === 401 || response.status === 403) {
      console.error(`TMDB rejected our credentials (HTTP ${response.status}). Check TMDB_READ_ACCESS_TOKEN / TMDB_API_KEY.`)
      throw new HttpError(502, 'The movie service rejected this server’s credentials.')
    }
    console.error(`TMDB responded with HTTP ${response.status} for ${path}`)
    throw new HttpError(502, 'The movie service returned an unexpected error.')
  }

  // Cache key excludes credentials by construction: only path + params are used.
  const get = (path, params = {}, ttlMs = tmdb.cacheTtlMs) => {
    const key = `${path}?${new URLSearchParams(Object.entries(params).sort()).toString()}`
    return cache.wrap(key, ttlMs, () => request(path, params))
  }

  return { get, cache }
}
