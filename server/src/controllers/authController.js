import { User } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import {
  clearSessionCookie, createResetToken, hashPassword, setDeviceCookie, setSessionCookie, sha256, verifyPassword,
} from '../services/auth.js'
import { bodyOf } from '../validators/common.js'
import { signOutSockets } from '../realtime/social.js'

const BAD_CREDENTIALS = 'Incorrect email or password.'
const BAD_RESET_LINK = 'This reset link is invalid or has expired.'

export const register = (config) => async (req, res) => {
  const { name, email, password } = bodyOf(req)
  if (await User.exists({ email })) throw new HttpError(409, 'An account with that email already exists.')
  // Role, status and every other field are fixed here, never taken from the request body.
  const user = await User.create({ name, email, passwordHash: await hashPassword(password, config), lastLoginAt: new Date() })
  setSessionCookie(res, user, config)
  setDeviceCookie(res, email, config)
  res.status(201).json({ user })
}

export const login = (config) => async (req, res) => {
  const { email, password } = bodyOf(req)
  const user = await User.findOne({ email }).select('+passwordHash')
  const valid = await verifyPassword(password, user?.passwordHash, config)
  if (!user || !valid) throw new HttpError(401, BAD_CREDENTIALS) // same answer for "no such user" and "wrong password"
  if (user.status !== 'active') throw new HttpError(403, 'This account has been suspended.')
  user.lastLoginAt = new Date()
  await User.updateOne({ _id: user._id }, { lastLoginAt: user.lastLoginAt })
  setSessionCookie(res, user, config)
  setDeviceCookie(res, email, config)
  res.json({ user })
}

export const logout = (config) => async (req, res) => {
  clearSessionCookie(res, config)
  if (req.user) {
    const { jti, exp } = req.session
    if (jti) {
      // Revoke this session only; other devices stay signed in. Entries are dropped once the token has expired anyway.
      await User.updateOne({ _id: req.user._id }, { $pull: { revokedSessions: { expiresAt: { $lt: new Date() } } } })
      await User.updateOne({ _id: req.user._id }, { $push: { revokedSessions: { jti, expiresAt: new Date(exp * 1000) } } })
    } else {
      // A token from before sessions had names cannot be singled out, so end them all.
      await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } })
    }
    await signOutSockets(req.user._id) // devices that are still signed in reconnect by themselves
  }
  res.status(204).end()
}

// Signed-out visitors get { user: null } (not 401) so the app can check the session on load quietly.
export const session = (req, res) => res.json({ user: req.user ?? null })

// Always answers the same way so the endpoint cannot be used to discover which e-mails have accounts.
// The token is created and e-mailed after the response is sent.
export const forgotPassword = ({ config, mailer }) => (req, res) => {
  const { email } = bodyOf(req)
  // Same answer for every address, so this reveals nothing about who has an account.
  if (config.isProduction && mailer.configured === false) {
    throw new HttpError(503, 'Password reset by e-mail is not set up on this site yet. Please contact the site owner.')
  }
  res.json({ message: 'If an account exists for that email, a reset link is on its way.' })
  void (async () => {
    const user = await User.findOne({ email, status: 'active' })
    if (!user) return
    const { token, hash, expiresAt } = createResetToken(config)
    await User.updateOne({ _id: user._id }, { passwordResetTokenHash: hash, passwordResetExpiresAt: expiresAt })
    await mailer.sendPasswordReset({
      to: user.email,
      name: user.name,
      link: `${config.appUrl}/reset-password?token=${token}`,
      minutes: config.auth.resetTokenMinutes,
    })
  })().catch((err) => console.error('Password reset e-mail failed:', err.message))
}

export const resetPassword = (config) => async (req, res) => {
  const { token, password } = bodyOf(req)
  const user = await User.findOne({ passwordResetTokenHash: sha256(token), passwordResetExpiresAt: { $gt: new Date() } })
  if (!user) throw new HttpError(400, BAD_RESET_LINK)
  // Single use: clearing the token and bumping tokenVersion also signs out every existing session.
  await User.updateOne({ _id: user._id }, {
    $set: { passwordHash: await hashPassword(password, config), passwordChangedAt: new Date() },
    $inc: { tokenVersion: 1 },
    $unset: { passwordResetTokenHash: '', passwordResetExpiresAt: '' },
  })
  res.json({ message: 'Your password has been reset. You can now log in.' })
}
