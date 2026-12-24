import { Router } from 'express'
import * as c from '../controllers/playbackController.js'
import { requireAuth } from '../middleware/auth.js'
import { limiter } from '../middleware/rateLimit.js'
import { objectIdParam, tmdbIdParam, validate } from '../validators/common.js'

// Watching requires a signed-in, active account.
export function createPlaybackRouter({ storage, config }) {
  const router = Router()
  router.use(requireAuth)
  // One counted play per viewer per film every 30 minutes, so analytics cannot be inflated by repeating the call.
  // Repeats still get 204: the player does not care.
  const countOnce = limiter({
    windowMs: 30 * 60_000, limit: 1, standardHeaders: false, skipFailedRequests: true,
    keyGenerator: (req) => `${req.user._id}:${Number(req.params.tmdbId)}`,
    handler: (_req, res) => res.status(204).end(),
  })
  router.get('/:tmdbId', tmdbIdParam(), validate, c.getPlayback(storage, config))
  router.post('/:tmdbId/play', tmdbIdParam(), validate, countOnce, c.recordPlay)
  router.get('/:tmdbId/subtitles/:subId', tmdbIdParam(), objectIdParam('subId'), validate, c.getSubtitle)
  return router
}
