import { Router } from 'express'
import { body, query } from 'express-validator'
import * as c from '../controllers/videoAssetController.js'
import { requireAdmin } from '../middleware/auth.js'
import { VERIFICATION_STATUSES, VIDEO_CONTENT_TYPES, VIDEO_QUALITIES } from '../models/VideoAsset.js'
import { objectIdParam, paginationQuery, validate } from '../validators/common.js'

const ACCOUNT_ID = /^[a-z0-9_-]{1,32}$/
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

// Technical facts about the file (also accepted when registering it).
const technical = [
  body('quality').optional().isIn(VIDEO_QUALITIES),
  body('durationSeconds').optional().isFloat({ min: 0.1 }).toFloat(),
  body('resolution').optional().isObject(),
  body('resolution.width').if(body('resolution').exists()).isInt({ min: 1, max: 16384 }).toInt(),
  body('resolution.height').if(body('resolution').exists()).isInt({ min: 1, max: 16384 }).toInt(),
  body('hasAudio').optional().isBoolean().toBoolean(),
]

// Lifecycle fields: only changeable after the video exists.
const lifecycle = [
  body('isActive').optional().isBoolean().toBoolean(),
  body('verificationStatus').optional().isIn(VERIFICATION_STATUSES),
  body('verificationNotes').optional().isString().trim().isLength({ max: 500 }),
]

// Admin only. These endpoints expose bucket names and object keys.
export function createVideoAssetsRouter() {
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
      body('fileName').isString().trim().isLength({ min: 1, max: 255 }),
      body('fileSize').isInt({ min: 0 }).toInt(),
      body('contentType').optional().isIn(VIDEO_CONTENT_TYPES),
      body('storage').isObject().withMessage('"storage" is required.'),
      body('storage.accountId').isString().matches(ACCOUNT_ID).withMessage('Use lowercase letters, numbers, - or _ (max 32).'),
      body('storage.bucket').isString().matches(BUCKET).withMessage('Not a valid S3 bucket name.'),
      body('storage.objectKey').isString().trim().isLength({ min: 1, max: 1024 }).custom((v) => !v.includes('..') && !v.startsWith('/')).withMessage('Invalid object key.'),
      body('storage.region').optional().isString().trim().isLength({ max: 30 }),
      ...technical,
    ],
    validate,
    c.createVideoAsset,
  )

  router.patch('/:id', objectIdParam(), technical, lifecycle, validate, c.updateVideoAsset)
  router.delete('/:id', objectIdParam(), validate, c.deleteVideoAsset)
  return router
}
