// Watch Party chat, reactions, presence and notifications: real Socket.IO clients and a real MongoDB (set TEST_MONGODB_URI).
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { io } from 'socket.io-client'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { Movie, PartyMessage, User, VideoAsset, WatchParty } from '../src/models/index.js'
import { signSessionToken } from '../src/services/auth.js'
import { attachPartySocket } from '../src/realtime/party.js'
import { cleanText, createRateLimit } from '../src/services/partyChat.js'

const URI = process.env.TEST_MONGODB_URI
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

describe('watch party chat rules', () => {
  it('cleans text and refuses empty, oversized and non-string input', () => {
    assert.equal(cleanText('  hi\r\n\r\n\r\n\r\nthere \u0007\u202E '), 'hi\n\nthere')
    assert.equal(cleanText('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>') // kept as text; the client never renders HTML
    assert.equal(cleanText('नमस्ते 👨‍👩‍👧'), 'नमस्ते 👨‍👩‍👧') // joiners inside emoji survive
    for (const bad of ['', '   \n ', 'x'.repeat(501), 5, null, {}, ['a']]) assert.equal(cleanText(bad), null)
  })
  it('limits by key over a sliding window', () => {
    let now = 0
    const allow = createRateLimit([[2, 1000]], () => now)
    assert.deepEqual([allow('a'), allow('a'), allow('a'), allow('b')], [true, true, false, true])
    now = 1000
    assert.equal(allow('a'), true)
  })
})

describe('watch party social', { skip: URI ? false : 'TEST_MONGODB_URI is not set' }, () => {
  let cfg, server, movie
  const sockets = []
  const token = (u) => signSessionToken(u, cfg)
  const api = async (user, method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/watch-party${path}`, {
      method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${token(user)}` },
    })
    return { status: res.status, body: res.status === 204 ? null : await res.json() }
  }
  // A client that records everything the server pushes to it.
  const client = async (user) => {
    const s = io(`http://127.0.0.1:${server.address().port}`, { path: '/api/socket.io', transports: ['polling'], forceNew: true, extraHeaders: { authorization: `Bearer ${token(user)}` } })
    sockets.push(s)
    s.got = []
    s.onAny((event, data) => s.got.push([event, data]))
    await new Promise((resolve, reject) => { s.once('connect', resolve); s.once('connect_error', reject) })
    return s
  }
  const ask = (s, event, roomId, extra = {}) => s.timeout(5000).emitWithAck(event, { roomId, ...extra })
  const say = (s, roomId, text, extra = {}) => ask(s, 'chat:send', roomId, { text, clientId: `id-${Math.random().toString(36).slice(2)}`, ...extra })
  const of = (s, event) => s.got.filter(([e]) => e === event).map(([, d]) => d)
  const texts = (s) => of(s, 'chat:message').map((d) => d.message.text)

  let n = 0
  const user = (name) => User.create({ name, email: `${name}-${n += 1}@test.dev` })
  // A fresh room with its own people, so rate limits and history never leak between tests.
  async function party(...names) {
    const people = await Promise.all(names.map(user))
    const made = await api(people[0], 'POST', '/rooms', { tmdbId: 11 })
    assert.equal(made.status, 201)
    for (const p of people.slice(1)) assert.equal((await api(p, 'POST', '/join', { code: made.body.code })).status, 200)
    const clients = []
    for (const p of people) {
      const s = await client(p)
      assert.ok((await ask(s, 'party:join', made.body.id)).messages)
      clients.push(s)
    }
    return { id: made.body.id, code: made.body.code, people, clients }
  }

  before(async () => {
    cfg = loadConfig({ MONGODB_URI: URI, MONGODB_DB_NAME: `cinevo_social_${Date.now()}`, JWT_SECRET: 'test-secret-'.repeat(4), BCRYPT_ROUNDS: '4', WRITE_RATE_LIMIT_PER_MINUTE: '1000' })
    await connectDb(cfg)
    server = createApp(cfg).listen(0)
    attachPartySocket(server, cfg)
    movie = await Movie.create({ tmdbId: 11, title: 'Test Film', availability: { status: 'available', approvedBy: new mongoose.Types.ObjectId(), approvedAt: new Date() } })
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

  it('delivers chat to the room only, keeps history, and ignores a repeated submission', async () => {
    const a = await party('asha', 'bina')
    const b = await party('chet', 'dev')
    const [asha, bina] = a.clients
    const sent = await say(asha, a.id, 'hello room A', { clientId: 'same-submission' })
    assert.equal(sent.message.name, 'asha')
    assert.ok(sent.message.at)
    await say(asha, a.id, 'hello room A', { clientId: 'same-submission' })
    await sleep(200)
    assert.equal(texts(bina).filter((t) => t === 'hello room A').length, 1)
    assert.equal(await PartyMessage.countDocuments({ room: a.id, kind: 'chat' }), 1)
    for (const s of b.clients) assert.ok(!texts(s).includes('hello room A'))
    const late = await client(a.people[1])
    const { messages } = await ask(late, 'party:join', a.id)
    assert.deepEqual(messages.filter((m) => m.kind === 'chat').map((m) => m.text), ['hello room A'])
    assert.ok(!(await ask(b.clients[0], 'party:join', b.id)).messages.some((m) => m.text === 'hello room A'))
  })

  it('refuses outsiders, forged rooms, bad payloads and guest announcements', async () => {
    const a = await party('esha', 'farid')
    const b = await party('gita', 'hari')
    const outsider = b.clients[0]
    for (const [event, extra] of [['party:join', {}], ['chat:send', { text: 'x', clientId: 'abcdefgh' }], ['reaction:send', { reaction: 'love' }]]) {
      assert.match((await ask(outsider, event, a.id, extra)).error, /not available/i, event)
    }
    const [host, guest] = a.clients
    for (const roomId of [{ $ne: null }, 'nope', undefined, ['x']]) assert.ok((await ask(guest, 'chat:send', roomId, { text: 'x', clientId: 'abcdefgh' })).error)
    assert.ok((await host.timeout(5000).emitWithAck('party:join', null)).error)
    host.emit('chat:send', { roomId: a.id }) // no acknowledgement: ignored
    for (const text of ['', 'x'.repeat(501), { $gt: '' }]) assert.ok((await say(host, a.id, text)).error)
    assert.match((await say(guest, a.id, 'listen up', { announcement: true })).error, /host/i)
    assert.equal((await say(host, a.id, 'starting soon', { announcement: true })).message.kind, 'announcement')
    assert.ok((await ask(guest, 'reaction:send', a.id, { reaction: '<script>' })).error)
    for (const s of b.clients) assert.ok(!texts(s).includes('starting soon'))
  })

  it('broadcasts simultaneous reactions to the whole room without storing them, and rate limits both', async () => {
    const a = await party('indu', 'jai')
    const b = await party('kiran', 'lata')
    const [indu, jai] = a.clients
    const before = await PartyMessage.countDocuments({ room: a.id })
    await Promise.all([ask(indu, 'reaction:send', a.id, { reaction: 'love' }), ask(jai, 'reaction:send', a.id, { reaction: 'popcorn' })])
    await sleep(200)
    for (const s of a.clients) assert.deepEqual(of(s, 'reaction:received').map((r) => r.reaction).sort(), ['love', 'popcorn'])
    for (const s of b.clients) assert.equal(of(s, 'reaction:received').length, 0)
    assert.equal(await PartyMessage.countDocuments({ room: a.id }), before)
    const spam = []
    for (let i = 0; i < 10; i += 1) spam.push(await ask(indu, 'reaction:send', a.id, { reaction: 'fire' }))
    assert.equal(spam.filter((r) => r.ok).length, 7) // 8 in ten seconds, one already used
    assert.ok(spam.at(-1).limited)
    const second = await client(a.people[0]) // another tab does not get a fresh budget
    assert.ok((await ask(second, 'reaction:send', a.id, { reaction: 'fire' })).limited)
    const chats = []
    for (let i = 0; i < 7; i += 1) chats.push(await say(jai, a.id, `m${i}`))
    assert.equal(chats.filter((r) => r.message).length, 5)
    assert.ok(chats.at(-1).limited)
  })

  it('announces room changes once, and reconnecting adds no participant or notice', async () => {
    const a = await party('mala', 'neel')
    const [host, neel] = a.people
    const [hostSocket, neelSocket] = a.clients
    const room = `/rooms/${a.id}`
    await Promise.all([api(neel, 'PUT', `${room}/ready`, { ready: true }), api(neel, 'PUT', `${room}/ready`, { ready: true })])
    await api(host, 'PATCH', room, { isLocked: true })
    await api(host, 'PATCH', room, { isLocked: true })
    await api(host, 'PATCH', room, { isLocked: false })
    neelSocket.disconnect()
    await sleep(300)
    assert.equal(of(hostSocket, 'participant:presence').at(-1).presence[neel.id], 'reconnecting')
    const again = await client(neel)
    const { messages, presence } = await ask(again, 'party:join', a.id)
    assert.equal(presence[neel.id], 'connected')
    const system = messages.filter((m) => m.kind === 'system').map((m) => m.text)
    assert.deepEqual(system, ['neel joined the party.', 'Everyone is ready.', 'The host locked the room.', 'The host unlocked the room.'])
    assert.equal((await api(host, 'GET', room)).body.participants.length, 2)
    again.disconnect()
    await sleep(15_600)
    assert.equal(of(hostSocket, 'participant:presence').at(-1).presence[neel.id], 'disconnected')
  })

  it('transfers the host, removes people and records attendance, checking permissions on the server', async () => {
    const a = await party('omar', 'pia', 'qadir')
    const [omar, pia, qadir] = a.people
    const [omarS, piaS, qadirS] = a.clients
    const room = `/rooms/${a.id}`
    assert.equal((await api(pia, 'POST', `${room}/host`, { userId: pia.id })).status, 403)
    assert.equal((await api(pia, 'DELETE', `${room}/participants/${qadir.id}`)).status, 403)
    assert.equal((await api(omar, 'POST', `${room}/host`, { userId: { $ne: null } })).status, 400)
    assert.equal((await api(omar, 'POST', `${room}/host`, { userId: omar.id })).status, 400)
    const stranger = await user('stranger')
    assert.equal((await api(omar, 'POST', `${room}/host`, { userId: stranger.id })).status, 404)
    assert.equal((await api(stranger, 'POST', `${room}/host`, { userId: stranger.id })).status, 404)

    await api(pia, 'PUT', `${room}/ready`, { ready: true })
    await api(qadir, 'PUT', `${room}/ready`, { ready: true })
    assert.equal((await api(omar, 'POST', `${room}/start`)).status, 200)
    assert.equal((await ask(omarS, 'playback:update', a.id, { position: 1, playing: true })).state.playing, true)

    const moved = await api(omar, 'POST', `${room}/host`, { userId: pia.id })
    assert.equal(moved.status, 200)
    assert.equal(moved.body.isHost, false)
    assert.ok((await ask(omarS, 'playback:update', a.id, { position: 2, playing: false })).error)
    assert.ok((await ask(piaS, 'playback:update', a.id, { position: 2, playing: false })).state)
    assert.match((await say(omarS, a.id, 'still host?', { announcement: true })).error, /host/i)

    assert.equal((await api(pia, 'DELETE', `${room}/participants/${qadir.id}`)).status, 200)
    await sleep(300)
    assert.equal(of(qadirS, 'party:removed')[0].reason, 'removed')
    const count = qadirS.got.length
    await say(piaS, a.id, 'after removal')
    await ask(piaS, 'reaction:send', a.id, { reaction: 'clap' })
    await ask(piaS, 'playback:update', a.id, { position: 3, playing: true })
    await sleep(300)
    assert.equal(qadirS.got.length, count, 'a removed user receives nothing more')
    assert.ok((await say(qadirS, a.id, 'let me in')).error)
    assert.equal((await api(qadir, 'POST', '/join', { code: a.code })).status, 403)

    assert.equal((await api(pia, 'POST', `${room}/end`)).status, 200)
    const ended = (await api(omar, 'GET', room)).body
    assert.equal(ended.status, 'ended')
    assert.deepEqual(ended.attendees.map((x) => x.name).sort(), ['omar', 'pia', 'qadir'])
    assert.ok(ended.startedAt && ended.endedAt)
    assert.ok((await say(omarS, a.id, 'bye')).error)
    const system = (await PartyMessage.find({ room: a.id, kind: 'system' }).sort({ _id: 1 }).lean()).map((m) => m.text)
    assert.deepEqual(system.slice(-4), ['The party has started.', 'pia is now the host.', 'qadir was removed by the host.', 'The host ended the party.'])
    assert.equal((await WatchParty.findById(a.id)).participants.length, 2)
  })

  it('hands over and says so when the host leaves', async () => {
    const a = await party('ravi', 'sana')
    assert.equal((await api(a.people[0], 'POST', `/rooms/${a.id}/leave`)).status, 204)
    await sleep(300)
    assert.deepEqual(texts(a.clients[1]).slice(-2), ['ravi left the party.', 'sana is now the host.'])
    assert.equal(of(a.clients[1], 'host:changed').length, 1)
    assert.ok((await say(a.clients[0], a.id, 'gone')).error)
  })
})
