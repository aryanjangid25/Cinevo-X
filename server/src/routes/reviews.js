import { Router } from 'express'
import { body } from 'express-validator'
import * as c from '../controllers/reviewController.js'
import { requireAuth } from '../middleware/auth.js'
import { cleanText } from '../utils/text.js'
import { objectIdParam, paginationQuery, tmdbIdParam, validate } from '../validators/common.js'

const rating = (chain) => chain.isInt({ min: 1, max: 5 }).withMessage('Rating must be a whole number from 1 to 5.').toInt()
const text = body('body').optional().isString().withMessage('Review must be text.').customSanitizer(cleanText).trim().isLength({ max: 2000 }).withMessage('Review must be 2000 characters or fewer.')

export function createReviewsRouter({ tmdb }) {
  const router = Router()
  router.get('/movie/:tmdbId', tmdbIdParam(), paginationQuery, validate, c.listMovieReviews) // public
  router.get('/me', requireAuth, paginationQuery, validate, c.listMyReviews)
  router.post(
    '/',
    requireAuth,
    body('tmdbId').isInt({ min: 1, max: 999_999_999 }).withMessage('Must be a numeric TMDB id.').toInt(),
    rating(body('rating')),
    text,
    validate,
    c.createReview(tmdb),
  )
  router.patch('/:id', requireAuth, objectIdParam(), rating(body('rating').optional()), text, validate, c.updateReview)
  router.delete('/:id', requireAuth, objectIdParam(), validate, c.deleteReview)
  return router
}
