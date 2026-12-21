// Phase 8: admin dashboard API, user management safeguards and the featured flag. Real MongoDB (TEST_MONGODB_URI),
// mocked TMDB and in-memory S3, exactly like db.test.js.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { Movie, UploadLog, User, VideoAsset, WatchHistory } from '../src/models/index.js'
import { hashPassword, signSessionToken } from '../src/services/auth.js'
import { createStorage } from '../src/storage/index.js'
import { startMockTmdb } from './mockTmdb.js'
import { createFakeS3, ENV_ACCOUNT1 } from './fakeS3.js'

const URI = process.env.TEST_MONGODB_URI
const skip = URI ? false : 'TEST_MONGODB_URI is not set - skipping database tests'
const PASSWORD = 'Passw0rd-admin'
const GB = 1024 ** 3

let mock, server, base, cfg
let admin, admin2, alice, bob

const env = (extra = {}) => ({
  TMDB_BASE_URL: mock.url, TMDB_READ_ACCESS_TOKEN: 'test-token', CLIENT_ORIGIN: 'http://app.test',
  MONGODB_URI: URI, JWT_SECRET: 'test-secret-'.repeat(4), BCRYPT_ROUNDS: '4', RATE_LIMIT_PER_MINUTE: '10000', WRITE_RATE_LIMIT_PER_MINUTE: '10000', ...extra,
})

async function call(method, path, { as, body } = {}) {
  const headers = {}
  if (as) headers.authorization = `Bearer ${signSessionToken(as, cfg)}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}
const get = (path, o) => call('GET', path, o)
const patch = (path, body, o) => call('PATCH', path, { ...o, body })
const post = (path, body, o) => call('POST', path, { ...o, body })

const verifiedAsset = (movie, key, extra = {}) => ({
  movie: movie._id, fileName: `${key}.mp4`, fileSize: 1000, storage: { accountId: 'account1', bucket: 'cineverse-videos-1', objectKey: `movies/${key}.mp4` },
  quality: '1080p', durationSeconds: 7200, hasAudio: true, verification: { status: 'verified', verifiedAt: new Date() }, isActive: true, ...extra,
})

describe('admin dashboard API', { skip }, () => {
  before(async () => {
    mock = await startMockTmdb()
    cfg = loadConfig(env({ MONGODB_DB_NAME: `cineverse_test_admin_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, ...ENV_ACCOUNT1, S3_ACCOUNT1_STORAGE_LIMIT_GB: '1' }))
    await connectDb(cfg)
    const storage = createStorage(cfg.storage, { clientFactory: createFakeS3().clientFactory })
    server = await new Promise((resolve) => { const s = createApp(cfg, { storage }).listen(0, () => resolve(s)) })
    base = `http://127.0.0.1:${server.address().port}`
    const passwordHash = await hashPassword(PASSWORD, cfg)
    ;[admin, admin2, alice, bob] = await User.create([
      { name: 'Ada Admin', email: 'ada@test.dev', role: 'admin', passwordHash },
      { name: 'Ben Admin', email: 'ben@test.dev', role: 'admin', passwordHash },
      { name: 'Alice', email: 'alice@test.dev', passwordHash, lastLoginAt: new Date() },
      { name: 'Bob', email: 'bob@test.dev', passwordHash, status: 'suspended' },
    ])
  })

  after(async () => {
    server?.close()
    await mongoose.connection.dropDatabase()
    await disconnectDb()
    await mock?.close()
  })

  describe('access control', () => {
    const endpoints = ['/api/admin/overview', '/api/admin/analytics', '/api/admin/movies', '/api/admin/tmdb/1001/images', `/api/users/${new mongoose.Types.ObjectId()}`]
    for (const path of endpoints) {
      it(`${path.replace(/[0-9a-f]{24}/, ':id')} needs sign-in and the admin role`, async () => {
        assert.equal((await get(path)).status, 401)
        assert.equal((await get(path, { as: alice })).status, 403)
      })
    }
    it('PATCH /api/users/:id is admin only', async () => {
      assert.equal((await patch(`/api/users/${bob.id}`, { status: 'active' })).status, 401)
      assert.equal((await patch(`/api/users/${bob.id}`, { status: 'active' }, { as: alice })).status, 403)
    })
    it('does not cache dashboard data', async () => {
      const res = await fetch(`${base}/api/admin/overview`, { headers: { authorization: `Bearer ${signSessionToken(admin, cfg)}` } })
      assert.match(res.headers.get('cache-control'), /no-store/)
    })
  })

  describe('overview', () => {
    let live, hidden
    before(async () => {
      live = await Movie.create({ tmdbId: 7001, title: 'Live Movie', releaseYear: 2020, playCount: 12, featured: true, availability: { status: 'available', approvedBy: admin._id, approvedAt: new Date() } })
      hidden = await Movie.create({ tmdbId: 7002, title: 'Hidden Movie', releaseYear: 2021, playCount: 3 })
      await VideoAsset.create([
        verifiedAsset(live, 'live'),
        { ...verifiedAsset(hidden, 'pending'), quality: 'unknown', durationSeconds: undefined, hasAudio: undefined, verification: { status: 'pending' }, isActive: false },
      ])
      await UploadLog.create({ action: 'upload', status: 'failed', fileName: 'broken.mp4', message: 'Network lost' })
    })

    it('counts users, movies, videos, plays and storage from the database', async () => {
      const { status, body } = await get('/api/admin/overview', { as: admin })
      assert.equal(status, 200)
      assert.equal(body.users.total, 4)
      assert.equal(body.users.admins, 2)
      assert.equal(body.users.suspended, 1)
      assert.equal(body.users.active, 3)
      assert.equal(body.movies.total, 2)
      assert.equal(body.movies.available, 1)
      assert.equal(body.movies.unavailable, 1)
      assert.equal(body.movies.featured, 1)
      assert.equal(body.videos.total, 2)
      assert.equal(body.videos.playable, 1)
      assert.equal(body.videos.awaitingVerification, 1)
      assert.equal(body.plays.total, 15)
      assert.equal(body.storage.totalBytes, 2000)
      assert.equal(body.storage.files, 2)
      assert.equal(body.failedUploadsLast7Days, 1)
      assert.equal(body.recentUploads.length, 2)
      assert.equal(body.recentUploads[0].movie.title, 'Hidden Movie') // newest first
    })

    it('never includes credentials, bucket names, object keys or password data', async () => {
      const text = JSON.stringify((await get('/api/admin/overview', { as: admin })).body)
      for (const secret of ['objectKey', 'cineverse-videos-1', 'passwordHash', 'secret', 'accessKey', 'uploadId']) {
        assert.equal(text.toLowerCase().includes(secret.toLowerCase()), false, `leaked ${secret}`)
      }
    })

    it('raises a storage alert when an account is nearly full', async () => {
      const big = await VideoAsset.create(verifiedAsset(hidden, 'big', { fileSize: Math.round(0.97 * GB), isActive: false, verification: { status: 'pending' }, quality: 'unknown', durationSeconds: undefined }))
      const { body } = await get('/api/admin/overview', { as: admin })
      assert.equal(body.storage.alerts.length, 1)
      assert.equal(body.storage.alerts[0].accountId, 'account1')
      assert.ok(['critical', 'warning'].includes(body.storage.alerts[0].level))
      await big.deleteOne()
    })
  })

  describe('movie management', () => {
    it('lists every movie with video counts, filters and sorts', async () => {
      const all = (await get('/api/admin/movies', { as: admin })).body
      assert.equal(all.total, 2)
      const live = all.results.find((m) => m.title === 'Live Movie')
      assert.equal(live.videoCount, 1)
      assert.equal(live.playableVideoCount, 1)
      assert.equal(live.videoAssets, undefined)
      const hidden = all.results.find((m) => m.title === 'Hidden Movie')
      assert.equal(hidden.playableVideoCount, 0)

      assert.deepEqual((await get('/api/admin/movies?availability=unavailable', { as: admin })).body.results.map((m) => m.title), ['Hidden Movie'])
      assert.deepEqual((await get('/api/admin/movies?featured=true', { as: admin })).body.results.map((m) => m.title), ['Live Movie'])
      assert.deepEqual((await get('/api/admin/movies?q=hidd', { as: admin })).body.results.map((m) => m.title), ['Hidden Movie'])
      assert.deepEqual((await get('/api/admin/movies?sort=plays', { as: admin })).body.results.map((m) => m.title), ['Live Movie', 'Hidden Movie'])
      assert.equal((await get('/api/admin/movies?sort=nonsense', { as: admin })).status, 400)
    })

    it('shows search text literally (regex characters are escaped)', async () => {
      assert.equal((await get('/api/admin/movies?q=.*', { as: admin })).body.total, 0)
    })

    it('a movie flagged featured is returned by the public featured query; unfeaturing removes it', async () => {
      const hidden = await Movie.findOne({ tmdbId: 7002 })
      assert.equal((await patch(`/api/catalog/movies/${hidden.id}`, { featured: true }, { as: admin })).status, 200)
      const featured = (await get('/api/catalog/movies?featured=true&limit=10')).body.results.map((m) => m.title).sort()
      assert.deepEqual(featured, ['Hidden Movie', 'Live Movie'])
      await patch(`/api/catalog/movies/${hidden.id}`, { featured: false }, { as: admin })
      assert.deepEqual((await get('/api/catalog/movies?featured=true')).body.results.map((m) => m.title), ['Live Movie'])
    })

    it('imports a TMDB movie, edits its genres and poster, then refuses to delete a movie that still has a video', async () => {
      const imported = await post('/api/catalog/movies/import', { tmdbId: 1005 }, { as: admin })
      assert.equal(imported.status, 201)
      const edited = await patch(`/api/catalog/movies/${imported.body.id}`, { title: 'Renamed', posterPath: '/poster1005x2.jpg', genres: [{ tmdbId: 35, name: 'Comedy' }] }, { as: admin })
      assert.equal(edited.status, 200)
      assert.equal(edited.body.posterPath, '/poster1005x2.jpg')
      assert.deepEqual(edited.body.genres, [{ tmdbId: 35, name: 'Comedy' }])
      assert.equal((await patch(`/api/catalog/movies/${imported.body.id}`, { posterPath: 'https://evil.test/x.jpg' }, { as: admin })).status, 400)

      const live = await Movie.findOne({ tmdbId: 7001 })
      assert.equal((await call('DELETE', `/api/catalog/movies/${live.id}`, { as: admin })).status, 409)
      assert.equal((await call('DELETE', `/api/catalog/movies/${imported.body.id}`, { as: admin })).status, 204)
    })

    it('offers TMDB posters and backdrops, dropping malformed paths', async () => {
      const { status, body } = await get('/api/admin/tmdb/1005/images', { as: admin })
      assert.equal(status, 200)
      assert.deepEqual(body.posters.map((p) => p.path), ['/poster1005x1.jpg', '/poster1005x2.jpg'])
      assert.equal(body.backdrops.length, 1)
      assert.equal((await get('/api/admin/tmdb/999999/images', { as: admin })).status, 404)
      assert.equal((await get('/api/admin/tmdb/abc/images', { as: admin })).status, 400)
    })
  })

  describe('analytics', () => {
    before(async () => {
      const now = new Date()
      await WatchHistory.create([
        { user: alice._id, tmdbId: 7001, title: 'Live Movie', positionSeconds: 100, durationSeconds: 7200, lastWatchedAt: now },
        { user: admin._id, tmdbId: 7001, title: 'Live Movie', positionSeconds: 7200, durationSeconds: 7200, completed: true, lastWatchedAt: new Date(now - 3 * 86_400_000) },
      ])
      await User.updateOne({ _id: admin2._id }, { lastLoginAt: new Date(now - 20 * 86_400_000) })
    })

    it('reports totals, most watched titles, active users and a mixed recent-activity feed', async () => {
      const { status, body } = await get('/api/admin/analytics', { as: admin })
      assert.equal(status, 200)
      assert.equal(body.totalPlays, 15)
      assert.equal(body.titlesWithPlays, 2)
      assert.deepEqual(body.mostWatched.map((m) => [m.title, m.plays]), [['Live Movie', 12], ['Hidden Movie', 3]])
      assert.equal(body.mostWatched[0].viewers, 2)
      assert.equal(body.mostWatched[0].finished, 1)
      assert.deepEqual(body.activeUsers, { last24Hours: 1, last7Days: 2, last30Days: 3 })
      const types = new Set(body.recentActivity.map((a) => a.type))
      assert.deepEqual([...types].sort(), ['signup', 'video', 'watch'])
      const times = body.recentActivity.map((a) => +new Date(a.at))
      assert.deepEqual(times, [...times].sort((a, b) => b - a))
    })
  })

  describe('user management', () => {
    it('shows account details with activity counts and no secrets', async () => {
      const { status, body } = await get(`/api/users/${alice.id}`, { as: admin })
      assert.equal(status, 200)
      assert.equal(body.user.email, 'alice@test.dev')
      assert.equal(body.stats.history, 1)
      assert.equal(body.stats.watchlist, 0)
      assert.ok(body.stats.lastWatchedAt)
      assert.equal(JSON.stringify(body).includes('passwordHash'), false)
      assert.equal((await get('/api/users/not-an-id', { as: admin })).status, 400)
      assert.equal((await get(`/api/users/${new mongoose.Types.ObjectId()}`, { as: admin })).status, 404)
    })

    it('lists, searches and filters users', async () => {
      assert.equal((await get('/api/users?status=suspended', { as: admin })).body.total, 1)
      assert.equal((await get('/api/users?role=admin', { as: admin })).body.total, 2)
      assert.equal((await get('/api/users?q=ali', { as: admin })).body.results[0].name, 'Alice')
    })

    it('refuses to change your own role or status', async () => {
      assert.equal((await patch(`/api/users/${admin.id}`, { status: 'suspended' }, { as: admin })).status, 409)
      assert.equal((await patch(`/api/users/${admin.id}`, { role: 'user', password: PASSWORD }, { as: admin })).status, 409)
      assert.equal((await User.findById(admin.id)).role, 'admin')
    })

    it('rejects empty and invalid changes and unknown users', async () => {
      assert.equal((await patch(`/api/users/${alice.id}`, {}, { as: admin })).status, 400)
      assert.equal((await patch(`/api/users/${alice.id}`, { role: 'superuser' }, { as: admin })).status, 400)
      assert.equal((await patch(`/api/users/${alice.id}`, { status: 'banned' }, { as: admin })).status, 400)
      assert.equal((await patch(`/api/users/${new mongoose.Types.ObjectId()}`, { status: 'active' }, { as: admin })).status, 404)
    })

    it('suspending signs the person out everywhere, blocks login, and old sessions stay dead after reactivation', async () => {
      const oldSession = { as: alice } // token issued while she was active
      assert.equal((await get('/api/users/me', oldSession)).status, 200)

      const suspended = await patch(`/api/users/${alice.id}`, { status: 'suspended' }, { as: admin })
      assert.equal(suspended.status, 200)
      assert.equal(suspended.body.user.status, 'suspended')
      assert.equal((await get('/api/users/me', oldSession)).status, 401)
      const login = await post('/api/auth/login', { email: 'alice@test.dev', password: PASSWORD })
      assert.ok([401, 403].includes(login.status))

      const reactivated = await patch(`/api/users/${alice.id}`, { status: 'active' }, { as: admin })
      assert.equal(reactivated.body.user.status, 'active')
      assert.equal((await get('/api/users/me', oldSession)).status, 401, 'a token from before the suspension must not come back to life')
      assert.equal((await post('/api/auth/login', { email: 'alice@test.dev', password: PASSWORD })).status, 200)
    })

    it('changing a role needs the acting admin’s own password', async () => {
      const none = await patch(`/api/users/${bob.id}`, { role: 'admin' }, { as: admin })
      assert.equal(none.status, 400)
      assert.equal(none.body.error.details[0].field, 'password')
      const wrong = await patch(`/api/users/${bob.id}`, { role: 'admin', password: 'Wrong-pass1' }, { as: admin })
      assert.equal(wrong.status, 400)
      assert.equal((await User.findById(bob.id)).role, 'user')
    })

    it('promotes with the right password, and the new admin can use admin routes at once; demotion locks them out again', async () => {
      alice = await User.findById(alice.id) // suspension bumped her token version, so sign with the current record
      const promoted = await patch(`/api/users/${alice.id}`, { role: 'admin', password: PASSWORD }, { as: admin })
      assert.equal(promoted.status, 200)
      assert.equal(promoted.body.user.role, 'admin')
      assert.equal((await get('/api/admin/overview', { as: alice })).status, 200)

      const demoted = await patch(`/api/users/${alice.id}`, { role: 'user', password: PASSWORD }, { as: admin })
      assert.equal(demoted.body.user.role, 'user')
      assert.equal((await get('/api/admin/overview', { as: alice })).status, 403)
    })

    it('a no-op change succeeds without asking for a password', async () => {
      assert.equal((await patch(`/api/users/${alice.id}`, { role: 'user' }, { as: admin })).status, 200)
    })

    it('two admins demoting each other at the same moment can never leave the site without an admin', async () => {
      const results = await Promise.all([
        patch(`/api/users/${admin2.id}`, { role: 'user', password: PASSWORD }, { as: admin }),
        patch(`/api/users/${admin.id}`, { role: 'user', password: PASSWORD }, { as: admin2 }),
      ])
      assert.ok(results.every((r) => [200, 401, 403, 409].includes(r.status)))
      assert.ok((await User.countDocuments({ role: 'admin', status: 'active' })) >= 1)
    })
  })
})
