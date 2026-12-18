import { User } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { escapeRegex } from '../utils/text.js'
import { hashPassword, setSessionCookie, verifyPassword } from '../services/auth.js'
import { bodyOf, pageOf, paginationOf, queryOf } from '../validators/common.js'

export const getMe = (req, res) => res.json(req.user)

// Only name and avatar are editable. E-mail changes need an e-mail verification flow, and role/status
// are never user-editable.
export async function updateMe(req, res) {
  const changes = bodyOf(req)
  if (!Object.keys(changes).length) throw new HttpError(400, 'Nothing to update. Send a name or an avatar.')
  Object.assign(req.user, changes)
  await req.user.save()
  res.json({ user: req.user })
}

export const changePassword = (config) => async (req, res) => {
  const { currentPassword, newPassword } = bodyOf(req)
  const user = await User.findById(req.user._id).select('+passwordHash')
  if (!(await verifyPassword(currentPassword, user.passwordHash, config))) {
    throw new HttpError(400, 'Validation failed.', { details: [{ field: 'currentPassword', message: 'Current password is incorrect.' }] })
  }
  user.passwordHash = await hashPassword(newPassword, config)
  user.passwordChangedAt = new Date()
  user.tokenVersion += 1 // signs out every other device
  await user.save()
  setSessionCookie(res, user, config) // keep this device signed in with a token for the new version
  res.json({ user, message: 'Password changed. Other devices have been signed out.' })
}

export async function listUsers(req, res) {
  const { q, role, status } = queryOf(req)
  const filter = {}
  if (role) filter.role = role
  if (status) filter.status = status
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: 'i' }
    filter.$or = [{ name: rx }, { email: rx }]
  }
  const paging = paginationOf(req)
  const [results, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit),
    User.countDocuments(filter),
  ])
  res.json(pageOf(results, total, paging))
}
