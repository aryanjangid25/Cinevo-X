import { Router } from 'express'
import { body, query } from 'express-validator'
import * as c from '../controllers/videoAssetController.js'
import { requireAdmin } from '../middleware/auth.js'
import { VERIFICATION_STATUSES, VIDEO_CONTENT_TYPES } from '../models/VideoAsset.js'
import { objectIdParam, paginationQuery, validate } from '../validators/common.js'

const ACCOUNT_ID = /^[a-z0-9_-]{1,32}$/
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

// Quality, duration, resolution and audio are results of verification (POST /:id/verify), never inputs.
const verificationOwned = ['quality', 'durationSeconds', 'resolution', 'hasAudio']
// A Drive link needs no file name or size: both are read from Drive itself.
const notDrive = (_value, { req }) => req.body?.storage?.accountId !== 'drive'
const forbidden = body(verificationOwned).custom((_v, { req }) => {
  const sent = verificationOwned.filter((f) => req.body?.[f] !== undefined)
  if (sent.length) throw new Error(`${sent.join(', ')} can only be set by verification (POST /api/video-assets/:id/verify).`)
  return true
})

// Lifecycle fields: only changeable after the video exists. A video cannot be declared "verified" by hand.
const lifecycle = [
  body('isActive').optional().isBoolean().toBoolean(),
  body('verificationStatus').optional().isIn(['pending', 'failed']).withMessage('Use POST /api/video-assets/:id/verify to verify a video; here you can only reset it to pending or failed.'),
  body('verificationNotes').optional().isString().trim().isLength({ max: 500 }),
]

const subtitleFields = [
  body('language').isString().trim().matches(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).withMessage('Use a language code such as en or pt-BR.'),
  body('label').isString().trim().isLength({ min: 1, max: 40 }).withMessage('Label must be 1-40 characters (e.g. English).'),
  body('format').isIn(['vtt', 'srt']).withMessage('Format must be vtt or srt.'),
  body('content').isString().isLength({ min: 1, max: 400_000 }).withMessage('Subtitle text is required (max about 300 KB).'),
]

// Admin only. These endpoints expose bucket names and object keys.
export function createVideoAssetsRouter({ storage }) {
  const router = Router()
  router.use(requireAdmin)

  router.get(
    '/',
    [
      ...paginationQuery,
      query('movie').optional().isMongoId(),
      query('status').optional().isIn(VERIFICATION_STATUSES),
      query('accountId').optional().matches(ACCOUNT_ID),
    ],
    validate,
    c.listVideoAssets,
  )
  router.get('/:id', objectIdParam(), validate, c.getVideoAsset)

  router.post(
    '/',
    [
      body('movie').isMongoId(),
      body('fileName').if(notDrive).isString().trim().isLength({ min: 1, max: 255 }),
      body('fileSize').if(notDrive).isInt({ min: 0 }).toInt(),
      body('contentType').optional().isIn(VIDEO_CONTENT_TYPES),
      body('storage').isObject().withMessage('"storage" is required.'),
      body('storage.accountId').isString().matches(ACCOUNT_ID).withMessage('Use lowercase letters, numbers, - or _ (max 32).'),
      body('storage.bucket').isString().matches(BUCKET).withMessage('Not a valid S3 bucket name.'),
      body('storage.objectKey').isString().trim().isLength({ min: 1, max: 1024 }).custom((v) => !v.includes('..') && !v.startsWith('/')).withMessage('Invalid object key.'),
      body('storage.region').optional().isString().trim().isLength({ max: 30 }),
      forbidden,
    ],
    validate,
    c.createVideoAsset(storage),
  )

  router.patch('/:id', objectIdParam(), forbidden, lifecycle, validate, c.updateVideoAsset)
  router.post('/:id/verify', objectIdParam(), body('allowNoAudio').optional().isBoolean().toBoolean(), validate, c.verifyVideo(storage))

  router.get('/:id/subtitles', objectIdParam(), validate, c.listSubtitles)
  router.post('/:id/subtitles', objectIdParam(), subtitleFields, validate, c.addSubtitle)
  router.delete('/:id/subtitles/:subId', objectIdParam(), objectIdParam('subId'), validate, c.deleteSubtitle)
  router.delete('/:id', objectIdParam(), query('metadataOnly').optional().isBoolean().toBoolean(), validate, c.deleteVideoAsset(storage))
  return router
}
