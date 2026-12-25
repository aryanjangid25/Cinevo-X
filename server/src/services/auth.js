import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'

const ISSUER = 'cineverse'
const ALGORITHM = 'HS256'

// ---- passwords ----
export const hashPassword = (plain, config) => bcrypt.hash(plain, config.auth.bcryptRounds)
export const comparePassword = (plain, hash) => bcrypt.compare(plain, hash)

// Unknown e-mail addresses are compared against a throw-away hash so that "no such user" and
// "wrong password" take the same time and cannot be told apart by timing.
let dummyHash
export async function verifyPassword(plain, hash, config) {
  if (!hash) {
    dummyHash ??= await bcrypt.hash(randomBytes(16).toString('hex'), config.auth.bcryptRounds)
    await bcrypt.compare(plain, dummyHash)
    return false
  }
  return bcrypt.compare(plain, hash)
}

// ---- JWT session tokens ----
export const signSessionToken = (user, config) =>
  jwt.sign({ tv: user.tokenVersion ?? 0 }, config.auth.jwtSecret, {
    algorithm: ALGORITHM,
    issuer: ISSUER,
    subject: String(user._id ?? user.id),
    jwtid: randomBytes(16).toString('hex'), // names this one session, so logout can revoke it
    expiresIn: `${config.auth.sessionDays}d`,
  })

// Throws when the token is malformed, expired, signed with another secret/algorithm, or from another issuer.
export const verifySessionToken = (token, config) =>
  jwt.verify(token, config.auth.jwtSecret, { algorithms: [ALGORITHM], issuer: ISSUER })

// ---- session cookie ----
const cookieBase = (config) => ({
  httpOnly: true, // not readable from JavaScript, so an XSS bug cannot steal the session
  secure: config.auth.cookieSecure,
  sameSite: config.auth.cookieSameSite,
  path: '/',
})

export const setSessionCookie = (res, user, config) =>
  res.cookie(config.auth.cookieName, signSessionToken(user, config), {
    ...cookieBase(config),
    maxAge: config.auth.sessionDays * 24 * 60 * 60 * 1000,
  })

export const clearSessionCookie = (res, config) => res.clearCookie(config.auth.cookieName, cookieBase(config))

// ---- known-device cookie ----
// Set after a successful sign-in. It grants no access: it only says "this browser has signed in to this account
// before", so that other people's wrong guesses cannot lock its owner out.
const DEVICE_COOKIE = 'cv_device'
const DEVICE_DAYS = 90

export const setDeviceCookie = (res, email, config) =>
  res.cookie(DEVICE_COOKIE, jwt.sign({}, config.auth.jwtSecret, { algorithm: ALGORITHM, audience: 'device', subject: sha256(email), expiresIn: `${DEVICE_DAYS}d` }), {
    ...cookieBase(config), path: '/api/auth', maxAge: DEVICE_DAYS * 24 * 60 * 60 * 1000,
  })

export const isKnownDevice = (req, email, config) => {
  try {
    jwt.verify(req.cookies?.[DEVICE_COOKIE] ?? '', config.auth.jwtSecret, { algorithms: [ALGORITHM], audience: 'device', subject: sha256(email) })
    return true
  } catch {
    return false
  }
}

// ---- password reset tokens ----
export const sha256 = (value) => createHash('sha256').update(value).digest('hex')

export function createResetToken(config) {
  const token = randomBytes(32).toString('hex')
  return { token, hash: sha256(token), expiresAt: new Date(Date.now() + config.auth.resetTokenMinutes * 60_000) }
}
