// Phase 4 integration tests: registration, login, sessions, profile, password change/reset, roles,
// brute-force limits and CSRF origin checks. Needs a real MongoDB (TEST_MONGODB_URI), like db.test.js.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { User } from '../src/models/index.js'
import { signSessionToken } from '../src/services/auth.js'

const URI = process.env.TEST_MONGODB_URI
const skip = URI ? false : 'TEST_MONGODB_URI is not set - skipping database tests'
const SECRET = 'auth-test-secret-'.repeat(3)
const ORIGIN = 'http://app.test'
const PASSWORD = 'Sup3rSecret!'

let cfg, server, base, limited, limitedBase
const outbox = []
const mailer = { async sendPasswordReset(mail) { outbox.push(mail) } }

const env = (extra = {}) => ({
  CLIENT_ORIGIN: ORIGIN, TMDB_READ_ACCESS_TOKEN: 't', MONGODB_URI: URI, JWT_SECRET: SECRET, BCRYPT_ROUNDS: '4',
  RATE_LIMIT_PER_MINUTE: '10000', WRITE_RATE_LIMIT_PER_MINUTE: '10000',
  LOGIN_ATTEMPTS_PER_15_MIN: '1000', REGISTRATIONS_PER_HOUR: '1000', RESET_REQUESTS_PER_HOUR: '1000', ...extra,
})
const listen = (config) => new Promise((resolve) => { const s = createApp(config, { mailer }).listen(0, () => resolve(s)) })

// Minimal cookie jar: remembers the session cookie from Set-Cookie like a browser would.
async function call(method, path, { body, cookie, bearer, headers = {}, url = base } = {}) {
  const h = { ...headers }
  if (body !== undefined) h['content-type'] = 'application/json'
  if (cookie) h.cookie = cookie
  if (bearer) h.authorization = `Bearer ${bearer}`
  const res = await fetch(`${url}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  const setCookie = res.headers.getSetCookie().find((c) => c.startsWith('cv_token=')) ?? null
  return { status: res.status, body: text ? JSON.parse(text) : null, res, setCookie, cookie: setCookie ? setCookie.split(';')[0] : null }
}
const get = (p, o) => call('GET', p, o)
const post = (p, body, o) => call('POST', p, { ...o, body })
const patch = (p, body, o) => call('PATCH', p, { ...o, body })

let n = 0
const signup = async (extra = {}) => {
  const email = `user${++n}@auth.test`
  const r = await post('/api/auth/register', { name: 'Test User', email, password: PASSWORD, ...extra })
  return { ...r, email }
}
const waitForMail = async (to) => {
  for (let i = 0; i < 100; i++) {
    const m = outbox.findLast((x) => x.to === to)
    if (m) return m
    await new Promise((r) => setTimeout(r, 20))
  }
  return null
}
const tokenOf = (mail) => new URL(mail.link).searchParams.get('token')

describe('authentication (Phase 4)', { skip }, () => {
  before(async () => {
    cfg = loadConfig(env({ MONGODB_DB_NAME: `cineverse_auth_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` }))
    await connectDb(cfg)
    server = await listen(cfg)
    base = `http://127.0.0.1:${server.address().port}`
    limited = await listen(loadConfig(env({ LOGIN_ATTEMPTS_PER_15_MIN: '3', REGISTRATIONS_PER_HOUR: '2', RESET_REQUESTS_PER_HOUR: '2' })))
    limitedBase = `http://127.0.0.1:${limited.address().port}`
  })
  after(async () => {
    server?.close()
    limited?.close()
    await mongoose.connection.dropDatabase()
    await disconnectDb()
  })

  describe('registration', () => {
    it('creates an account, hashes the password with bcrypt and starts an httpOnly session', async () => {
      const { status, body, setCookie, email } = await signup()
      assert.equal(status, 201)
      assert.equal(body.user.email, email)
      assert.equal(body.user.role, 'user')
      for (const secret of ['passwordHash', 'tokenVersion', 'password', '_id']) assert.equal(secret in body.user, false, `${secret} leaked`)
      assert.match(setCookie, /HttpOnly/i)
      assert.match(setCookie, /SameSite=Lax/i)
      const stored = await User.findOne({ email }).select('+passwordHash')
      assert.match(stored.passwordHash, /^\$2[aby]\$04\$/, 'bcrypt hash')
      assert.notEqual(stored.passwordHash, PASSWORD)
      assert.equal(JSON.stringify(stored.toJSON()).includes(stored.passwordHash), false)
    })

    it('normalises e-mail case and rejects duplicates (409), however they are capitalised', async () => {
      const first = await signup({ email: 'MixedCase@Auth.Test' })
      assert.equal(first.body.user.email, 'mixedcase@auth.test')
      const dup = await post('/api/auth/register', { name: 'Again', email: 'MIXEDCASE@auth.test', password: PASSWORD })
      assert.equal(dup.status, 409)
    })

    it('validates every field and reports them together', async () => {
      const { status, body } = await post('/api/auth/register', { name: 'A', email: 'nope', password: 'short' })
      assert.equal(status, 400)
      assert.deepEqual(body.error.details.map((d) => d.field).sort(), ['email', 'name', 'password'])
    })

    for (const [label, password, fragment] of [
      ['too short', 'abc1', 'at least 8'],
      ['no digit', 'onlyletters', 'letter and one number'],
      ['no letter', '12345678', 'letter and one number'],
      ['longer than bcrypt can use (72 bytes)', `a1${'x'.repeat(80)}`, 'too long'],
    ]) {
      it(`rejects a password that is ${label}`, async () => {
        const { status, body } = await signup({ password })
        assert.equal(status, 400)
        assert.match(body.error.details.find((d) => d.field === 'password').message, new RegExp(fragment))
      })
    }

    it('rejects markup in names and non-string input (NoSQL operator objects)', async () => {
      assert.equal((await signup({ name: '<script>alert(1)</script>' })).status, 400)
      assert.equal((await signup({ email: { $gt: '' } })).status, 400)
      assert.equal((await signup({ password: { $ne: null } })).status, 400)
      assert.equal((await signup({ name: ['a', 'b'] })).status, 400)
    })

    it('cannot be used to self-assign a role or status (mass assignment)', async () => {
      const { status, body, email } = await signup({ role: 'admin', status: 'suspended', tokenVersion: 99, avatar: 'rose' })
      assert.equal(status, 201)
      assert.equal(body.user.role, 'user')
      assert.equal(body.user.status, 'active')
      const stored = await User.findOne({ email })
      assert.equal(stored.role, 'user')
      assert.equal(stored.tokenVersion, 0)
    })
  })

  describe('login & session', () => {
    it('logs in with correct credentials, recording lastLoginAt', async () => {
      const { email } = await signup()
      const r = await post('/api/auth/login', { email: email.toUpperCase(), password: PASSWORD })
      assert.equal(r.status, 200)
      assert.equal(r.body.user.email, email)
      assert.ok(r.cookie)
      assert.ok((await User.findOne({ email })).lastLoginAt)
    })

    it('gives the same answer for an unknown e-mail and a wrong password', async () => {
      const { email } = await signup()
      const wrong = await post('/api/auth/login', { email, password: 'Wrong-pass1' })
      const unknown = await post('/api/auth/login', { email: 'nobody@auth.test', password: PASSWORD })
      assert.equal(wrong.status, 401)
      assert.equal(unknown.status, 401)
      assert.deepEqual(wrong.body, unknown.body)
      assert.equal(wrong.cookie, null)
    })

    it('rejects accounts that have no password (e.g. created before Phase 4) without crashing', async () => {
      await User.create({ name: 'Legacy', email: 'legacy@auth.test' })
      assert.equal((await post('/api/auth/login', { email: 'legacy@auth.test', password: PASSWORD })).status, 401)
    })

    it('refuses suspended accounts at login, and cuts off their existing sessions', async () => {
      const { email, cookie } = await signup()
      await User.updateOne({ email }, { status: 'suspended' })
      assert.equal((await post('/api/auth/login', { email, password: PASSWORD })).status, 403)
      assert.equal((await get('/api/auth/me', { cookie })).body.user, null)
      assert.equal((await get('/api/watchlist', { cookie })).status, 401)
    })

    it('GET /api/auth/me returns the user with a cookie or a Bearer token, and null otherwise', async () => {
      const { cookie, email } = await signup()
      assert.equal((await get('/api/auth/me', { cookie })).body.user.email, email)
      const token = cookie.split('=')[1]
      assert.equal((await get('/api/auth/me', { bearer: token })).body.user.email, email)
      const anon = await get('/api/auth/me')
      assert.equal(anon.status, 200)
      assert.equal(anon.body.user, null)
      assert.equal(anon.res.headers.get('cache-control'), 'no-store')
    })

    it('treats forged, tampered, expired and foreign tokens as signed out', async () => {
      const { cookie, email } = await signup()
      const user = await User.findOne({ email })
      const good = cookie.split('=')[1]
      const wrongSecret = jwt.sign({ tv: 0 }, 'another-secret', { subject: String(user._id), issuer: 'cineverse' })
      const expired = jwt.sign({ tv: 0 }, SECRET, { subject: String(user._id), issuer: 'cineverse', expiresIn: -10 })
      const wrongIssuer = jwt.sign({ tv: 0 }, SECRET, { subject: String(user._id), issuer: 'someone-else' })
      const noneAlg = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: String(user._id), tv: 0, iss: 'cineverse' })).toString('base64url')}.`
      const tampered = `${good.slice(0, -3)}${good.endsWith('abc') ? 'xyz' : 'abc'}`
      const unknownUser = signSessionToken({ _id: new mongoose.Types.ObjectId(), tokenVersion: 0 }, cfg)
      for (const [label, token] of Object.entries({ wrongSecret, expired, wrongIssuer, noneAlg, tampered, unknownUser, garbage: 'not.a.jwt' })) {
        assert.equal((await get('/api/auth/me', { bearer: token })).body.user, null, label)
        assert.equal((await get('/api/watchlist', { bearer: token })).status, 401, label)
      }
    })

    it('logout clears the cookie', async () => {
      const { cookie } = await signup()
      const r = await post('/api/auth/logout', undefined, { cookie })
      assert.equal(r.status, 204)
      assert.match(r.setCookie, /cv_token=;/)
      assert.match(r.setCookie, /Expires=Thu, 01 Jan 1970/)
    })

    it('protects private routes and lets signed-in users through', async () => {
      const { cookie } = await signup()
      assert.equal((await get('/api/watchlist')).status, 401)
      assert.equal((await get('/api/watchlist', { cookie })).status, 200)
      assert.equal((await get('/api/users/me')).status, 401)
      assert.equal((await get('/api/users/me', { cookie })).status, 200)
    })
  })

  describe('roles', () => {
    it('keeps ordinary users out of admin routes and lets admins in', async () => {
      const { cookie, email } = await signup()
      assert.equal((await get('/api/users', { cookie })).status, 403)
      assert.equal((await post('/api/categories', { name: 'Nope' }, { cookie })).status, 403)
      await User.updateOne({ email }, { role: 'admin' })
      const asAdmin = await get('/api/users', { cookie })
      assert.equal(asAdmin.status, 200, 'promotion applies to the existing session at once')
      assert.ok(asAdmin.body.results.every((u) => !('passwordHash' in u) && !('tokenVersion' in u)))
      await User.updateOne({ email }, { role: 'user' })
      assert.equal((await get('/api/users', { cookie })).status, 403, 'demotion applies at once too')
    })
  })

  describe('profile', () => {
    it('updates name and avatar, and returns the new profile', async () => {
      const { cookie } = await signup()
      const r = await patch('/api/users/me', { name: '  New Name ', avatar: 'violet' }, { cookie })
      assert.equal(r.status, 200)
      assert.equal(r.body.user.name, 'New Name')
      assert.equal(r.body.user.avatar, 'violet')
      assert.equal((await get('/api/auth/me', { cookie })).body.user.avatar, 'violet')
    })

    it('rejects invalid edits and ignores fields users may not change', async () => {
      const { cookie, email } = await signup()
      assert.equal((await patch('/api/users/me', { avatar: 'https://evil.test/x.png' }, { cookie })).status, 400)
      assert.equal((await patch('/api/users/me', { name: 'x' }, { cookie })).status, 400)
      assert.equal((await patch('/api/users/me', {}, { cookie })).status, 400)
      assert.equal((await patch('/api/users/me', { role: 'admin', email: 'hijack@auth.test', status: 'suspended' }, { cookie })).status, 400, 'nothing editable was sent')
      const mixed = await patch('/api/users/me', { name: 'Okay Name', role: 'admin', email: 'hijack@auth.test' }, { cookie })
      assert.equal(mixed.status, 200)
      const stored = await User.findOne({ email })
      assert.equal(stored.role, 'user')
      assert.equal(stored.email, email)
      assert.equal((await patch('/api/users/me', { name: 'Anon Name' })).status, 401)
    })

    it('changes the password, signs out other sessions and keeps this one alive', async () => {
      const { cookie: first, email } = await signup()
      const second = await post('/api/auth/login', { email, password: PASSWORD }) // another device
      const wrong = await post('/api/users/me/password', { currentPassword: 'Nope-nope1', newPassword: 'Brand-New-1' }, { cookie: first })
      assert.equal(wrong.status, 400)
      assert.equal(wrong.body.error.details[0].field, 'currentPassword')
      assert.equal((await post('/api/users/me/password', { currentPassword: PASSWORD, newPassword: PASSWORD }, { cookie: first })).status, 400, 'must differ')
      assert.equal((await post('/api/users/me/password', { currentPassword: PASSWORD, newPassword: 'weak' }, { cookie: first })).status, 400)

      const ok = await post('/api/users/me/password', { currentPassword: PASSWORD, newPassword: 'Brand-New-1' }, { cookie: first })
      assert.equal(ok.status, 200)
      assert.ok(ok.cookie, 'fresh cookie for this device')
      assert.equal((await get('/api/auth/me', { cookie: ok.cookie })).body.user.email, email)
      assert.equal((await get('/api/auth/me', { cookie: first })).body.user, null, 'old cookie is dead')
      assert.equal((await get('/api/auth/me', { cookie: second.cookie })).body.user, null, 'other device signed out')
      assert.equal((await post('/api/auth/login', { email, password: PASSWORD })).status, 401)
      assert.equal((await post('/api/auth/login', { email, password: 'Brand-New-1' })).status, 200)
    })
  })

  describe('forgot / reset password', () => {
    it('answers identically for known and unknown e-mails, and only mails real accounts', async () => {
      const { email } = await signup()
      const known = await post('/api/auth/forgot-password', { email })
      const unknown = await post('/api/auth/forgot-password', { email: 'ghost@auth.test' })
      assert.equal(known.status, 200)
      assert.deepEqual(known.body, unknown.body)
      assert.ok(await waitForMail(email))
      await new Promise((r) => setTimeout(r, 100))
      assert.equal(outbox.some((m) => m.to === 'ghost@auth.test'), false)
      assert.equal((await post('/api/auth/forgot-password', { email: 'not-an-email' })).status, 400)
    })

    it('resets the password with the emailed token, once, and signs out old sessions', async () => {
      const { email, cookie } = await signup()
      await post('/api/auth/forgot-password', { email })
      const mail = await waitForMail(email)
      assert.ok(mail.link.startsWith(`${ORIGIN}/reset-password?token=`))
      const token = tokenOf(mail)

      const stored = await User.findOne({ email }).select('+passwordResetTokenHash')
      assert.notEqual(stored.passwordResetTokenHash, token, 'only a hash of the token is stored')
      assert.equal(stored.passwordResetTokenHash.length, 64)

      assert.equal((await post('/api/auth/reset-password', { token, password: 'weak' })).status, 400)
      const ok = await post('/api/auth/reset-password', { token, password: 'Fresh-Start-9' })
      assert.equal(ok.status, 200)
      assert.equal(ok.cookie, null, 'reset does not log anyone in')
      assert.equal((await post('/api/auth/reset-password', { token, password: 'Another-One-9' })).status, 400, 'single use')
      assert.equal((await get('/api/auth/me', { cookie })).body.user, null, 'old session ended')
      assert.equal((await post('/api/auth/login', { email, password: PASSWORD })).status, 401)
      assert.equal((await post('/api/auth/login', { email, password: 'Fresh-Start-9' })).status, 200)
    })

    it('rejects expired, malformed, unknown and superseded tokens', async () => {
      const { email } = await signup()
      await post('/api/auth/forgot-password', { email })
      const first = tokenOf(await waitForMail(email))
      outbox.length = 0
      await post('/api/auth/forgot-password', { email })
      const second = tokenOf(await waitForMail(email))
      assert.notEqual(first, second)
      assert.equal((await post('/api/auth/reset-password', { token: first, password: 'Fresh-Start-9' })).status, 400, 'older link replaced')

      await User.updateOne({ email }, { passwordResetExpiresAt: new Date(Date.now() - 1000) })
      assert.equal((await post('/api/auth/reset-password', { token: second, password: 'Fresh-Start-9' })).status, 400, 'expired')
      assert.equal((await post('/api/auth/reset-password', { token: 'a'.repeat(64), password: 'Fresh-Start-9' })).status, 400)
      assert.equal((await post('/api/auth/reset-password', { token: 'short', password: 'Fresh-Start-9' })).status, 400)
      assert.equal((await post('/api/auth/reset-password', { token: { $ne: null }, password: 'Fresh-Start-9' })).status, 400)
    })

    it('does not send reset mail to suspended accounts', async () => {
      const { email } = await signup()
      await User.updateOne({ email }, { status: 'suspended' })
      await post('/api/auth/forgot-password', { email })
      await new Promise((r) => setTimeout(r, 150))
      assert.equal(outbox.some((m) => m.to === email), false)
    })
  })

  describe('abuse protection', () => {
    it('throttles repeated failed logins per IP (429) but does not count successful ones', async () => {
      const email = `limit${Date.now()}@auth.test`
      const reg = await post('/api/auth/register', { name: 'Limit', email, password: PASSWORD }, { url: limitedBase })
      assert.equal(reg.status, 201)
      for (let i = 0; i < 6; i++) assert.equal((await post('/api/auth/login', { email, password: PASSWORD }, { url: limitedBase })).status, 200, 'successes are free')
      const codes = []
      for (let i = 0; i < 5; i++) codes.push((await post('/api/auth/login', { email, password: 'Wrong-pass1' }, { url: limitedBase })).status)
      assert.deepEqual(codes, [401, 401, 401, 429, 429])
      assert.equal((await post('/api/auth/login', { email, password: PASSWORD }, { url: limitedBase })).status, 429, 'locked out even with the right password')
    })

    it('throttles registrations and reset requests', async () => {
      const results = []
      for (let i = 0; i < 4; i++) results.push((await post('/api/auth/register', { name: 'Spam', email: `spam${i}@auth.test`, password: PASSWORD }, { url: limitedBase })).status)
      assert.deepEqual(results.slice(-2), [429, 429])
      const resets = []
      for (let i = 0; i < 4; i++) resets.push((await post('/api/auth/forgot-password', { email: 'x@auth.test' }, { url: limitedBase })).status)
      assert.deepEqual(resets, [200, 200, 429, 429])
    })

    it('refuses state-changing requests from origins that are not allowed (CSRF defence)', async () => {
      const { cookie } = await signup()
      const evil = { cookie, headers: { origin: 'https://evil.test' } }
      assert.equal((await patch('/api/users/me', { name: 'Hacked Name' }, evil)).status, 403)
      assert.equal((await post('/api/auth/logout', undefined, evil)).status, 403)
      assert.equal((await post('/api/auth/login', { email: 'a@b.co', password: 'x' }, { headers: { origin: 'null' } })).status, 403)
      const fine = await patch('/api/users/me', { name: 'Fine Name' }, { cookie, headers: { origin: ORIGIN } })
      assert.equal(fine.status, 200)
      assert.equal((await get('/api/auth/me', evil)).status, 200, 'reads are unaffected')
    })

    it('ignores the removed Phase 3 X-Dev-User-Id header', async () => {
      const { body } = await signup()
      const res = await fetch(`${base}/api/users/me`, { headers: { 'x-dev-user-id': body.user.id } })
      assert.equal(res.status, 401)
    })
  })

  describe('production configuration', () => {
    it('refuses to start without a strong JWT_SECRET', () => {
      assert.throws(() => loadConfig({ NODE_ENV: 'production', MONGODB_URI: 'x' }), /JWT_SECRET/)
      assert.throws(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'too-short' }), /32 characters/)
      assert.doesNotThrow(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32) }))
    })

    it('uses Secure + SameSite=None cookies in production (Vercel and Render are different sites)', async () => {
      const prod = loadConfig(env({ NODE_ENV: 'production', MONGODB_URI: URI, BCRYPT_ROUNDS: '10' }))
      assert.equal(prod.auth.cookieSecure, true)
      assert.equal(prod.auth.cookieSameSite, 'none')
      const s = await listen(prod)
      try {
        const r = await post('/api/auth/login', { email: 'nobody@auth.test', password: 'x' }, { url: `http://127.0.0.1:${s.address().port}` })
        assert.equal(r.status, 401)
        const reg = await post('/api/auth/register', { name: 'Prod User', email: `prod${Date.now()}@auth.test`, password: PASSWORD }, { url: `http://127.0.0.1:${s.address().port}` })
        assert.match(reg.setCookie, /HttpOnly/i)
        assert.match(reg.setCookie, /Secure/i)
        assert.match(reg.setCookie, /SameSite=None/i)
      } finally { s.close() }
    })

    it('rejects an invalid COOKIE_SAMESITE value', () => {
      assert.throws(() => loadConfig({ COOKIE_SAMESITE: 'sometimes' }), /COOKIE_SAMESITE/)
    })
  })
})
