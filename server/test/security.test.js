// Phase 9 security audit. Runs the REAL Express app (all middleware, validators, rate limiters) with only the user
// lookup stubbed, so it needs no database: every check here happens BEFORE a controller touches MongoDB.
//  - authorization matrix: every route is called signed-out, as a member and as an admin and must match the policy
//  - hostile input: operator-injection / wrong-type payloads must be rejected by validation, never reach the database
//  - headers, CORS, CSRF origin check, body limits, error leakage, tokens, rate limits
import { after, before, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'

mongoose.set('bufferCommands', false) // a controller that reaches the (absent) database fails at once instead of waiting 10 s
const { createApp } = await import('../src/app.js')
const { loadConfig } = await import('../src/config.js')
const { User } = await import('../src/models/index.js')
const { signSessionToken } = await import('../src/services/auth.js')
const { signStreamToken } = await import('../src/services/playback.js')

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
const ORIGIN = 'http://app.test'
const SECRET = 'security-audit-secret-'.repeat(3)
const OID = '507f1f77bcf86cd799439011'

const cfgEnv = (extra = {}) => ({
  CLIENT_ORIGIN: ORIGIN, TMDB_READ_ACCESS_TOKEN: 't', JWT_SECRET: SECRET, BCRYPT_ROUNDS: '4',
  RATE_LIMIT_PER_MINUTE: '100000', WRITE_RATE_LIMIT_PER_MINUTE: '100000', STREAM_REQUESTS_PER_MINUTE: '100000',
  LOGIN_ATTEMPTS_PER_15_MIN: '100000', REGISTRATIONS_PER_HOUR: '100000', RESET_REQUESTS_PER_HOUR: '100000', ...extra,
})

// ---- the route table, read from the source so a new route cannot silently escape the audit ----
function routeTable() {
  const appSrc = readFileSync(path.join(SRC, 'app.js'), 'utf8')
  const mounts = {}
  for (const m of appSrc.matchAll(/app\.use\('([^']+)'[^\n]*?create(\w+)Router/g)) mounts[m[2]] = m[1]
  const rows = []
  for (const file of readdirSync(path.join(SRC, 'routes'))) {
    const text = readFileSync(path.join(SRC, 'routes', file), 'utf8')
    const name = /export function create(\w+)Router/.exec(text)?.[1]
    if (!name || !mounts[name]) continue
    for (const m of text.matchAll(/router\.(get|post|put|patch|delete|head)\(\s*'([^']*)'/g)) {
      rows.push({ method: m[1].toUpperCase(), template: (mounts[name] + (m[2] === '/' ? '' : m[2])), file })
    }
  }
  return rows
}
const concrete = (template) => template.replace(/:(\w+)/g, (_, n) => (/tmdb/i.test(n) ? '603' : n === 'accountId' ? 'account1' : OID))

// Routes intentionally open to signed-out visitors.
const PUBLIC = new Set([
  'POST /api/auth/register', 'POST /api/auth/login', 'POST /api/auth/logout', 'GET /api/auth/me',
  'POST /api/auth/forgot-password', 'POST /api/auth/reset-password',
  'GET /api/available', 'GET /api/available/ids', 'GET /api/available/:tmdbId',
  'GET /api/catalog/movies', 'GET /api/catalog/movies/tmdb/:tmdbId', 'GET /api/catalog/movies/:id',
  'GET /api/categories', 'GET /api/reviews/movie/:tmdbId',
  'GET /api/stream/:id', 'HEAD /api/stream/:id', // authorised by a signed playback token, not a session
  'GET /api/movies/config', 'GET /api/movies/genres', 'GET /api/movies/search', 'GET /api/movies/discover',
  'GET /api/movies/:id/similar', 'GET /api/movies/mood/:mood', 'GET /api/movies/:key', // TMDB proxy (no database, no user data)
])
// Signed-in members may use these; everything else that is not public is admin-only.
const MEMBER_PREFIXES = ['/api/history', '/api/watchlist', '/api/playback', '/api/recommendations', '/api/reviews', '/api/users/me', '/api/watch-party']
const memberAllowed = (t) => MEMBER_PREFIXES.some((p) => t.startsWith(p))

let server, base, cfg, memberToken, adminToken, suspendedToken
const users = new Map()

before(async () => {
  Object.defineProperty(mongoose.connection, 'readyState', { get: () => 1, configurable: true }) // "database up"
  cfg = loadConfig(cfgEnv())
  const make = (id, role, status = 'active') => { const u = { _id: new mongoose.Types.ObjectId(id), id, role, status, tokenVersion: 0 }; users.set(id, u); return u }
  memberToken = signSessionToken(make('aaaaaaaaaaaaaaaaaaaaaaa1', 'user'), cfg)
  adminToken = signSessionToken(make('aaaaaaaaaaaaaaaaaaaaaaa2', 'admin'), cfg)
  suspendedToken = signSessionToken(make('aaaaaaaaaaaaaaaaaaaaaaa3', 'user', 'suspended'), cfg)
  mock.method(User, 'findById', async (id) => users.get(String(id)) ?? null)
  mock.method(User, 'exists', async (f) => (users.get(String(f._id))?.status === f.status ? { _id: f._id } : null))
  server = await new Promise((resolve) => { const s = createApp(cfg).listen(0, () => resolve(s)) })
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => { server.close(); mock.restoreAll() })

async function call(method, url, { token, cookie, body, headers = {}, raw } = {}) {
  const h = { ...headers }
  if (token) h.authorization = `Bearer ${token}`
  if (cookie) h.cookie = cookie
  if (body !== undefined || raw !== undefined) h['content-type'] = 'application/json'
  const res = await fetch(base + url, { method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  return { status: res.status, json, text, headers: res.headers }
}

describe('authorization matrix (every route, three kinds of caller)', () => {
  const table = routeTable()

  it('found the whole route table', () => {
    // Every `router.<verb>(` in the routes folder must be in the table, otherwise a route escapes this audit.
    const raw = readdirSync(path.join(SRC, 'routes')).reduce((n, f) => n + (readFileSync(path.join(SRC, 'routes', f), 'utf8').match(/router\.(get|post|put|patch|delete|head)\(/g) ?? []).length, 0)
    assert.equal(table.length, raw, `route scan found ${table.length} of ${raw} routes`)
    for (const need of ['POST /api/auth/login', 'PATCH /api/users/:id', 'DELETE /api/video-assets/:id', 'GET /api/storage', 'POST /api/uploads/:id/complete', 'GET /api/admin/overview']) {
      assert.ok(table.some((r) => `${r.method} ${r.template}` === need), `missing ${need}`)
    }
    for (const key of PUBLIC) assert.ok(table.some((r) => `${r.method} ${r.template}` === key), `PUBLIC list names a route that no longer exists: ${key}`)
  })

  for (const { method, template } of routeTable()) {
    const key = `${method} ${template}`
    const url = concrete(template)
    const body = method === 'GET' || method === 'HEAD' || method === 'DELETE' ? undefined : {}

    if (PUBLIC.has(key)) continue // public routes are exercised by the other suites in this file
    it(`${key}: signed out -> 401`, async () => {
      const r = await call(method, url, { body })
      assert.equal(r.status, 401, `${key} answered ${r.status} to an anonymous caller`)
    })
    it(`${key}: suspended account -> 401`, async () => {
      const r = await call(method, url, { token: suspendedToken, body })
      assert.equal(r.status, 401, `${key} answered ${r.status} to a suspended account`)
    })
    if (!memberAllowed(template)) {
      it(`${key}: member -> 403`, async () => {
        const r = await call(method, url, { token: memberToken, body })
        assert.equal(r.status, 403, `${key} answered ${r.status} to a plain member`)
      })
    }
  }
})

// ---- hostile input ----
// Field names the app's validators know about, taken from the source (body('x'), query('x')).
const fieldNames = (kind) => {
  const names = new Set()
  for (const f of readdirSync(path.join(SRC, 'routes'))) {
    for (const m of readFileSync(path.join(SRC, 'routes', f), 'utf8').matchAll(new RegExp(`${kind}\\('([\\w]+)[\\w.*]*'\\)`, 'g'))) names.add(m[1])
  }
  return [...names]
}
// Routes whose controller takes no input at all (nothing to validate), so a hostile body cannot reach anything.
const NO_INPUT = new Set(['POST /api/auth/logout', 'DELETE /api/history', 'POST /api/playback/:tmdbId/play', 'POST /api/uploads/:id/complete', 'POST /api/video-assets/:id/verify',
  'POST /api/watch-party/rooms/:id/start', 'POST /api/watch-party/rooms/:id/leave', 'POST /api/watch-party/rooms/:id/end'])

describe('hostile input is rejected by validation, never reaches the database', () => {
  const table = routeTable().filter((r) => !r.template.startsWith('/api/movies') && !r.template.startsWith('/api/stream'))
  const bodyKeys = fieldNames('body')
  const operator = Object.fromEntries(bodyKeys.map((k) => [k, { $ne: null, $gt: '' }]))
  const types = Object.fromEntries(bodyKeys.map((k) => [k, [1, { a: 1 }, null]]))
  const hugeString = Object.fromEntries(bodyKeys.map((k) => [k, 'x'.repeat(40_000)]))

  for (const { method, template } of table.filter((r) => ['POST', 'PUT', 'PATCH'].includes(r.method))) {
    const key = `${method} ${template}`
    if (NO_INPUT.has(key)) continue
    for (const [label, body] of [['operator objects', operator], ['wrong types (array/number/null)', types], ['40 KB strings', hugeString]]) {
      it(`${key} with ${label}: 4xx, not 500`, async () => {
        const r = await call(method, concrete(template), { token: adminToken, body })
        assert.ok(r.status >= 400 && r.status < 500, `${key} answered ${r.status}: ${r.text.slice(0, 160)}`)
      })
    }
  }

  const queryKeys = fieldNames('query')
  // Routes with no query-string input at all: the controller ignores the query, so hostile values cannot matter.
  const NO_QUERY = new Set(['GET /api/available/ids', 'GET /api/available/:tmdbId', 'GET /api/categories', 'GET /api/watchlist/ids', 'GET /api/auth/me', 'GET /api/admin/overview',
    'GET /api/admin/analytics', 'GET /api/users/me', 'GET /api/catalog/movies/tmdb/:tmdbId', 'GET /api/catalog/movies/:id', 'GET /api/history/:tmdbId',
    'GET /api/video-assets/:id', 'GET /api/video-assets/:id/subtitles', 'GET /api/users/:id', 'GET /api/uploads/:id', 'GET /api/playback/:tmdbId', 'GET /api/playback/:tmdbId/subtitles/:subId',
    'GET /api/recommendations', 'GET /api/recommendations/surprise', 'GET /api/admin/tmdb/:tmdbId/images', 'GET /api/watch-party/rooms/:id'])
  for (const { method, template } of table.filter((r) => r.method === 'GET')) {
    const key = `${method} ${template}`
    if (NO_QUERY.has(key)) continue
    it(`${key} with out-of-range / injected query values: 4xx, not 500`, async () => {
      // One value per key (a repeated key would be refused outright and hide everything else).
      const values = new Map(queryKeys.map((k) => [k, '<<bad>>']))
      for (const [k, v] of Object.entries({ page: '0', limit: '100000', sort: '$where', genre: '1;drop', year: 'abc', status: '$ne', role: "admin'" })) values.set(k, v)
      const q = new URLSearchParams([...values, ...queryKeys.map((k) => [`${k}[$ne]`, '1'])]).toString()
      const r = await call('GET', `${concrete(template)}?${q}`, { token: adminToken })
      assert.ok(r.status >= 400 && r.status < 500, `${key} answered ${r.status}: ${r.text.slice(0, 160)}`)
    })
  }
  it('repeated query parameters (?q=a&q=b) are refused outright', async () => {
    for (const url of ['/api/catalog/movies?q=a&q=b', '/api/available?genre=1&genre=2', '/api/users?role=user&role=admin']) {
      assert.equal((await call('GET', url, { token: adminToken })).status, 400, url)
    }
  })
})

// ---- headers, CORS, CSRF, body limits, error responses ----
describe('HTTP hardening', () => {
  it('sends security headers and hides the framework', async () => {
    const r = await call('GET', '/api/health')
    assert.equal(r.headers.get('x-powered-by'), null)
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
    assert.ok(r.headers.get('content-security-policy'), 'helmet CSP')
    assert.ok(r.headers.get('strict-transport-security'))
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN')
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer')
  })

  it('answers CORS only for allow-listed origins, with credentials', async () => {
    const ok = await call('GET', '/api/health', { headers: { origin: ORIGIN } })
    assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN)
    assert.equal(ok.headers.get('access-control-allow-credentials'), 'true')
    for (const evil of ['http://evil.test', 'null', `${ORIGIN}.evil.test`, 'http://app.test:81']) {
      const r = await call('GET', '/api/health', { headers: { origin: evil } })
      assert.equal(r.headers.get('access-control-allow-origin'), null, `${evil} must not be allowed`)
    }
    const pre = await call('OPTIONS', '/api/auth/login', { headers: { origin: 'http://evil.test', 'access-control-request-method': 'POST' } })
    assert.equal(pre.headers.get('access-control-allow-origin'), null)
  })

  it('refuses state-changing requests from other origins even with a valid session (CSRF)', async () => {
    for (const [method, url] of [['POST', '/api/watchlist'], ['PATCH', `/api/users/${OID}`], ['DELETE', '/api/history']]) {
      const r = await call(method, url, { token: adminToken, body: {}, headers: { origin: 'http://evil.test' } })
      assert.equal(r.status, 403, `${method} ${url}`)
      assert.match(r.json.error.message, /origin/i)
    }
  })

  it('rejects malformed and oversized JSON without leaking internals', async () => {
    const bad = await call('POST', '/api/auth/login', { raw: '{"email": ' })
    assert.equal(bad.status, 400)
    const big = await call('POST', '/api/auth/login', { body: { email: 'a@b.co', password: 'x'.repeat(60_000) } })
    assert.equal(big.status, 413)
    for (const r of [bad, big]) assert.ok(!/at .*\.js|node_modules|SyntaxError/.test(r.text), 'no stack traces')
  })

  it('unknown routes and server errors are JSON with no stack trace', async () => {
    const nf = await call('GET', '/api/does-not-exist')
    assert.equal(nf.status, 404)
    assert.deepEqual(Object.keys(nf.json.error).sort(), ['message', 'status'])
    const boom = await call('GET', '/api/storage', { token: adminToken }) // reaches the absent database -> 500
    assert.equal(boom.status, 500)
    assert.equal(boom.json.error.message, 'Something went wrong on our side.')
    assert.ok(!/mongoose|Mongo|bufferCommands|\.js:/.test(boom.text), 'the database error text is not shown to clients')
  })

  it('a path-traversal or oversized id never crashes the server', async () => {
    for (const id of ['..%2f..%2fetc%2fpasswd', '%00', 'x'.repeat(5000), '507f1f77bcf86cd79943901z']) {
      const r = await call('GET', `/api/video-assets/${id}`, { token: adminToken })
      assert.ok([400, 404, 414].includes(r.status), `${id.slice(0, 20)} -> ${r.status}`)
    }
  })
})

// ---- sessions and tokens ----
describe('tokens', () => {
  const claims = { tv: 0 }
  const forge = (opts, secret = SECRET) => jwt.sign(claims, secret, { subject: 'aaaaaaaaaaaaaaaaaaaaaaa2', issuer: 'cineverse', ...opts })

  it('only a correctly signed, unexpired token with the right issuer and token version is accepted', async () => {
    const probe = (token) => call('GET', '/api/users/me', { token })
    assert.equal((await probe(adminToken)).status, 200) // accepted
    const noneAlg = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'aaaaaaaaaaaaaaaaaaaaaaa2', iss: 'cineverse', tv: 0 })).toString('base64url')}.`
    for (const [label, token] of Object.entries({
      'alg=none': noneAlg,
      'wrong secret': forge({ expiresIn: '1h', algorithm: 'HS256' }, 'another-secret-another-secret-another!'),
      expired: forge({ expiresIn: -10, algorithm: 'HS256' }),
      'wrong issuer': forge({ expiresIn: '1h', algorithm: 'HS256', issuer: 'someone-else' }),
      'old token version (password changed / suspended)': jwt.sign({ tv: 5 }, SECRET, { subject: 'aaaaaaaaaaaaaaaaaaaaaaa2', issuer: 'cineverse', expiresIn: '1h' }),
      'garbage': 'not.a.jwt',
    })) assert.equal((await probe(token)).status, 401, label)
  })

  it('a session token cannot be used to stream, and a stream token cannot be used as a session', async () => {
    const streamTok = signStreamToken({ assetId: OID, userId: 'aaaaaaaaaaaaaaaaaaaaaaa2' }, cfg, 60)
    assert.equal((await call('GET', '/api/users/me', { token: streamTok })).status, 401, 'stream token as session')
    assert.equal((await call('GET', `/api/stream/${OID}?token=${adminToken}`)).status, 403, 'session token as stream token')
    assert.equal((await call('GET', `/api/stream/${OID}`)).status, 403, 'no token')
    const other = signStreamToken({ assetId: '507f1f77bcf86cd799439099', userId: 'aaaaaaaaaaaaaaaaaaaaaaa2' }, cfg, 60)
    assert.equal((await call('GET', `/api/stream/${OID}?token=${other}`)).status, 403, 'token for a different video')
    const expired = signStreamToken({ assetId: OID, userId: 'aaaaaaaaaaaaaaaaaaaaaaa2' }, cfg, -5)
    const r = await call('GET', `/api/stream/${OID}?token=${expired}`)
    assert.equal(r.status, 403)
    assert.match(r.json.error.message, /expired/)
  })

  it('the session cookie is httpOnly, and Secure/SameSite=None in production', () => {
    const prod = loadConfig(cfgEnv({ NODE_ENV: 'production', BCRYPT_ROUNDS: '12' }))
    assert.equal(prod.auth.cookieSecure, true)
    assert.equal(prod.auth.cookieSameSite, 'none')
    assert.equal(loadConfig(cfgEnv({ COOKIE_SAMESITE: 'none' })).auth.cookieSecure, true, 'SameSite=None implies Secure')
  })
})

describe('production configuration refuses unsafe settings', () => {
  const prod = (extra) => () => loadConfig(cfgEnv({ NODE_ENV: 'production', BCRYPT_ROUNDS: '12', ...extra }))
  it('requires a strong JWT secret and explicit origins', () => {
    assert.throws(prod({ JWT_SECRET: '' }), /JWT_SECRET/)
    assert.throws(prod({ JWT_SECRET: 'short' }), /JWT_SECRET/)
    assert.throws(prod({ CLIENT_ORIGIN: '*' }), /explicit origins/)
    assert.doesNotThrow(prod({}))
  })
  it('does not allow a weak bcrypt cost in production', () => {
    assert.throws(prod({ BCRYPT_ROUNDS: '4' }), /BCRYPT_ROUNDS/)
    assert.throws(prod({ BCRYPT_ROUNDS: '9' }), /BCRYPT_ROUNDS/)
    assert.doesNotThrow(prod({ BCRYPT_ROUNDS: '10' }))
    assert.equal(loadConfig(cfgEnv({ BCRYPT_ROUNDS: '4' })).auth.bcryptRounds, 4, 'fast rounds stay available outside production (tests)')
  })
  it('only believes X-Forwarded-For as far in as the proxies you actually have', () => {
    assert.equal(loadConfig(cfgEnv()).trustProxy, 0, 'development: no proxy')
    assert.equal(prod({})().trustProxy, 1, 'production: Render = one proxy')
    assert.equal(prod({ TRUST_PROXY: '2' })().trustProxy, 2)
    assert.equal(prod({ TRUST_PROXY: 'false' })().trustProxy, 0)
    for (const bad of ['true', '-1', '9', 'lots']) assert.throws(prod({ TRUST_PROXY: bad }), /TRUST_PROXY/, bad)
  })
})

// ---- rate limiting / abuse protection ----
describe('rate limiting', () => {
  const start = async (env, opts) => {
    const c = loadConfig(cfgEnv(env))
    const s = await new Promise((resolve) => { const x = createApp(c, opts).listen(0, () => resolve(x)) })
    return { s, url: `http://127.0.0.1:${s.address().port}` }
  }
  const hit = (url, p, { method = 'GET', headers = {}, body } = {}) =>
    fetch(url + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) })
  const statuses = async (n, fn) => { const out = []; for (let i = 0; i < n; i += 1) out.push((await fn(i)).status); return out }

  it('limits every client of /api, answers 429 as JSON with Retry-After, and keeps health checks working for others', async () => {
    const { s, url } = await start({ RATE_LIMIT_PER_MINUTE: '5' })
    try {
      const codes = await statuses(8, () => hit(url, '/api/health'))
      assert.deepEqual(codes.slice(0, 5), [200, 200, 200, 200, 200])
      assert.ok(codes.slice(5).every((c) => c === 429), codes.join())
      const r = await hit(url, '/api/health')
      assert.equal(r.status, 429)
      assert.ok(r.headers.get('retry-after'))
      assert.deepEqual(Object.keys((await r.json()).error).sort(), ['message', 'status'])
    } finally { s.close() }
  })

  it('writes have a tighter, separate budget than reads', async () => {
    const { s, url } = await start({ RATE_LIMIT_PER_MINUTE: '1000', WRITE_RATE_LIMIT_PER_MINUTE: '3' })
    try {
      const writes = await statuses(6, () => hit(url, '/api/auth/login', { method: 'POST', body: {} }))
      assert.ok(writes.slice(3).every((c) => c === 429), writes.join())
      assert.equal((await hit(url, '/api/health')).status, 200, 'reads are unaffected')
    } finally { s.close() }
  })

  it('login, registration and password-reset requests each have their own brute-force limit', async () => {
    const { s, url } = await start({ LOGIN_ATTEMPTS_PER_15_MIN: '3', REGISTRATIONS_PER_HOUR: '2', RESET_REQUESTS_PER_HOUR: '2' })
    try {
      const login = await statuses(5, () => hit(url, '/api/auth/login', { method: 'POST', body: { email: 'a@b.co', password: 'x' } }))
      assert.ok(login.slice(3).every((c) => c === 429), `login ${login.join()}`)
      const reg = await statuses(4, () => hit(url, '/api/auth/register', { method: 'POST', body: {} }))
      assert.ok(reg.slice(2).every((c) => c === 429), `register ${reg.join()}`)
      const reset = await statuses(4, () => hit(url, '/api/auth/forgot-password', { method: 'POST', body: {} }))
      assert.ok(reset.slice(2).every((c) => c === 429), `reset ${reset.join()}`)
    } finally { s.close() }
  })

  it('video streaming has its own budget that does not use up the normal API allowance', async () => {
    const { s, url } = await start({ RATE_LIMIT_PER_MINUTE: '1000', STREAM_REQUESTS_PER_MINUTE: '3' })
    try {
      const codes = await statuses(6, () => hit(url, `/api/stream/${OID}?token=x`))
      assert.ok(codes.slice(3).every((c) => c === 429), codes.join())
      assert.equal((await hit(url, '/api/health')).status, 200)
    } finally { s.close() }
  })

  it('a client cannot dodge the limit by inventing X-Forwarded-For addresses when no proxy is in front', async () => {
    const { s, url } = await start({ RATE_LIMIT_PER_MINUTE: '3' })
    try {
      const codes = await statuses(8, (i) => hit(url, '/api/health', { headers: { 'x-forwarded-for': `203.0.113.${i}` } }))
      assert.ok(codes.slice(3).every((c) => c === 429), `spoofed header got a fresh allowance every time: ${codes.join()}`)
    } finally { s.close() }
  })
})

describe('public data does not leak internals', () => {
  it('the public catalogue hides video record ids and the approving admin (admins still see everything)', async () => {
    const { projection } = await import('../src/controllers/movieController.js')
    for (const req of [{}, { user: { role: 'user' } }]) {
      const hidden = projection(req)
      assert.match(hidden, /-videoAssets/)
      assert.match(hidden, /-availability\.approvedBy/)
    }
    assert.equal(projection({ user: { role: 'admin' } }), '')
  })

  it('public reviews show only a name and avatar, never an e-mail address', () => {
    assert.match(readFileSync(path.join(SRC, 'controllers', 'reviewController.js'), 'utf8'), /const author = \{ path: 'user', select: 'name avatar' \}/)
  })

  it('user JSON never includes the password hash or reset-token fields', async () => {
    const { User } = await import('../src/models/index.js')
    const u = new User({ name: 'A', email: 'a@b.co', passwordHash: 'hash', passwordResetTokenHash: 'tok', passwordResetExpiresAt: new Date() })
    const json = JSON.stringify(u.toJSON())
    assert.ok(!/hash|tok|passwordReset|tokenVersion/i.test(json.replace(/avatar/g, '')), json)
  })
})
