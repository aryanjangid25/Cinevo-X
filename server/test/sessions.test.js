import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import mongoose from 'mongoose'
import middleware from '../../middleware.js'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { clientKey } from '../src/middleware/rateLimit.js'

const URI = process.env.TEST_MONGODB_URI

describe('logout and known devices', { skip: URI ? false : 'TEST_MONGODB_URI is not set' }, () => {
  let server
  let base
  before(async () => {
    const cfg = loadConfig({ MONGODB_URI: URI, MONGODB_DB_NAME: `cinevo_sessions_${Date.now()}`, JWT_SECRET: 'test-secret-'.repeat(4), BCRYPT_ROUNDS: '4', LOGIN_ATTEMPTS_PER_15_MIN: '2' })
    await connectDb(cfg)
    server = createApp(cfg).listen(0)
    base = `http://127.0.0.1:${server.address().port}/api`
  })
  after(async () => {
    await mongoose.connection.dropDatabase()
    server.close()
    await disconnectDb()
  })

  const call = async (path, { body, cookie, ip = '10.0.0.1', method = 'POST' } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) })
    const cookies = Object.fromEntries(res.headers.getSetCookie().map((c) => [c.split('=')[0], c.split(';')[0]]))
    return { status: res.status, cookies, body: res.status === 204 ? null : await res.json() }
  }
  const account = { name: 'Sam', email: 'sam@t.dev', password: 'Passw0rd1' }
  const me = async (cookie) => (await call('/auth/me', { cookie, method: 'GET' })).body.user

  it('ends only the session that logged out, even for a copied cookie', async () => {
    const phone = (await call('/auth/register', { body: account })).cookies.cv_token
    const laptop = (await call('/auth/login', { body: account })).cookies.cv_token
    assert.equal((await me(phone)).email, account.email)
    assert.equal((await me(phone)).revokedSessions, undefined)
    assert.equal((await call('/auth/logout', { cookie: phone })).status, 204)
    assert.equal(await me(phone), null)
    assert.equal((await me(laptop)).email, account.email)
  })

  it('lets a known browser in while strangers have the account locked', async () => {
    const device = (await call('/auth/login', { body: account })).cookies.cv_device
    for (let i = 0; i < 10; i++) assert.equal((await call('/auth/login', { ip: `198.51.100.${i + 1}`, body: { ...account, password: 'wrong' } })).status, 401)
    assert.equal((await call('/auth/login', { ip: '203.0.113.5', body: account })).status, 429)
    assert.equal((await call('/auth/login', { ip: '203.0.113.6', cookie: device, body: account })).status, 200)
    // the device cookie is not a session
    assert.equal(await me(device.replace('cv_device', 'cv_token')), null)
  })
})

describe('visitor address through the Vercel proxy', () => {
  const key = (headers) => clientKey({ get: (n) => headers[n], ip: '10.9.9.9' })
  const withSecret = (value, work) => {
    const before = process.env.PROXY_SECRET
    if (value === undefined) delete process.env.PROXY_SECRET
    else process.env.PROXY_SECRET = value
    try { return work() } finally {
      if (before === undefined) delete process.env.PROXY_SECRET
      else process.env.PROXY_SECRET = before
    }
  }

  it('is believed only with the shared secret', () => {
    const headers = { 'cf-connecting-ip': '76.76.21.9', 'x-client-ip': '203.0.113.7' }
    withSecret('s3cret', () => {
      assert.equal(key({ ...headers, 'x-proxy-secret': 's3cret' }), '203.0.113.7')
      assert.equal(key({ ...headers, 'x-proxy-secret': 'guess' }), '76.76.21.9')
      assert.equal(key(headers), '76.76.21.9')
    })
    withSecret(undefined, () => assert.equal(key({ ...headers, 'x-proxy-secret': '' }), '76.76.21.9'))
  })

  it('middleware does nothing without the secret, and overwrites forged headers with it', () => {
    const request = new Request('https://site.example/api/movies/trending?page=2', { headers: { 'x-real-ip': '203.0.113.7', 'x-client-ip': '1.2.3.4' } })
    withSecret(undefined, () => assert.equal(middleware(request).headers.get('x-middleware-next'), '1'))
    withSecret('s3cret', () => {
      const res = middleware(request)
      assert.equal(res.headers.get('x-middleware-rewrite'), 'https://cineverse-api-0ys0.onrender.com/api/movies/trending?page=2')
      assert.equal(res.headers.get('x-middleware-request-x-client-ip'), '203.0.113.7')
      assert.equal(res.headers.get('x-middleware-request-x-proxy-secret'), 's3cret')
    })
  })
})
