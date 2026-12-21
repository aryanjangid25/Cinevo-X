import { Router } from 'express'
import { param, query } from 'express-validator'
import * as c from '../controllers/storageController.js'
import { requireAdmin } from '../middleware/auth.js'
import { validate } from '../validators/common.js'

// Admin only: storage accounts, usage and connection tests. Responses never include credentials.
export function createStorageRouter({ storage }) {
  const router = Router()
  router.use(requireAdmin)
  router.get('/', query('live').optional().isBoolean().toBoolean(), validate, c.getStorage(storage))
  router.post('/:accountId/test', param('accountId').matches(/^[a-z0-9_-]{1,32}$/), validate, c.testAccount(storage))
  return router
}
