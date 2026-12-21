import { Router } from 'express'
import { body } from 'express-validator'
import * as c from '../controllers/watchlistController.js'
import { requireAuth } from '../middleware/auth.js'
import { paginationQuery, tmdbIdParam, validate } from '../validators/common.js'

export function createWatchlistRouter({ tmdb }) {
  const router = Router()
  router.use(requireAuth)
  router.get('/', paginationQuery, validate, c.listWatchlist)
  router.get('/ids', c.listWatchlistIds)
  router.post('/', body('tmdbId').isInt({ min: 1, max: 999_999_999 }).withMessage('Must be a numeric TMDB id.').toInt(), validate, c.addToWatchlist(tmdb))
  router.post(
    '/import',
    body('tmdbIds').isArray({ min: 1, max: 50 }).withMessage('Send 1 to 50 TMDB ids.'),
    body('tmdbIds.*').isInt({ min: 1, max: 999_999_999 }).withMessage('Must be a numeric TMDB id.').toInt(),
    validate,
    c.importWatchlist(tmdb),
  )
  router.delete('/:tmdbId', tmdbIdParam(), validate, c.removeFromWatchlist)
  return router
}
