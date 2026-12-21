import { Router } from 'express'
import { body, query } from 'express-validator'
import * as c from '../controllers/userController.js'
import { requireAdmin, requireAuth } from '../middleware/auth.js'
import { USER_ROLES, USER_STATUSES } from '../models/User.js'
import { changePasswordRules, profileRules } from '../validators/auth.js'
import { objectIdParam, paginationQuery, validate } from '../validators/common.js'

export function createUsersRouter({ config }) {
  const router = Router()
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.get('/me', requireAuth, c.getMe)
  router.patch('/me', requireAuth, profileRules, validate, c.updateMe)
  router.post('/me/password', requireAuth, changePasswordRules, validate, c.changePassword(config))
  router.get(
    '/',
    requireAdmin,
    [
      ...paginationQuery,
      query('q').optional().isString().trim().isLength({ min: 1, max: 100 }),
      query('role').optional().isIn(USER_ROLES),
      query('status').optional().isIn(USER_STATUSES),
    ],
    validate,
    c.listUsers,
  )
  router.get('/:id', requireAdmin, objectIdParam(), validate, c.getUser)
  router.patch(
    '/:id',
    requireAdmin,
    objectIdParam(),
    [
      body('role').optional().isIn(USER_ROLES),
      body('status').optional().isIn(USER_STATUSES),
      body('password').optional().isString().isLength({ max: 200 }),
    ],
    validate,
    c.updateUser(config),
  )
  return router
}
