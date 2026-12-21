import { Router } from 'express'
import { query } from 'express-validator'
import * as c from '../controllers/availableController.js'
import { paginationQuery, tmdbIdParam, validate } from '../validators/common.js'

// Public: browsing what can be watched needs no account.
export function createAvailableRouter() {
  const router = Router()
  router.get(
    '/',
    [
      ...paginationQuery,
      query('q').optional().isString().trim().isLength({ min: 1, max: 100 }),
      query('genre').optional().isInt({ min: 1 }).toInt(),
      query('year').optional().isInt({ min: 1888, max: 2100 }).toInt(),
      query('sort').optional().isIn(['recent', 'rating', 'newest', 'title']),
    ],
    validate,
    c.listAvailable,
  )
  router.get('/ids', c.availableIds)
  router.get('/:tmdbId', tmdbIdParam(), validate, c.availableStatus)
  return router
}
