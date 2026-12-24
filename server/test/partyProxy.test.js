import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, describe, it } from 'node:test'
import { loadConfig } from '../src/config.js'
import { attachPartySocket } from '../src/realtime/party.js'

// Vercel's rewrite forwards /api/socket.io/?… to the API as /api/socket.io?… (no trailing slash).
// Both forms must reach Socket.IO, or the live Watch Party never connects.
describe('Watch Party socket behind a proxy that drops the trailing slash', () => {
  let server
  let io
  let base
  before(async () => {
    server = createServer((_req, res) => res.writeHead(404).end('not socket.io'))
    io = attachPartySocket(server, loadConfig({ CLIENT_ORIGIN: 'https://site.example', JWT_SECRET: 'x'.repeat(40) }))
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(async () => { await io.close() })

  for (const path of ['/api/socket.io/', '/api/socket.io']) {
    it(`answers the handshake at ${path}`, async () => {
      const res = await fetch(`${base}${path}?EIO=4&transport=polling`)
      assert.equal(res.status, 200)
      assert.match(await res.text(), /^0\{"sid"/)
    })
  }
})
