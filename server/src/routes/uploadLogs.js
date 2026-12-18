import { Router } from 'express'
import { query } from 'express-validator'
import { listUploadLogs } from '../controllers/uploadLogController.js'
import { requireAdmin } from '../middleware/auth.js'
import { UPLOAD_ACTIONS, UPLOAD_STATUSES } from '../models/UploadLog.js'
import { paginationQuery, validate } from '../validators/common.js'

export function createUploadLogsRouter() {
  const router = Router()
  router.get(
    '/',
    requireAdmin,
    [
      ...paginationQuery,
      query('status').optional().isIn(UPLOAD_STATUSES),
      query('action').optional().isIn(UPLOAD_ACTIONS),
      query('accountId').optional().matches(/^[a-z0-9_-]{1,32}$/),
      query('movie').optional().isMongoId(),
    ],
    validate,
    listUploadLogs,
  )
  return router
}
