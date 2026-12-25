import { Router } from 'express'
import * as c from '../controllers/authController.js'
import { clientKey, limiter } from '../middleware/rateLimit.js'
import { forgotRules, loginRules, registerRules, resetRules } from '../validators/auth.js'
import { validate } from '../validators/common.js'
import { isKnownDevice } from '../services/auth.js'

export function createAuthRouter({ config, mailer }) {
  const router = Router()
  const { auth } = config
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

  // Brute-force protection. Logins count failed attempts only, so normal use is never throttled. Three counts,
  // because many visitors can share one address (a proxy, a college network):
  //   address + account: stops one source guessing one password, without locking out its neighbours
  //   account alone:     stops guesses on one account spread over many addresses. Skipped for a browser that has
  //                      signed in to that account before, so a stranger cannot lock the owner out
  //   address alone:     stops one source trying many accounts
  // Order matters: a source already blocked for an account never adds to that account's count.
  const failed = (times, keyGenerator, options) => limiter({ windowMs: 15 * 60_000, limit: auth.loginAttemptsPer15Min * times, skipSuccessfulRequests: true, keyGenerator, ...options })
  const emailOf = (req) => String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254)
  const loginLimit = [
    failed(10, clientKey),
    failed(1, (req) => `${clientKey(req)}|${emailOf(req)}`),
    failed(5, emailOf, { skip: (req) => isKnownDevice(req, emailOf(req), config) }),
  ]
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
