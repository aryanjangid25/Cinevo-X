import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import express from 'express'
import { createAuthRouter } from '../src/routes/auth.js'
import { clientKey } from '../src/middleware/rateLimit.js'

// Only the limiters are under test: an invalid password is rejected by validation (400), which counts as a failure.
describe('login brute-force limits', () => {
  let server
  let base
  before(async () => {
    const app = express()
    app.use(express.json())
    app.use('/auth', createAuthRouter({ config: { auth: { loginAttemptsPer15Min: 3, registrationsPerHour: 99, resetRequestsPerHour: 99 } } }))
    app.use((err, _req, res, _next) => res.status(err.status ?? 500).end())
    server = app.listen(0)
    await new Promise((r) => server.once('listening', r))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(() => server.close())

  const attempt = async (ip, email) => (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ email }) })).status

  it('blocks one source on one account without locking out others behind the same address', async () => {
    for (let i = 0; i < 3; i++) assert.equal(await attempt('203.0.113.1', 'a@t.dev'), 400)
    assert.equal(await attempt('203.0.113.1', ' A@T.dev '), 429)
    assert.equal(await attempt('203.0.113.1', 'b@t.dev'), 400)
  })

  it('limits guesses on one account spread over many addresses', async () => {
    for (let i = 0; i < 15; i++) assert.equal(await attempt(`198.51.100.${i + 1}`, 'c@t.dev'), 400)
    assert.equal(await attempt('198.51.100.200', 'c@t.dev'), 429)
  })

  it('limits one source trying many accounts', async () => {
    for (let i = 0; i < 30; i++) assert.equal(await attempt('203.0.113.9', `u${i}@t.dev`), 400)
    assert.equal(await attempt('203.0.113.9', 'last@t.dev'), 429)
  })

  it('treats one IPv6 network as one source', () => {
    const key = (ip) => clientKey({ get: () => ip })
    assert.equal(key('2001:db8:1:1::1'), key('2001:db8:1:1::ffff'))
    assert.notEqual(key('2001:db8:1:1::1'), key('2001:db8:2:1::1'))
  })
})
