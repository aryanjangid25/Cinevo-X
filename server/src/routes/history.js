import { Router } from 'express'
import { body, query } from 'express-validator'
import * as c from '../controllers/historyController.js'
import { requireAuth } from '../middleware/auth.js'
import { paginationQuery, tmdbIdParam, validate } from '../validators/common.js'

export function createHistoryRouter({ tmdb }) {
  const router = Router()
  router.use(requireAuth)
  router.get('/', [...paginationQuery, query('inProgress').optional().isBoolean().toBoolean()], validate, c.listHistory)
  router.delete('/', c.clearHistory)
  router.get('/:tmdbId', tmdbIdParam(), validate, c.getProgress)
  router.put(
    '/:tmdbId',
    tmdbIdParam(),
    body('durationSeconds').isFloat({ min: 1, max: 86_400 }).withMessage('Duration must be 1 to 86400 seconds.').toFloat(),
    body('positionSeconds')
      .isFloat({ min: 0 })
      .withMessage('Position must be 0 or more.')
      .toFloat()
      .custom((value, { req }) => value <= Number(req.body.durationSeconds))
      .withMessage('Position cannot be greater than the duration.'),
    validate,
    c.saveProgress(tmdb),
  )
  router.delete('/:tmdbId', tmdbIdParam(), validate, c.removeHistoryEntry)
  return router
}
