import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { recommendFor } from '../services/recommendations.js'

export function createRecommendationsRouter({ tmdb, config }) {
  const router = Router()
  router.use(requireAuth)
  // Personalised sections built from this user's list, history and ratings. Never cached by shared caches.
  router.get('/', async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    res.json(await recommendFor({ userId: req.user._id, tmdb, region: config.tmdb.region || undefined }))
  })
  return router
}
