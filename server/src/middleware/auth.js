import { isValidObjectId } from 'mongoose'
import { User } from '../models/index.js'
import { verifySessionToken } from '../services/auth.js'
import { HttpError } from '../utils/httpError.js'

const bearerOf = (req) => {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ')
  return scheme?.toLowerCase() === 'bearer' && token ? token : null
}

// Sets req.user when the caller presents a valid session; never rejects by itself (use requireAuth).
// The token comes from the httpOnly cookie (the browser app) or an `Authorization: Bearer` header (API tools).
// The user is re-read on every request, so role changes, suspensions and password changes (tokenVersion)
// take effect immediately rather than when the token expires.
export const authenticate = (config) => async (req, _res, next) => {
  const token = req.cookies?.[config.auth.cookieName] ?? bearerOf(req)
  if (token) {
    try {
      const payload = verifySessionToken(token, config)
      if (isValidObjectId(payload.sub)) {
        const user = await User.findById(payload.sub)
        const revoked = user?.revokedSessions?.some((s) => s.jti === payload.jti)
        if (user && user.status === 'active' && user.tokenVersion === payload.tv && !revoked) {
          req.user = user
          req.session = payload
        }
      }
    } catch (err) {
      // Bad, expired or forged token: treat as signed out. Database errors must not be swallowed.
      if (!['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(err.name)) return next(err)
    }
  }
  next()
}

export const requireAuth = (req, _res, next) =>
  req.user ? next() : next(new HttpError(401, 'Please sign in to continue.'))

export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(new HttpError(401, 'Please sign in to continue.'))
  if (!roles.includes(req.user.role)) return next(new HttpError(403, 'You do not have permission to do that.'))
  next()
}

export const requireAdmin = requireRole('admin')
