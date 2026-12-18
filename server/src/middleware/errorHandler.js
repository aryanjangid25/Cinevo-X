import { HttpError } from '../utils/httpError.js'

export const notFound = (_req, _res, next) => next(new HttpError(404, 'Route not found.'))

const body = (status, message, details) => ({ error: { status, message, ...(details ? { details } : {}) } })

// Express identifies error middleware by its 4-argument signature.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    if (err.retryAfter) res.set('Retry-After', String(err.retryAfter))
    return res.status(err.status).json(body(err.status, err.message, err.details))
  }

  // --- Mongoose / MongoDB ---
  if (err.name === 'ValidationError' && err.errors) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }))
    return res.status(400).json(body(400, 'Validation failed.', details))
  }
  if (err.name === 'CastError') return res.status(400).json(body(400, `Invalid value for "${err.path}".`))
  if (err.code === 11000) {
    const fields = Object.keys(err.keyPattern ?? {})
    return res.status(409).json(body(409, `That ${fields.join(', ') || 'record'} already exists.`))
  }
  if (err.name === 'MongoServerSelectionError' || err.name === 'MongoNetworkError') {
    console.error('Database unreachable:', err.message)
    return res.status(503).json(body(503, 'The database is temporarily unavailable.'))
  }

  // Malformed JSON, oversized bodies, etc. from Express/body parsers.
  if (err.status && err.status < 500) {
    const message = err.status === 413 ? 'Request body is too large.' : 'Bad request.'
    return res.status(err.status).json(body(err.status, message))
  }

  console.error(err)
  res.status(500).json(body(500, 'Something went wrong on our side.'))
}
