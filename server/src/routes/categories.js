import { Router } from 'express'
import { body } from 'express-validator'
import * as c from '../controllers/categoryController.js'
import { requireAdmin } from '../middleware/auth.js'
import { objectIdParam, validate } from '../validators/common.js'

const fields = (required) => {
  const opt = (chain) => (required ? chain : chain.optional())
  return [
    opt(body('name').isString().trim().isLength({ min: 2, max: 60 }).withMessage('Name must be 2-60 characters.')),
    body('slug').optional().isSlug().withMessage('Use lowercase letters, numbers and hyphens.'),
    body('tmdbGenreId').optional().isInt({ min: 1 }).toInt(),
    body('description').optional().isString().trim().isLength({ max: 300 }),
    body('sortOrder').optional().isInt({ min: -1000, max: 1000 }).toInt(),
    body('isActive').optional().isBoolean().toBoolean(),
  ]
}

export function createCategoriesRouter() {
  const router = Router()
  router.get('/', c.listCategories)
  router.post('/', requireAdmin, fields(true), validate, c.createCategory)
  router.patch('/:id', requireAdmin, objectIdParam(), fields(false), validate, c.updateCategory)
  router.delete('/:id', requireAdmin, objectIdParam(), validate, c.deleteCategory)
  return router
}
