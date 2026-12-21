// Integration tests against a REAL MongoDB. Set TEST_MONGODB_URI (a local mongod or an Atlas
// cluster you don't mind writing to). Each run uses a throw-away database that is dropped at the end.
import { after, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { Movie, Review, UploadLog, User, VideoAsset, Watchlist } from '../src/models/index.js'
import { signSessionToken } from '../src/services/auth.js'
import { startMockTmdb } from './mockTmdb.js'
import { createStorage } from '../src/storage/index.js'
import { createFakeS3, ENV_ACCOUNT1 } from './fakeS3.js'

const URI = process.env.TEST_MONGODB_URI
const skip = URI ? false : 'TEST_MONGODB_URI is not set - skipping database tests'

let mock, server, base, cfg
let admin, alice, bob

const env = (extra = {}) => ({
  TMDB_BASE_URL: mock.url, TMDB_READ_ACCESS_TOKEN: 'test-token', CLIENT_ORIGIN: 'http://app.test',
  MONGODB_URI: URI, JWT_SECRET: 'test-secret-'.repeat(4), BCRYPT_ROUNDS: '4', RATE_LIMIT_PER_MINUTE: '10000', WRITE_RATE_LIMIT_PER_MINUTE: '10000', ...extra,
})
const listen = (config) => new Promise((resolve) => { const s = createApp(config).listen(0, () => resolve(s)) })

async function call(method, path, { as, body, raw, url = base } = {}) {
  const headers = {}
  if (as) headers.authorization = `Bearer ${signSessionToken(as, cfg)}`
  if (body !== undefined || raw !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${url}${path}`, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null, res }
}
const get = (path, o) => call('GET', path, o)
const post = (path, body, o) => call('POST', path, { ...o, body })
const patch = (path, body, o) => call('PATCH', path, { ...o, body })
const put = (path, body, o) => call('PUT', path, { ...o, body })
const del = (path, o) => call('DELETE', path, o)

// Marks a video as having passed verification, without running ffprobe (see verify.test.js for the real thing).
const markVerified = (id) => VideoAsset.updateOne({ _id: id }, { $set: {
  quality: '1080p', durationSeconds: 7200, hasAudio: true, 'resolution.width': 1920, 'resolution.height': 1080,
  'verification.status': 'verified', 'verification.verifiedAt': new Date(),
} })

const videoPayload = (movie, key = 'movies/a.mp4', extra = {}) => ({
  movie, fileName: 'a.mp4', fileSize: 123456, storage: { accountId: 'account1', bucket: 'cineverse-videos-1', objectKey: key, region: 'ap-south-1' }, ...extra,
})

describe('database-backed API', { skip }, () => {
  before(async () => {
    mock = await startMockTmdb()
    const dbName = `cineverse_test_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    cfg = loadConfig(env({ MONGODB_DB_NAME: dbName }))
    await connectDb(cfg)
    server = await listen(cfg)
    base = `http://127.0.0.1:${server.address().port}`
    ;[admin, alice, bob] = await User.create([
      { name: 'Test Admin', email: 'admin@test.dev', role: 'admin' },
      { name: 'Alice', email: 'alice@test.dev' },
      { name: 'Bob', email: 'bob@test.dev', passwordHash: 'x'.repeat(60) },
    ])
  })

  after(async () => {
    server?.close()
    await mongoose.connection.dropDatabase()
    await disconnectDb()
    await mock?.close()
  })

  describe('health, errors, limits', () => {
    it('reports a connected database', async () => {
      const { body } = await get('/api/health')
      assert.equal(body.database, 'connected')
      const ready = await get('/api/health/ready')
      assert.equal(ready.status, 200)
    })

    it('rejects malformed JSON with 400 and oversized bodies with 413', async () => {
      const bad = await call('POST', '/api/categories', { as: admin, raw: '{nope' })
      assert.equal(bad.status, 400)
      const big = await call('POST', '/api/categories', { as: admin, raw: JSON.stringify({ name: 'x'.repeat(80_000) }) })
      assert.equal(big.status, 413)
    })

    it('builds the unique indexes that protect data integrity', async () => {
      const unique = async (model) => (await model.collection.indexes()).filter((i) => i.unique).map((i) => Object.keys(i.key).join('+'))
      assert.ok((await unique(Movie)).includes('tmdbId'))
      assert.ok((await unique(User)).includes('email'))
      assert.ok((await unique(Watchlist)).includes('user+tmdbId'))
      assert.ok((await unique(Review)).includes('user+tmdbId'))
      assert.ok((await unique(VideoAsset)).includes('storage.accountId+storage.bucket+storage.objectKey'))
    })

    it('rate-limits writes separately from reads', async () => {
      const limited = await listen(loadConfig(env({ MONGODB_DB_NAME: mongoose.connection.name, WRITE_RATE_LIMIT_PER_MINUTE: '3' })))
      const url = `http://127.0.0.1:${limited.address().port}`
      const writes = []
      for (let i = 0; i < 5; i++) writes.push((await call('POST', '/api/categories', { as: admin, body: {}, url })).status)
      assert.deepEqual(writes, [400, 400, 400, 429, 429])
      assert.equal((await get('/api/categories', { url })).status, 200, 'reads are unaffected')
      limited.close()
    })
  })

  describe('authentication & authorization', () => {
    it('401 without a user, 403 for non-admins on admin routes', async () => {
      assert.equal((await get('/api/watchlist')).status, 401)
      assert.equal((await get('/api/users/me')).status, 401)
      assert.equal((await post('/api/categories', { name: 'Nope' }, { as: alice })).status, 403)
      assert.equal((await get('/api/video-assets', { as: alice })).status, 403)
      assert.equal((await get('/api/upload-logs', { as: alice })).status, 403)
      assert.equal((await get('/api/users', { as: alice })).status, 403)
    })

    it('ignores unknown, malformed and suspended users', async () => {
      assert.equal((await get('/api/watchlist', { as: { id: new mongoose.Types.ObjectId() } })).status, 401)
      assert.equal((await get('/api/watchlist', { as: { id: 'not-an-id' } })).status, 401)
      const ghost = await User.create({ name: 'Ghost', email: 'ghost@test.dev', status: 'suspended' })
      assert.equal((await get('/api/watchlist', { as: ghost })).status, 401)
    })

    it('no longer honours the Phase 3 X-Dev-User-Id header', async () => {
      const res = await fetch(`${base}/api/users/me`, { headers: { 'x-dev-user-id': String(admin.id) } })
      assert.equal(res.status, 401)
    })

    it('GET /api/users/me never exposes the password hash', async () => {
      const { status, body } = await get('/api/users/me', { as: bob })
      assert.equal(status, 200)
      assert.equal(body.email, 'bob@test.dev')
      assert.equal('passwordHash' in body, false)
      assert.equal('_id' in body, false)
    })
  })

  describe('users (admin)', () => {
    it('lists users with filters and never leaks hashes', async () => {
      const all = await get('/api/users', { as: admin })
      assert.equal(all.status, 200)
      assert.ok(all.body.total >= 3)
      assert.ok(all.body.results.every((u) => !('passwordHash' in u)))
      assert.equal((await get('/api/users?role=admin', { as: admin })).body.results.every((u) => u.role === 'admin'), true)
      assert.equal((await get('/api/users?q=alice', { as: admin })).body.total, 1)
      assert.equal((await get('/api/users?role=root', { as: admin })).status, 400)
    })

    it('enforces unique emails and valid emails at the model level', async () => {
      await assert.rejects(User.create({ name: 'Dup', email: 'ALICE@test.dev' }), (e) => e.code === 11000)
      await assert.rejects(User.create({ name: 'Bad', email: 'not-an-email' }), (e) => e.name === 'ValidationError')
    })
  })

  describe('catalogue movies', () => {
    it('creates, validates and rejects duplicates', async () => {
      const ok = await post('/api/catalog/movies', { tmdbId: 5001, title: 'Manual Movie', releaseDate: '2024-03-09', posterPath: '/p.jpg', genres: [{ tmdbId: 18, name: 'Drama' }], rating: 7.5 }, { as: admin })
      assert.equal(ok.status, 201)
      assert.equal(ok.body.releaseYear, 2024, 'year is derived from the release date')
      assert.equal(ok.body.availability.status, 'unavailable')
      assert.equal(ok.body.id.length, 24)

      assert.equal((await post('/api/catalog/movies', { tmdbId: 5001, title: 'Again' }, { as: admin })).status, 409)

      const bad = await post('/api/catalog/movies', { tmdbId: 'x', title: '', posterPath: 'http://evil/x.jpg', releaseDate: '09/03/2024', rating: 11 }, { as: admin })
      assert.equal(bad.status, 400)
      const fields = bad.body.error.details.map((d) => d.field).sort()
      assert.deepEqual(fields, ['posterPath', 'rating', 'releaseDate', 'title', 'tmdbId'])
    })

    it('imports from TMDB, then refreshes without touching admin-controlled fields', async () => {
      const first = await post('/api/catalog/movies/import', { tmdbId: 1005 }, { as: admin })
      assert.equal(first.status, 201)
      assert.equal(first.body.title, 'Mock Movie 5')
      assert.equal(first.body.runtime, 125)
      assert.ok(first.body.genres.length === 2 && first.body.genres[0].name)
      await patch(`/api/catalog/movies/${first.body.id}`, { featured: true }, { as: admin })

      const again = await post('/api/catalog/movies/import', { tmdbId: 1005 }, { as: admin })
      assert.equal(again.status, 200)
      assert.equal(again.body.id, first.body.id)
      assert.equal(again.body.featured, true)

      assert.equal((await post('/api/catalog/movies/import', { tmdbId: 1 }, { as: admin })).status, 404, 'unknown TMDB id')
      assert.equal((await post('/api/catalog/movies/import', { tmdbId: 1005 }, { as: alice })).status, 403)
    })

    it('lists with pagination, filters and sorting', async () => {
      for (const id of [1010, 1011, 1012]) await post('/api/catalog/movies/import', { tmdbId: id }, { as: admin })
      const page1 = await get('/api/catalog/movies?limit=2&page=1')
      assert.equal(page1.status, 200)
      assert.equal(page1.body.results.length, 2)
      assert.ok(page1.body.total >= 5 && page1.body.totalPages >= 3)
      const page2 = await get('/api/catalog/movies?limit=2&page=2')
      assert.ok(!page2.body.results.some((m) => page1.body.results.some((n) => n.id === m.id)), 'pages do not overlap')

      assert.equal((await get('/api/catalog/movies?q=manual')).body.total, 1)
      assert.equal((await get('/api/catalog/movies?q=.*')).body.total, 0, 'regex characters are escaped, not interpreted')
      assert.equal((await get('/api/catalog/movies?year=2024')).body.results[0].title, 'Manual Movie')
      assert.ok((await get('/api/catalog/movies?genre=18')).body.results.every((m) => m.genres.some((g) => g.tmdbId === 18)))
      assert.equal((await get('/api/catalog/movies?featured=true')).body.results.every((m) => m.featured), true)
      const byRating = (await get('/api/catalog/movies?sort=rating')).body.results.map((m) => m.rating)
      assert.deepEqual(byRating, [...byRating].sort((a, b) => b - a))
      assert.equal((await get('/api/catalog/movies?availability=available')).body.total, 0)
    })

    it('cannot be tricked by NoSQL operators in query strings', async () => {
      // Express parses "a[$ne]=x" as a plain key literally named "a[$ne]", never as an operator object,
      // so these are ignored rather than turned into a Mongo filter. If they were applied, the
      // result would differ from the unfiltered list.
      const plain = (await get('/api/catalog/movies')).body.total
      assert.ok(plain >= 5)
      for (const q of ['q[$ne]=x', 'genre[$gt]=1', 'year[$ne]=1', 'availability[$ne]=unavailable']) {
        assert.equal((await get(`/api/catalog/movies?${q}`)).body.total, plain, q)
      }
      // Repeated params become arrays; those are rejected outright.
      for (const q of ['q=a&q=b', 'availability=available&availability=unavailable', 'sort=a&sort=b']) {
        assert.equal((await get(`/api/catalog/movies?${q}`)).status, 400, q)
      }
    })

    it('rejects out-of-range or unknown query values', async () => {
      for (const q of ['page=0', 'page=abc', 'limit=500', 'limit=0', 'sort=password', 'year=1500', 'availability=maybe', 'featured=yes-please']) {
        assert.equal((await get(`/api/catalog/movies?${q}`)).status, 400, q)
      }
    })

    it('rejects operator objects in request bodies', async () => {
      assert.equal((await post('/api/catalog/movies', { tmdbId: 6001, title: { $ne: null } }, { as: admin })).status, 400)
      assert.equal((await post('/api/catalog/movies/import', { tmdbId: { $gt: 0 } }, { as: admin })).status, 400)
    })

    it('hides storage references from the public but not from admins', async () => {
      const movie = (await get('/api/catalog/movies?q=manual')).body.results[0]
      assert.equal('videoAssets' in movie, false)
      const asAdmin = (await get(`/api/catalog/movies/${movie.id}`, { as: admin })).body
      assert.ok(Array.isArray(asAdmin.videoAssets))
      assert.equal((await get('/api/catalog/movies/tmdb/5001')).body.title, 'Manual Movie')
    })

    it('handles bad ids and missing records', async () => {
      assert.equal((await get('/api/catalog/movies/not-an-id')).status, 400)
      assert.equal((await get(`/api/catalog/movies/${new mongoose.Types.ObjectId()}`)).status, 404)
      assert.equal((await get('/api/catalog/movies/tmdb/abc')).status, 400)
      assert.equal((await get('/api/catalog/movies/tmdb/424242')).status, 404)
    })

    it('updates only allowed fields', async () => {
      const m = (await get('/api/catalog/movies/tmdb/5001')).body
      const res = await patch(`/api/catalog/movies/${m.id}`, { title: 'Renamed', tmdbId: 9, availability: { status: 'available' }, videoAssets: ['x'] }, { as: admin })
      assert.equal(res.status, 200)
      assert.equal(res.body.title, 'Renamed')
      assert.equal(res.body.tmdbId, 5001, 'tmdbId is immutable via the API')
      assert.equal(res.body.availability.status, 'unavailable', 'availability only changes via its own endpoint')
    })
  })

  describe('video assets, verification and availability', () => {
    let movie
    beforeEach(async () => {
      movie = (await get('/api/catalog/movies/tmdb/5001')).body
    })

    it('registers metadata as pending/inactive and writes an upload log', async () => {
      const res = await post('/api/video-assets', videoPayload(movie.id), { as: admin })
      assert.equal(res.status, 201)
      assert.equal(res.body.verification.status, 'pending')
      assert.equal(res.body.isActive, false)
      assert.equal(res.body.uploadedBy, String(admin.id))
      assert.equal('data' in res.body, false)

      const m = (await get(`/api/catalog/movies/${movie.id}`, { as: admin })).body
      assert.deepEqual(m.videoAssets, [res.body.id])
      assert.equal(await UploadLog.countDocuments({ videoAsset: res.body.id, action: 'register', status: 'success' }), 1)
    })

    it('validates storage details', async () => {
      const bad = (extra) => post('/api/video-assets', videoPayload(movie.id, 'movies/b.mp4', extra), { as: admin })
      assert.equal((await post('/api/video-assets', videoPayload(movie.id, '../secret.mp4'), { as: admin })).status, 400)
      assert.equal((await post('/api/video-assets', videoPayload(movie.id, '/abs.mp4'), { as: admin })).status, 400)
      assert.equal((await bad({ storage: { accountId: 'Account 1!', bucket: 'ok-bucket', objectKey: 'k.mp4' } })).status, 400)
      assert.equal((await bad({ storage: { accountId: 'account1', bucket: 'UPPER_case', objectKey: 'k.mp4' } })).status, 400)
      assert.equal((await bad({ fileSize: -5 })).status, 400)
      assert.equal((await bad({ contentType: 'application/x-msdownload' })).status, 400)
      assert.equal((await post('/api/video-assets', videoPayload(new mongoose.Types.ObjectId().toString()), { as: admin })).status, 404)
    })

    it('rejects a second record for the same object', async () => {
      assert.equal((await post('/api/video-assets', videoPayload(movie.id), { as: admin })).status, 409)
    })

    it('never lets an unverified video be activated, and an admin cannot declare a video verified or set its quality by hand', async () => {
      const asset = (await get(`/api/video-assets?movie=${movie.id}`, { as: admin })).body.results[0]
      assert.equal((await patch(`/api/video-assets/${asset.id}`, { isActive: true }, { as: admin })).status, 400)
      const claimed = await patch(`/api/video-assets/${asset.id}`, { verificationStatus: 'verified' }, { as: admin })
      assert.equal(claimed.status, 400)
      assert.match(claimed.body.error.details[0].message, /verify/i)
      const quality = await patch(`/api/video-assets/${asset.id}`, { quality: '2160p', durationSeconds: 100 }, { as: admin })
      assert.equal(quality.status, 400)
      assert.match(quality.body.error.details[0].message, /only be set by verification/)
      assert.equal((await post('/api/video-assets', videoPayload(movie.id, 'movies/c.mp4', { quality: '1080p' }), { as: admin })).status, 400)
    })

    it('refuses "available" until a verified, active video exists', async () => {
      const early = await patch(`/api/catalog/movies/${movie.id}/availability`, { status: 'available' }, { as: admin })
      assert.equal(early.status, 409)

      const asset = (await get(`/api/video-assets?movie=${movie.id}`, { as: admin })).body.results[0]
      // Verification itself (ffprobe on a real file) is tested in verify.test.js; here we only need a verified record.
      await markVerified(asset.id)
      const verified = await patch(`/api/video-assets/${asset.id}`, { isActive: true }, { as: admin })
      assert.equal(verified.status, 200)
      assert.equal(verified.body.verification.status, 'verified')
      assert.equal(verified.body.isActive, true)

      const available = await patch(`/api/catalog/movies/${movie.id}/availability`, { status: 'available' }, { as: admin })
      assert.equal(available.status, 200)
      assert.equal(available.body.availability.status, 'available')
      assert.equal(available.body.availability.approvedBy, String(admin.id))
      assert.equal((await get('/api/catalog/movies?availability=available')).body.total, 1)
    })

    it('flips the movie back to unavailable when its last playable video is deactivated', async () => {
      const asset = (await get(`/api/video-assets?movie=${movie.id}`, { as: admin })).body.results[0]
      await patch(`/api/video-assets/${asset.id}`, { isActive: false }, { as: admin })
      assert.equal((await get(`/api/catalog/movies/${movie.id}`)).body.availability.status, 'unavailable')
    })

    it('un-verifying a video also deactivates it', async () => {
      const asset = (await get(`/api/video-assets?movie=${movie.id}`, { as: admin })).body.results[0]
      await markVerified(asset.id)
      await patch(`/api/video-assets/${asset.id}`, { isActive: true }, { as: admin })
      await patch(`/api/catalog/movies/${movie.id}/availability`, { status: 'available' }, { as: admin })
      const res = await patch(`/api/video-assets/${asset.id}`, { verificationStatus: 'failed', verificationNotes: 'No audio track' }, { as: admin })
      assert.equal(res.body.isActive, false)
      assert.equal((await get(`/api/catalog/movies/${movie.id}`)).body.availability.status, 'unavailable')
    })

    it('blocks deleting a movie that still has videos; deleting the video cleans up references', async () => {
      assert.equal((await del(`/api/catalog/movies/${movie.id}`, { as: admin })).status, 409)
      const asset = (await get(`/api/video-assets?movie=${movie.id}`, { as: admin })).body.results[0]
      // Storage is not configured in this app, so only the record can be removed (Phase 6 rule).
      assert.equal((await del(`/api/video-assets/${asset.id}`, { as: admin })).status, 409)
      assert.equal((await del(`/api/video-assets/${asset.id}?metadataOnly=true`, { as: admin })).status, 204)
      assert.equal((await get(`/api/video-assets/${asset.id}`, { as: admin })).status, 404)
      assert.deepEqual((await get(`/api/catalog/movies/${movie.id}`, { as: admin })).body.videoAssets, [])
      assert.equal((await del(`/api/catalog/movies/${movie.id}`, { as: alice })).status, 403)
      assert.equal((await del(`/api/catalog/movies/${movie.id}`, { as: admin })).status, 204)
    })

    it('records every operation in the upload log with filters', async () => {
      const all = await get('/api/upload-logs', { as: admin })
      assert.equal(all.status, 200)
      const actions = new Set(all.body.results.map((l) => l.action))
      for (const a of ['register', 'update', 'verify', 'delete']) assert.ok(actions.has(a), `missing ${a}`)
      assert.equal((await get('/api/upload-logs?action=delete', { as: admin })).body.results.every((l) => l.action === 'delete'), true)
      // The only failure so far is the refused delete above (storage is not configured in this app).
      const failed = (await get('/api/upload-logs?status=failed', { as: admin })).body
      assert.equal(failed.total, 1)
      assert.equal(failed.results[0].action, 'delete')
      assert.equal((await get('/api/upload-logs?status=bogus', { as: admin })).status, 400)
    })
  })

  describe('categories', () => {
    it('creates with an automatic slug, rejects duplicates, hides inactive from the public', async () => {
      const a = await post('/api/categories', { name: 'Sci-Fi & Fantasy', tmdbGenreId: 878 }, { as: admin })
      assert.equal(a.status, 201)
      assert.equal(a.body.slug, 'sci-fi-and-fantasy')
      assert.equal((await post('/api/categories', { name: 'Sci-Fi & Fantasy' }, { as: admin })).status, 409)
      assert.equal((await post('/api/categories', { name: 'Other', tmdbGenreId: 878 }, { as: admin })).status, 409)
      assert.equal((await post('/api/categories', { name: 'X' }, { as: admin })).status, 400)
      assert.equal((await post('/api/categories', { name: 'Bad Slug', slug: 'Not A Slug' }, { as: admin })).status, 400)

      await patch(`/api/categories/${a.body.id}`, { isActive: false }, { as: admin })
      assert.equal((await get('/api/categories')).body.results.length, 0)
      assert.equal((await get('/api/categories', { as: admin })).body.results.length, 1)
      assert.equal((await del(`/api/categories/${a.body.id}`, { as: admin })).status, 204)
      assert.equal((await del(`/api/categories/${a.body.id}`, { as: admin })).status, 404)
    })
  })

  describe('watchlist (My List)', () => {
    it('adds idempotently, lists, and removes', async () => {
      const first = await post('/api/watchlist', { tmdbId: 1020 }, { as: alice })
      assert.equal(first.status, 201)
      assert.equal(first.body.title, 'Mock Movie 20')
      assert.equal('user' in first.body, false)
      const again = await post('/api/watchlist', { tmdbId: 1020 }, { as: alice })
      assert.equal(again.status, 200)
      assert.equal(await Watchlist.countDocuments({ user: alice.id, tmdbId: 1020 }), 1)

      await post('/api/watchlist', { tmdbId: 1021 }, { as: alice })
      assert.deepEqual((await get('/api/watchlist/ids', { as: alice })).body.tmdbIds.sort(), [1020, 1021])
      const list = await get('/api/watchlist?limit=1', { as: alice })
      assert.equal(list.body.total, 2)
      assert.equal(list.body.results[0].tmdbId, 1021, 'newest first')

      assert.equal((await del('/api/watchlist/1020', { as: alice })).status, 204)
      assert.equal((await del('/api/watchlist/1020', { as: alice })).status, 404)
    })

    it('handles parallel duplicate adds without errors', async () => {
      const results = await Promise.all(Array.from({ length: 6 }, () => post('/api/watchlist', { tmdbId: 1030 }, { as: bob })))
      assert.ok(results.every((r) => r.status === 200 || r.status === 201))
      assert.equal(await Watchlist.countDocuments({ user: bob.id, tmdbId: 1030 }), 1)
    })

    it('keeps each user’s list private and rejects unknown/invalid movies', async () => {
      assert.deepEqual((await get('/api/watchlist/ids', { as: admin })).body.tmdbIds, [])
      assert.equal((await post('/api/watchlist', { tmdbId: 1 }, { as: alice })).status, 404)
      assert.equal((await post('/api/watchlist', { tmdbId: 'abc' }, { as: alice })).status, 400)
      assert.equal((await post('/api/watchlist', { tmdbId: { $ne: 1 } }, { as: alice })).status, 400)
      assert.equal((await del('/api/watchlist/x', { as: alice })).status, 400)
    })
  })

  describe('watch history & continue watching', () => {
    it('saves progress, marks completion, and only calls TMDB the first time', async () => {
      mock.requests.length = 0
      const a = await put('/api/history/1040', { positionSeconds: 600, durationSeconds: 7200 }, { as: alice })
      assert.equal(a.status, 200)
      assert.equal(a.body.title, 'Mock Movie 40')
      assert.equal(a.body.completed, false)
      const callsAfterFirst = mock.requests.filter((r) => r.path === '/movie/1040').length
      assert.equal(callsAfterFirst, 1)

      await put('/api/history/1040', { positionSeconds: 1200, durationSeconds: 7200 }, { as: alice })
      await put('/api/history/1040', { positionSeconds: 1300, durationSeconds: 7200 }, { as: alice })
      assert.equal(mock.requests.filter((r) => r.path === '/movie/1040').length, 1, 'no TMDB call for later progress pings')

      const resume = await get('/api/history/1040', { as: alice })
      assert.equal(resume.body.positionSeconds, 1300)

      const done = await put('/api/history/1040', { positionSeconds: 7000, durationSeconds: 7200 }, { as: alice })
      assert.equal(done.body.completed, true)
    })

    it('lists most recent first and filters "continue watching"', async () => {
      await put('/api/history/1041', { positionSeconds: 30, durationSeconds: 5000 }, { as: alice })
      const all = await get('/api/history', { as: alice })
      assert.deepEqual(all.body.results.map((e) => e.tmdbId), [1041, 1040])
      const cont = await get('/api/history?inProgress=true', { as: alice })
      assert.deepEqual(cont.body.results.map((e) => e.tmdbId), [1041], 'finished movies are excluded')
    })

    it('validates input and isolates users', async () => {
      assert.equal((await put('/api/history/1042', { positionSeconds: 9000, durationSeconds: 7200 }, { as: alice })).status, 400)
      assert.equal((await put('/api/history/1042', { positionSeconds: -1, durationSeconds: 7200 }, { as: alice })).status, 400)
      assert.equal((await put('/api/history/1042', { positionSeconds: 5 }, { as: alice })).status, 400)
      assert.equal((await put('/api/history/1', { positionSeconds: 5, durationSeconds: 10 }, { as: alice })).status, 404)
      assert.equal((await get('/api/history/1040', { as: bob })).status, 404)
      assert.equal((await put('/api/history/1040', { positionSeconds: 1, durationSeconds: 7200 })).status, 401)
    })

    it('removes one entry or clears everything', async () => {
      assert.equal((await del('/api/history/1041', { as: alice })).status, 204)
      assert.equal((await del('/api/history/1041', { as: alice })).status, 404)
      await put('/api/history/1050', { positionSeconds: 5, durationSeconds: 100 }, { as: bob })
      assert.equal((await del('/api/history', { as: alice })).status, 204)
      assert.equal((await get('/api/history', { as: alice })).body.total, 0)
      assert.equal((await get('/api/history', { as: bob })).body.total, 1, 'other users are untouched')
    })
  })

  describe('reviews', () => {
    let aliceReview
    it('creates one review per user per movie', async () => {
      const res = await post('/api/reviews', { tmdbId: 1060, rating: 4, body: '  Great pacing.  ' }, { as: alice })
      assert.equal(res.status, 201)
      aliceReview = res.body
      assert.equal(aliceReview.body, 'Great pacing.')
      assert.equal(aliceReview.movieTitle, 'Mock Movie 60')
      assert.equal(aliceReview.user.name, 'Alice')
      assert.equal('email' in aliceReview.user, false, 'public author info is name + avatar only')
      assert.equal((await post('/api/reviews', { tmdbId: 1060, rating: 5 }, { as: alice })).status, 409)
      assert.equal((await post('/api/reviews', { tmdbId: 1060, rating: 2 }, { as: bob })).status, 201)
    })

    it('validates ratings and text, and requires sign-in', async () => {
      for (const rating of [0, 6, 4.5, 'five', null]) {
        assert.equal((await post('/api/reviews', { tmdbId: 1061, rating }, { as: alice })).status, 400, String(rating))
      }
      assert.equal((await post('/api/reviews', { tmdbId: 1061, rating: 3, body: 'x'.repeat(2001) }, { as: alice })).status, 400)
      assert.equal((await post('/api/reviews', { tmdbId: 1061, rating: 3 })).status, 401)
      assert.equal((await post('/api/reviews', { tmdbId: 1, rating: 3 }, { as: alice })).status, 404)
    })

    it('lists public reviews with an average', async () => {
      const res = await get('/api/reviews/movie/1060')
      assert.equal(res.status, 200)
      assert.equal(res.body.total, 2)
      assert.deepEqual(res.body.summary, { average: 3, count: 2 })
      assert.equal((await get('/api/reviews/movie/1061')).body.summary.average, null)
      assert.equal((await get('/api/reviews/me', { as: alice })).body.total, 1)
      assert.equal((await get('/api/reviews/me')).status, 401)
    })

    it('lets only the author edit; author or admin delete', async () => {
      assert.equal((await patch(`/api/reviews/${aliceReview.id}`, { rating: 1 }, { as: bob })).status, 403)
      assert.equal((await patch(`/api/reviews/${aliceReview.id}`, { rating: 1 }, { as: admin })).status, 403)
      const edited = await patch(`/api/reviews/${aliceReview.id}`, { rating: 5, body: 'Changed my mind.' }, { as: alice })
      assert.equal(edited.body.rating, 5)
      assert.equal((await patch(`/api/reviews/${aliceReview.id}`, { rating: 9 }, { as: alice })).status, 400)
      assert.equal((await del(`/api/reviews/${aliceReview.id}`, { as: bob })).status, 403)
      assert.equal((await del(`/api/reviews/${aliceReview.id}`, { as: admin })).status, 204, 'admin can moderate')
      assert.equal((await del(`/api/reviews/${aliceReview.id}`, { as: alice })).status, 404)
    })
  })

  // Phase 6: the upload pipeline against a real database (S3 is faked below the AWS SDK).
  describe('S3 uploads and storage usage', () => {
    const MB = 1024 ** 2
    let fake, uploadServer, ubase, movie

    before(async () => {
      fake = createFakeS3()
      const storageCfg = loadConfig(env({ MONGODB_DB_NAME: mongoose.connection.name, ...ENV_ACCOUNT1 }))
      const storage = createStorage(storageCfg.storage, { clientFactory: fake.clientFactory })
      uploadServer = await new Promise((resolve) => { const s = createApp(storageCfg, { storage }).listen(0, () => resolve(s)) })
      ubase = `http://127.0.0.1:${uploadServer.address().port}`
      movie = (await post('/api/catalog/movies', { tmdbId: 5990, title: 'Upload Test Movie' }, { as: admin })).body
    })
    after(() => uploadServer?.close())

    it('runs start -> upload parts -> complete, and counts usage from real MongoDB aggregation', async () => {
      const started = await post('/api/uploads', { movie: movie.id, fileName: 'real.mp4', fileSize: 150 * MB }, { as: admin, url: ubase })
      assert.equal(started.status, 201)
      assert.equal(started.body.upload.mode, 'multipart')
      const id = started.body.asset.id

      let usage = (await get('/api/storage', { as: admin, url: ubase })).body.accounts[0]
      assert.equal(usage.reservedBytes, 150 * MB) // reserved while uploading
      assert.equal(usage.usedBytes, 0)

      const signed = await post(`/api/uploads/${id}/parts`, { partNumbers: Array.from({ length: 10 }, (_, i) => i + 1) }, { as: admin, url: ubase })
      for (const u of signed.body.urls) fake.browserPut(u, { size: u.partNumber === 10 ? 6 * MB : 16 * MB })
      const done = await post(`/api/uploads/${id}/complete`, {}, { as: admin, url: ubase })
      assert.equal(done.status, 200)

      const stored = await VideoAsset.findById(id)
      assert.equal(stored.upload.status, 'complete')
      assert.equal(stored.upload.uploadId, undefined)
      assert.ok((await Movie.findById(movie.id)).videoAssets.some((a) => String(a) === id))

      usage = (await get('/api/storage', { as: admin, url: ubase })).body.accounts[0]
      assert.equal(usage.usedBytes, 150 * MB)
      assert.equal(usage.reservedBytes, 0)

      assert.equal((await del(`/api/video-assets/${id}`, { as: admin, url: ubase })).status, 204)
      assert.equal(fake.objects.size, 0)
      assert.equal(await VideoAsset.countDocuments({ _id: id }), 0)
      assert.ok(await UploadLog.exists({ videoAsset: id, action: 'upload', status: 'success' }))
    })

    it('counts videos registered before Phase 6 (no upload field) as finished storage', async () => {
      await VideoAsset.collection.insertOne({
        movie: new mongoose.Types.ObjectId(movie.id), fileName: 'old.mp4', fileSize: 5 * MB, contentType: 'video/mp4',
        storage: { accountId: 'account1', bucket: 'cineverse-videos-one', objectKey: 'movies/old/legacy.mp4' },
        quality: 'unknown', verification: { status: 'pending' }, isActive: false,
      })
      const usage = (await get('/api/storage', { as: admin, url: ubase })).body.accounts[0]
      assert.ok(usage.usedBytes >= 5 * MB)
      await VideoAsset.collection.deleteOne({ 'storage.objectKey': 'movies/old/legacy.mp4' })
    })

    it('cancelling removes the record and the S3 session', async () => {
      const started = await post('/api/uploads', { movie: movie.id, fileName: 'cancel.mp4', fileSize: 150 * MB }, { as: admin, url: ubase })
      assert.equal((await post(`/api/uploads/${started.body.asset.id}/abort`, {}, { as: admin, url: ubase })).status, 204)
      assert.equal(fake.sessions.size, 0)
      assert.equal(await VideoAsset.countDocuments({ _id: started.body.asset.id }), 0)
    })
  })
})
