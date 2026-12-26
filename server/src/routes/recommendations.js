import { Router } from 'express'
import { query } from 'express-validator'
import { requireAuth } from '../middleware/auth.js'
import { MAX_ROW_PAGES, trendingByGenre } from '../services/genreTrending.js'
import { recommendFor } from '../services/recommendations.js'
import { surpriseFor } from '../services/surprise.js'
import { queryOf, validate } from '../validators/common.js'

export function createRecommendationsRouter({ tmdb, config }) {
  const router = Router()
  router.use(requireAuth)
  // Personalised sections built from this user's list, history and ratings. Never cached by shared caches.
  // `?includeSaved=true` also allows titles already in My List. The user always comes from the session, never the request.
  router.get('/', query('includeSaved').optional().isBoolean().withMessage('Must be true or false.').toBoolean(true), validate, async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    const { includeSaved } = queryOf(req)
    res.json(await recommendFor({ user: req.user, tmdb, region: config.tmdb.region || undefined, includeSaved }))
  })
  // Suggestions for "Surprise me", based on several watched and saved films.
  router.get('/surprise', async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    res.json(await surpriseFor({ user: req.user, tmdb }))
  })
  router.get(
    '/trending-genres',
    query('genre').optional().isInt({ min: 1, max: 999_999 }).withMessage('Must be a genre id.').toInt(),
    query('page').optional().isInt({ min: 1, max: MAX_ROW_PAGES }).withMessage(`Must be from 1 to ${MAX_ROW_PAGES}.`).toInt(),
    validate,
    async (req, res) => {
      res.set('Cache-Control', 'private, no-store')
      const { genre, page } = queryOf(req)
      res.json(await trendingByGenre({ user: req.user, tmdb, region: config.tmdb.region || undefined, genre, page }))
    },
  )
  return router
}
