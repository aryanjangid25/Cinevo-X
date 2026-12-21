import { Router } from 'express'
import { body } from 'express-validator'
import * as c from '../controllers/uploadController.js'
import { requireAdmin } from '../middleware/auth.js'
import { VIDEO_EXTENSIONS } from '../storage/keys.js'
import { objectIdParam, paginationQuery, validate } from '../validators/common.js'

const ACCOUNT_ID = /^[a-z0-9_-]{1,32}$/
const extensionOk = (name) => Object.keys(VIDEO_EXTENSIONS).some((ext) => name.toLowerCase().endsWith(ext))

// Admin only. The browser uploads straight to S3 with short-lived signed URLs from here, so video bytes
// never pass through (or get stored on) this server.
export function createUploadsRouter({ storage }) {
  const router = Router()
  router.use(requireAdmin)

  router.get('/', paginationQuery, validate, c.listActiveUploads)
  router.post(
    '/',
    [
      body('movie').isMongoId().withMessage('Choose a movie.'),
      body('fileName').isString().trim().isLength({ min: 1, max: 255 }).custom(extensionOk).withMessage('Use a .mp4, .m4v, .webm, .mov or .mkv file.'),
      body('fileSize').isInt({ min: 1 }).withMessage('The file is empty.').toInt(),
      body('accountId').optional({ values: 'falsy' }).isString().matches(ACCOUNT_ID),
    ],
    validate,
    c.startUpload(storage),
  )
  router.get('/:id', objectIdParam(), validate, c.getUpload(storage))
  router.post(
    '/:id/parts',
    objectIdParam(),
    body('partNumbers').isArray({ min: 1, max: 50 }).withMessage('Request 1-50 parts at a time.'),
    body('partNumbers.*').isInt({ min: 1, max: 10_000 }).toInt(),
    validate,
    c.signParts(storage),
  )
  router.post('/:id/complete', objectIdParam(), validate, c.completeUpload(storage))
  router.post(
    '/:id/abort',
    objectIdParam(),
    body('reason').optional().isIn(['cancelled', 'failed']),
    body('message').optional().isString().trim().isLength({ max: 300 }),
    validate,
    c.abortUpload(storage),
  )
  return router
}
