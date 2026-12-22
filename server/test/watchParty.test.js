// API tests for Watch Party against a real MongoDB (set TEST_MONGODB_URI).
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { Movie, User, VideoAsset, WatchParty } from '../src/models/index.js'
import { signSessionToken } from '../src/services/auth.js'

const URI = process.env.TEST_MONGODB_URI
let cfg, server, host, ann, bob

async function call(as, method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/watch-party${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(as ? { authorization: `Bearer ${signSessionToken(as, cfg)}` } : {}) },
  })
  return { status: res.status, body: res.status === 204 ? null : await res.json() }
}

describe('watch party API', { skip: URI ? false : 'TEST_MONGODB_URI is not set' }, () => {
  before(async () => {
    cfg = loadConfig({ MONGODB_URI: URI, MONGODB_DB_NAME: `cinevo_party_${Date.now()}`, JWT_SECRET: 'test-secret-'.repeat(4), BCRYPT_ROUNDS: '4' })
    await connectDb(cfg)
    server = createApp(cfg).listen(0)
    ;[host, ann, bob] = await User.create(['host', 'ann', 'bob'].map((n) => ({ name: `${n} user`, email: `${n}@test.dev` })))
    const movie = await Movie.create({ tmdbId: 11, title: 'Test Film', availability: { status: 'available', approvedBy: host._id, approvedAt: new Date() } })
    const asset = await VideoAsset.create({ movie: movie._id, fileName: 'a.mp4', fileSize: 1000, storage: { accountId: 'account1', bucket: 'bkt', objectKey: 'movies/a.mp4', region: 'ap-south-1' } })
    await VideoAsset.updateOne({ _id: asset._id }, { $set: { isActive: true, 'verification.status': 'verified', 'upload.status': 'complete' } })
  })
  after(async () => {
    await mongoose.connection.dropDatabase()
    server.close()
    await disconnectDb()
  })

  it('runs a room from creation to end', async () => {
    assert.equal((await call(null, 'POST', '/rooms', { tmdbId: 11 })).status, 401)
    assert.equal((await call(host, 'POST', '/rooms', { tmdbId: 999 })).status, 422)
    const made = await call(host, 'POST', '/rooms', { tmdbId: 11, password: 'secret', participantLimit: 2 })
    assert.equal(made.status, 201)
    assert.equal(made.body.isHost, true)
    assert.equal(made.body.movie.id, 11)
    const { id, code } = made.body
    const room = `/rooms/${id}`

    assert.equal((await call(ann, 'GET', room)).status, 404)
    assert.equal((await call(ann, 'GET', '/code/nope')).status, 400)
    assert.equal((await call(ann, 'POST', '/join', { code, password: 'wrong' })).status, 403)
    assert.equal((await call(ann, 'POST', '/join', { code, password: 'secret' })).status, 200)
    assert.equal((await call(ann, 'POST', '/join', { code })).body.alreadyJoined, true)
    assert.equal((await call(bob, 'POST', '/join', { code, password: 'secret' })).status, 409)

    for (const [method, path, body] of [['PATCH', room, { isLocked: true }], ['POST', `${room}/start`], ['POST', `${room}/end`], ['DELETE', `${room}/participants/${host.id}`]]) {
      assert.equal((await call(ann, method, path, body)).status, 403, `${method} ${path}`)
    }
    await call(host, 'PATCH', room, { isLocked: true, participantLimit: 5 })
    assert.equal((await call(bob, 'POST', '/join', { code, password: 'secret' })).status, 423)

    assert.equal((await call(host, 'POST', `${room}/start`)).status, 409)
    assert.equal((await call(ann, 'PUT', `${room}/ready`, { ready: true })).body.status, 'ready')
    assert.equal((await call(host, 'POST', `${room}/start`)).body.status, 'active')
    assert.equal((await call(ann, 'POST', `${room}/leave`)).status, 204)
    assert.equal((await call(host, 'POST', `${room}/end`)).body.status, 'ended')
    assert.equal((await call(bob, 'POST', '/join', { code, password: 'secret' })).status, 410)
  })

  it('refuses an expired room', async () => {
    const { body } = await call(host, 'POST', '/rooms', { tmdbId: 11 })
    await WatchParty.updateOne({ _id: body.id }, { expiresAt: new Date(0) })
    assert.equal((await call(bob, 'POST', '/join', { code: body.code })).status, 410)
  })
})
