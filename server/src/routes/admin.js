import { Router } from 'express'
import { query } from 'express-validator'
import * as c from '../controllers/adminController.js'
import { requireAdmin } from '../middleware/auth.js'
import { AVAILABILITY_STATUSES } from '../models/Movie.js'
import { paginationQuery, tmdbIdParam, validate } from '../validators/common.js'

// Dashboard data. Admin only, never cached (the numbers change with every upload, play and sign-up).
export function createAdminRouter({ storage, tmdb }) {
  const router = Router()
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.use(requireAdmin)

  router.get('/overview', c.overview(storage))
  router.get('/analytics', c.analytics)
  router.get(
    '/movies',
    [
      ...paginationQuery,
      query('q').optional().isString().trim().isLength({ min: 1, max: 100 }),
      query('availability').optional().isIn(AVAILABILITY_STATUSES),
      query('featured').optional().isBoolean().toBoolean(),
      query('sort').optional().isIn(['recent', 'title', 'plays', 'rating', 'newest']),
    ],
    validate,
    c.listMovies,
  )
  router.get('/tmdb/:tmdbId/images', tmdbIdParam(), validate, c.tmdbImages(tmdb))
  return router
}
