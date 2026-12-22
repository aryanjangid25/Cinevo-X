import { Review, User, WatchHistory, Watchlist } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { escapeRegex } from '../utils/text.js'
import { hashPassword, setSessionCookie, verifyPassword } from '../services/auth.js'
import { bodyOf, pageOf, paginationOf, paramsOf, queryOf } from '../validators/common.js'

export const getMe = (req, res) => res.json(req.user)

// Only name, avatar and favourite genres are editable. E-mail changes need an e-mail verification flow, and role/status
// are never user-editable.
export async function updateMe(req, res) {
  const changes = bodyOf(req)
  if (!Object.keys(changes).length) throw new HttpError(400, 'Nothing to update. Send a name, an avatar or favourite genres.')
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
    User.find(filter).select('-favouriteGenres').sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit),
    User.countDocuments(filter),
  ])
  res.json(pageOf(results, total, paging))
}

// --- Admin: inspect and manage accounts ------------------------------------------------------------------------

// Account details plus a little of what the person does on CineVerse (counts only, never their list contents).
export async function getUser(req, res) {
  const { id } = paramsOf(req)
  const user = await User.findById(id).select('-favouriteGenres')
  if (!user) throw new HttpError(404, 'User not found.')
  const [watchlist, history, reviews, lastWatched] = await Promise.all([
    Watchlist.countDocuments({ user: id }),
    WatchHistory.countDocuments({ user: id }),
    Review.countDocuments({ user: id }),
    WatchHistory.findOne({ user: id }).sort({ lastWatchedAt: -1 }).select('lastWatchedAt'),
  ])
  res.json({ user, stats: { watchlist, history, reviews, lastWatchedAt: lastWatched?.lastWatchedAt ?? null } })
}

const activeAdminsExcept = (id) => User.countDocuments({ _id: { $ne: id }, role: 'admin', status: 'active' })

// Change someone's role or suspend/reactivate them. Safeguards, because a mistake here can lock everyone out:
//  - nobody can change their own role or status (ask another admin);
//  - the last active admin can never be demoted or suspended;
//  - promoting or demoting requires the acting admin's own password again;
//  - suspending also signs the person out everywhere, and stays signed out if they are reactivated later.
export const updateUser = (config) => async (req, res) => {
  const { id } = paramsOf(req)
  const { role, status, password } = bodyOf(req)
  if (role === undefined && status === undefined) throw new HttpError(400, 'Nothing to update. Send a role or a status.')
  if (String(id) === String(req.user._id)) throw new HttpError(409, 'You cannot change your own role or status. Ask another admin to do it.')

  const target = await User.findById(id).select('-favouriteGenres')
  if (!target) throw new HttpError(404, 'User not found.')
  const roleChanged = role !== undefined && role !== target.role
  const statusChanged = status !== undefined && status !== target.status
  if (!roleChanged && !statusChanged) return res.json({ user: target })

  if (roleChanged) {
    const actor = await User.findById(req.user._id).select('+passwordHash')
    if (!password || !actor?.passwordHash || !(await verifyPassword(password, actor.passwordHash, config))) {
      throw new HttpError(400, 'Validation failed.', { details: [{ field: 'password', message: 'Enter your own password to change a role.' }] })
    }
  }

  const losesAdmin = target.role === 'admin' && target.status === 'active'
    && ((roleChanged && role !== 'admin') || (statusChanged && status !== 'active'))
  if (losesAdmin && (await activeAdminsExcept(target._id)) === 0) {
    throw new HttpError(409, 'This is the last active admin, so their role or status cannot be changed.')
  }

  const before = { role: target.role, status: target.status, tokenVersion: target.tokenVersion }
  if (roleChanged) target.role = role
  if (statusChanged) {
    target.status = status
    if (status === 'suspended') target.tokenVersion += 1 // every existing session stops working now
  }
  await target.save()

  // Two admins acting at the same moment could both pass the check above; undo if that left no active admin.
  if (losesAdmin && (await User.countDocuments({ role: 'admin', status: 'active' })) === 0) {
    target.set(before)
    await target.save()
    throw new HttpError(409, 'That change would have left no active admin, so it was undone.')
  }
  res.json({ user: target })
}
