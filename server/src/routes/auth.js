import { Router } from 'express'
import * as c from '../controllers/authController.js'
import { limiter } from '../middleware/rateLimit.js'
import { forgotRules, loginRules, registerRules, resetRules } from '../validators/auth.js'
import { validate } from '../validators/common.js'

export function createAuthRouter({ config, mailer }) {
  const router = Router()
  const { auth } = config
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

  // Brute-force protection, per IP. Logins count failed attempts only, so normal use is never throttled.
  const loginLimit = limiter({ windowMs: 15 * 60_000, limit: auth.loginAttemptsPer15Min, skipSuccessfulRequests: true })
  const registerLimit = limiter({ windowMs: 60 * 60_000, limit: auth.registrationsPerHour })
  const resetLimit = limiter({ windowMs: 60 * 60_000, limit: auth.resetRequestsPerHour })

  router.post('/register', registerLimit, registerRules, validate, c.register(config))
  router.post('/login', loginLimit, loginRules, validate, c.login(config))
  router.post('/logout', c.logout(config))
  router.get('/me', c.session)
  router.post('/forgot-password', resetLimit, forgotRules, validate, c.forgotPassword({ config, mailer }))
  router.post('/reset-password', resetLimit, resetRules, validate, c.resetPassword(config))
  return router
}
