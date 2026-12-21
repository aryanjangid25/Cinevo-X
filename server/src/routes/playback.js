import { Router } from 'express'
import * as c from '../controllers/playbackController.js'
import { requireAuth } from '../middleware/auth.js'
import { objectIdParam, tmdbIdParam, validate } from '../validators/common.js'

// Watching requires a signed-in, active account.
export function createPlaybackRouter({ storage, config }) {
  const router = Router()
  router.use(requireAuth)
  router.get('/:tmdbId', tmdbIdParam(), validate, c.getPlayback(storage, config))
  router.post('/:tmdbId/play', tmdbIdParam(), validate, c.recordPlay)
  router.get('/:tmdbId/subtitles/:subId', tmdbIdParam(), objectIdParam('subId'), validate, c.getSubtitle)
  return router
}
