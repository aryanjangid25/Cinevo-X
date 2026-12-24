// Watch Party failure cases: host disconnects, revoked sessions, hostile input. Needs TEST_MONGODB_URI.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { io } from 'socket.io-client'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { Movie, PartyMessage, User, VideoAsset, WatchParty } from '../src/models/index.js'
import { signSessionToken } from '../src/services/auth.js'
import { MAX_SOCKETS_PER_USER, attachPartySocket } from '../src/realtime/party.js'
import { isConnected } from '../src/realtime/social.js'

const URI = process.env.TEST_MONGODB_URI
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const GRACE = 1500

describe('watch party reliability', { skip: URI ? false : 'TEST_MONGODB_URI is not set' }, () => {
  let cfg, server
  const sockets = []
  const token = (u) => signSessionToken(u, cfg)
  const api = async (user, method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/watch-party${path}`, {
      method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', ...(user && { authorization: `Bearer ${token(user)}` }) },
    })
    const text = await res.text()
    return { status: res.status, text, body: text && JSON.parse(text) }
  }
  const connect = (user) => {
    const s = io(`http://127.0.0.1:${server.address().port}`, { path: '/api/socket.io', transports: ['polling'], forceNew: true, extraHeaders: { authorization: `Bearer ${token(user)}` } })
    sockets.push(s)
    return new Promise((resolve) => { s.once('connect', () => resolve(s)); s.once('connect_error', (err) => resolve(err)) })
  }
  const ask = (s, event, roomId, extra = {}) => s.timeout(5000).emitWithAck(event, { roomId, ...extra })
  let n = 0
  const user = (name) => User.create({ name, email: `${name}-${n += 1}@test.dev` })
  async function room(...names) {
    const people = await Promise.all(names.map(user))
    const made = await api(people[0], 'POST', '/rooms', { tmdbId: 11 })
    assert.equal(made.status, 201, made.text)
    for (const p of people.slice(1)) assert.equal((await api(p, 'POST', '/join', { code: made.body.code })).status, 200)
    return { id: made.body.id, code: made.body.code, people }
  }

  before(async () => {
    cfg = loadConfig({ MONGODB_URI: URI, MONGODB_DB_NAME: `cinevo_rel_${Date.now()}`, JWT_SECRET: 'test-secret-'.repeat(4), BCRYPT_ROUNDS: '4', WRITE_RATE_LIMIT_PER_MINUTE: '1000', RATE_LIMIT_PER_MINUTE: '1000' })
    cfg.partyHostGraceMs = GRACE
    cfg.partySessionCheckMs = 300
    await connectDb(cfg)
    server = createApp(cfg).listen(0)
    attachPartySocket(server, cfg)
    const movie = await Movie.create({ tmdbId: 11, title: 'Test Film', availability: { status: 'available', approvedBy: new mongoose.Types.ObjectId(), approvedAt: new Date() } })
    const asset = await VideoAsset.create({ movie: movie._id, fileName: 'a.mp4', fileSize: 1000, storage: { accountId: 'account1', bucket: 'bkt', objectKey: 'movies/a.mp4', region: 'ap-south-1' } })
    await VideoAsset.updateOne({ _id: asset._id }, { $set: { isActive: true, 'verification.status': 'verified', 'upload.status': 'complete' } })
  })
  after(async () => {
    sockets.forEach((s) => s.disconnect())
    server.closeAllConnections()
    server.close()
    await mongoose.connection.dropDatabase()
    await disconnectDb()
  })

  it('keeps a briefly absent host, then hands over once, and the old host returns as a participant', async () => {
    const r = await room('hema', 'ivan', 'jaya')
    const [host, ivan, jaya] = r.people
    const path = `/rooms/${r.id}`
    assert.equal((await api(ivan, 'GET', path)).body.participants[0].isHost, true, 'still the host inside the grace period')
    await sleep(Math.max(GRACE, GRACE - process.uptime() * 1000) + 300)
    await api(ivan, 'GET', path) // seen first, so which member takes over does not depend on request timing
    await Promise.all([api(ivan, 'GET', path), api(jaya, 'GET', path), api(ivan, 'GET', path)])
    const view = (await api(ivan, 'GET', path)).body
    assert.equal(view.isHost, true)
    assert.equal(view.participants.filter((p) => p.isHost).length, 1)
    assert.equal(await PartyMessage.countDocuments({ room: r.id, text: /host was disconnected/ }), 1)
    const back = (await api(host, 'GET', path)).body
    assert.equal(back.isHost, false)
    assert.equal(back.participants.length, 3)
  })

  it('does not replace a host who holds a live connection', async () => {
    const r = await room('kavi', 'lina')
    const [host, lina] = r.people
    const s = await connect(host)
    await ask(s, 'party:join', r.id)
    await sleep(GRACE + 300)
    assert.equal((await api(lina, 'GET', `/rooms/${r.id}`)).body.isHost, false)
  })

  it('hands a leaving host\'s room to someone who is actually there', async () => {
    const r = await room('mira', 'gone', 'here')
    const [host, gone, here] = r.people
    await sleep(GRACE + 300)
    await api(host, 'GET', `/rooms/${r.id}`)
    await api(here, 'GET', `/rooms/${r.id}`)
    await api(host, 'POST', `/rooms/${r.id}/leave`)
    assert.equal(String((await WatchParty.findById(r.id)).host), here.id)
    assert.notEqual(here.id, gone.id)
  })

  it('cuts off a revoked session and limits connections per account', async () => {
    const r = await room('nina', 'omar')
    const [, omar] = r.people
    const s = await connect(omar)
    await ask(s, 'party:join', r.id)
    const expired = new Promise((resolve) => s.once('session:expired', resolve))
    await User.updateOne({ _id: omar._id }, { $inc: { tokenVersion: 1 } })
    await expired
    await sleep(100)
    assert.equal(s.connected, false)
    assert.equal((await connect(omar)).message, 'unauthorized')

    const many = await user('tabs')
    const open = []
    for (let i = 0; i < MAX_SOCKETS_PER_USER; i += 1) open.push(await connect(many))
    assert.ok(open.every((x) => x.connected))
    assert.equal((await connect(many)).message, 'too many connections')
    open[0].disconnect()
    await sleep(200)
    assert.equal((await connect(many)).connected, true)
  })

  it('answers hostile payloads with a client error and no internal detail', async () => {
    const r = await room('pari', 'qasim')
    const [host, guest] = r.people
    const outsider = await user('outsider')
    const cases = [
      [outsider, 'POST', '/join', { code: [r.code] }], [outsider, 'POST', '/join', { code: { $ne: null } }],
      [outsider, 'POST', '/join', { code: r.code, password: ['aaaa'] }], [outsider, 'POST', '/join', [{ code: r.code }]],
      [host, 'POST', '/rooms', { tmdbId: [11] }], [host, 'POST', '/rooms', { tmdbId: 11, password: { a: 1 } }],
      [host, 'PATCH', `/rooms/${r.id}`, { isLocked: [true] }], [host, 'PATCH', `/rooms/${r.id}`, { participantLimit: [5] }],
      [host, 'POST', `/rooms/${r.id}/host`, { userId: [guest.id] }], [guest, 'PUT', `/rooms/${r.id}/ready`, { ready: [true] }],
      [host, 'DELETE', `/rooms/${r.id}/participants/not-an-id`], [guest, 'GET', '/rooms/%7B%24ne%3A1%7D'],
    ]
    for (const [who, method, path, body] of cases) {
      const res = await api(who, method, path, body)
      assert.ok(res.status >= 400 && res.status < 500, `${method} ${path} ${JSON.stringify(body)} -> ${res.status}`)
      assert.ok(!/at .*\.js|Mongo|Cast|stack/i.test(res.text), res.text)
    }
    assert.equal((await api(null, 'GET', `/rooms/${r.id}`)).status, 401)
    const stored = await WatchParty.findById(r.id)
    assert.equal(stored.isLocked, false)
    assert.equal(stored.participants.length, 2)
  })

  it('does not count a tab that closed while it was still joining', async () => {
    const r = await room('rana', 'sami')
    const [host] = r.people
    const s = await connect(host)
    s.emit('party:join', { roomId: r.id }, () => {})
    s.disconnect()
    await sleep(500)
    assert.equal(isConnected(r.id, host.id), false)
  })

  it('ends live connections on sign-out', async () => {
    const r = await room('tara', 'uma')
    const [, uma] = r.people
    const s = await connect(uma)
    await ask(s, 'party:join', r.id)
    const gone = new Promise((resolve) => s.once('disconnect', resolve))
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${token(uma)}` } })
    assert.equal(res.status, 204)
    assert.equal(await gone, 'io server disconnect')
  })

  it('slows down password guessing per account without blocking others', async () => {
    const owner = await user('owner')
    const made = await api(owner, 'POST', '/rooms', { tmdbId: 11, password: 'right-one' })
    const [guesser, friend] = [await user('guesser'), await user('friend')]
    const results = []
    for (let i = 0; i < 17; i += 1) results.push((await api(guesser, 'POST', '/join', { code: made.body.code, password: `wrong-${i}` })).status)
    assert.deepEqual([...new Set(results)], [403, 429])
    assert.equal((await api(friend, 'POST', '/join', { code: made.body.code, password: 'right-one' })).status, 200)
  })
})
