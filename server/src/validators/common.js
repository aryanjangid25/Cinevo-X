import { matchedData, param, query, validationResult } from 'express-validator'
import { HttpError } from '../utils/httpError.js'

// Place after a list of validation chains. Reports every failing field at once.
export function validate(req, _res, next) {
  const result = validationResult(req)
  if (result.isEmpty()) return next()
  const details = result.array({ onlyFirstError: true }).map((e) => ({ field: e.path, message: e.msg }))
  next(new HttpError(400, 'Validation failed.', { details }))
}

export const objectIdParam = (name = 'id') => param(name).isMongoId().withMessage('Must be a valid id.')
export const tmdbIdParam = (name = 'tmdbId') =>
  param(name).isInt({ min: 1, max: 999_999_999 }).withMessage('Must be a numeric TMDB id.').toInt()

export const paginationQuery = [
  query('page').optional().isInt({ min: 1, max: 10_000 }).withMessage('"page" must be a whole number from 1.').toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('"limit" must be a whole number from 1 to 50.').toInt(),
]

export const paginationOf = (req) => {
  const { page = 1, limit = 20 } = matchedData(req, { locations: ['query'] })
  return { page, limit, skip: (page - 1) * limit }
}

export const pageOf = (results, total, { page, limit }) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
  results,
})

export const bodyOf = (req) => matchedData(req, { locations: ['body'] })
export const queryOf = (req) => matchedData(req, { locations: ['query'] })
export const paramsOf = (req) => matchedData(req, { locations: ['params'] })

// "?a=1&a=2" parses to an array. None of our endpoints accept lists in the query string,
// and arrays would slip past single-value validators, so refuse them up front.
export function rejectRepeatedParams(req, _res, next) {
  const repeated = Object.entries(req.query).find(([, v]) => typeof v !== 'string')
  if (repeated) return next(new HttpError(400, `Query parameter "${repeated[0]}" must appear only once.`))
  next()
}
