import { Router } from 'express'
import { body, query } from 'express-validator'
import * as c from '../controllers/movieController.js'
import { requireAdmin } from '../middleware/auth.js'
import { AVAILABILITY_STATUSES } from '../models/Movie.js'
import { TMDB_IMAGE_PATH } from '../models/plugins.js'
import { objectIdParam, paginationQuery, tmdbIdParam, validate } from '../validators/common.js'

const tmdbId = body('tmdbId').isInt({ min: 1, max: 999_999_999 }).withMessage('Must be a numeric TMDB id.').toInt()

const fields = (required) => {
  const opt = (chain) => (required ? chain : chain.optional())
  return [
    opt(body('title').isString().trim().isLength({ min: 1, max: 300 }).withMessage('Title is required (max 300 characters).')),
    body('tagline').optional().isString().trim().isLength({ max: 500 }),
    body('overview').optional().isString().trim().isLength({ max: 5000 }).withMessage('Overview must be at most 5000 characters.'),
    body('credit').optional().isString().trim().isLength({ max: 500 }).withMessage('Credit must be at most 500 characters.'),
    body('posterPath').optional().isString().matches(TMDB_IMAGE_PATH).withMessage('Must be a TMDB image path such as /abc123.jpg'),
    body('backdropPath').optional().isString().matches(TMDB_IMAGE_PATH).withMessage('Must be a TMDB image path such as /abc123.jpg'),
    body('releaseDate').optional().isISO8601({ strict: true, strictSeparator: true }).withMessage('Use YYYY-MM-DD.'),
    body('releaseYear').optional().isInt({ min: 1888, max: 2100 }).toInt(),
    body('runtime').optional().isInt({ min: 1, max: 1000 }).toInt(),
    body('genres').optional().isArray({ max: 20 }).withMessage('At most 20 genres.'),
    body('genres.*.tmdbId').isInt({ min: 1 }).toInt(),
    body('genres.*.name').isString().trim().isLength({ min: 1, max: 60 }),
    body('rating').optional().isFloat({ min: 0, max: 10 }).toFloat(),
    body('voteCount').optional().isInt({ min: 0 }).toInt(),
    body('featured').optional().isBoolean().withMessage('Must be true or false.').toBoolean(),
  ]
}

export function createCatalogRouter({ tmdb }) {
  const router = Router()

  router.get(
    '/',
    [
      ...paginationQuery,
      query('q').optional().isString().trim().isLength({ min: 1, max: 100 }).withMessage('"q" must be 1-100 characters.'),
      query('genre').optional().isInt({ min: 1 }).toInt(),
      query('year').optional().isInt({ min: 1888, max: 2100 }).toInt(),
      query('availability').optional().isIn(AVAILABILITY_STATUSES),
      query('featured').optional().isBoolean().toBoolean(),
      query('sort').optional().isIn(['recent', 'newest', 'oldest', 'rating', 'title']),
    ],
    validate,
    c.listMovies,
  )

  router.get('/tmdb/:tmdbId', tmdbIdParam(), validate, c.getMovieByTmdbId)
  router.get('/:id', objectIdParam(), validate, c.getMovie)

  // --- admin only ---
  router.post('/import', requireAdmin, tmdbId, validate, c.importMovie(tmdb))
  router.post('/', requireAdmin, tmdbId, fields(true), validate, c.createMovie)
  router.patch('/:id', requireAdmin, objectIdParam(), fields(false), validate, c.updateMovie)
  router.patch('/:id/availability', requireAdmin, objectIdParam(), body('status').isIn(AVAILABILITY_STATUSES), validate, c.setAvailability)
  router.delete('/:id', requireAdmin, objectIdParam(), validate, c.deleteMovie)

  return router
}
