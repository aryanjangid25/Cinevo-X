// Two real Socket.IO clients against a real MongoDB (set TEST_MONGODB_URI).
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { io } from 'socket.io-client'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { Movie, User, WatchParty } from '../src/models/index.js'
import { signSessionToken } from '../src/services/auth.js'
import { attachPartySocket } from '../src/realtime/party.js'

const URI = process.env.TEST_MONGODB_URI

describe('watch party sync', { skip: URI ? false : 'TEST_MONGODB_URI is not set' }, () => {
  let cfg, server, sockets, users, roomId
  const client = (user) => io(`http://127.0.0.1:${server.address().port}`, {
    path: '/api/socket.io', transports: ['polling'], forceNew: true,
    extraHeaders: user ? { authorization: `Bearer ${signSessionToken(user, cfg)}` } : {},
  })
  const ask = (s, event, extra = {}) => s.timeout(5000).emitWithAck(event, { roomId, ...extra })

  before(async () => {
    cfg = loadConfig({ MONGODB_URI: URI, MONGODB_DB_NAME: `cinevo_sync_${Date.now()}`, JWT_SECRET: 'test-secret-'.repeat(4) })
    await connectDb(cfg)
    server = createApp(cfg).listen(0)
    attachPartySocket(server, cfg)
    users = await User.create(['host', 'ann', 'eve'].map((n) => ({ name: `${n} user`, email: `${n}@test.dev` })))
    const movie = await Movie.create({ tmdbId: 11, title: 'Test Film' })
    const room = await WatchParty.create({ code: 'ABCDEFGH', host: users[0]._id, movie: movie._id, status: 'active', participants: [{ user: users[0]._id }, { user: users[1]._id }], expiresAt: Date.now() + 3e6, purgeAt: Date.now() + 9e6 })
    roomId = room.id
    sockets = users.map(client)
  })
  after(async () => {
    sockets.forEach((s) => s.disconnect())
    server.closeAllConnections()
    server.close()
    await mongoose.connection.dropDatabase()
    await disconnectDb()
  })

  it('syncs host actions, refuses everyone else and restores state', async () => {
    const [host, ann, eve] = sockets
    await ask(host, 'playback:join')
    await ask(ann, 'playback:join')
    assert.ok((await ask(eve, 'playback:join')).error)
    for (const [position, playing] of [[10, true], [10, false], [90, true], [5, true]]) {
      const got = new Promise((resolve) => ann.once('playback:state', resolve))
      await ask(host, 'playback:update', { position, playing })
      const state = await got
      assert.equal(state.playing, playing)
      assert.ok(Math.abs(state.position - position) < 1)
    }
    assert.match((await ask(ann, 'playback:update', { position: 50, playing: false })).error, /host/)
    assert.ok((await ask(host, 'playback:update', { position: -1, playing: true })).error)
    ann.disconnect()
    await new Promise((r) => setTimeout(r, 1100))
    const late = client(users[1])
    sockets.push(late)
    const { state } = await ask(late, 'playback:join')
    assert.equal(state.version, 4)
    assert.ok(state.position >= 6)
    const anonymous = client()
    sockets.push(anonymous)
    await new Promise((resolve) => anonymous.once('connect_error', resolve))
  })
})
