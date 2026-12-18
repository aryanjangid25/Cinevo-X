import { isDbReady } from '../db/connect.js'
import { HttpError } from '../utils/httpError.js'

// Keeps TMDB-only routes working even when MongoDB is not configured or is down.
export const requireDb = (_req, _res, next) =>
  isDbReady() ? next() : next(new HttpError(503, 'The database is not available right now.'))
