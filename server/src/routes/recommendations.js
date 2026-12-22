import { Router } from 'express'
import { query } from 'express-validator'
import { requireAuth } from '../middleware/auth.js'
import { recommendFor } from '../services/recommendations.js'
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
  return router
}
