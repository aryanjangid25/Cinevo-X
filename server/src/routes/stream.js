import { Router } from 'express'
import { objectIdParam, validate } from '../validators/common.js'
import { streamVideo } from '../controllers/streamController.js'

// Authorised by the short-lived token in the query string (issued by GET /api/playback/:tmdbId).
export function createStreamRouter({ storage, config }) {
  const router = Router()
  router.get('/:id', objectIdParam(), validate, streamVideo(storage, config))
  router.head('/:id', objectIdParam(), validate, streamVideo(storage, config))
  return router
}
