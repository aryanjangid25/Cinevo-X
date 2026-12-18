import { Category } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { slugify } from '../utils/text.js'
import { bodyOf, paramsOf } from '../validators/common.js'

export async function listCategories(req, res) {
  // Admins also see deactivated categories.
  const filter = req.user?.role === 'admin' ? {} : { isActive: true }
  res.json({ results: await Category.find(filter).sort({ sortOrder: 1, name: 1 }) })
}

export async function createCategory(req, res) {
  const data = bodyOf(req)
  data.slug ||= slugify(data.name)
  if (!data.slug) throw new HttpError(400, 'Could not build a URL slug from that name; provide one.')
  res.status(201).json(await Category.create(data))
}

export async function updateCategory(req, res) {
  const category = await Category.findById(paramsOf(req).id)
  if (!category) throw new HttpError(404, 'Category not found.')
  category.set(bodyOf(req))
  await category.save()
  res.json(category)
}

export async function deleteCategory(req, res) {
  const category = await Category.findById(paramsOf(req).id)
  if (!category) throw new HttpError(404, 'Category not found.')
  await category.deleteOne()
  res.status(204).end()
}
