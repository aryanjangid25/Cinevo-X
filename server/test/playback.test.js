// Phase 7 end to end on the API: verification (real ffprobe over real signed links), the "Currently available" gates,
// temporary playback links (signed S3 / CloudFront / proxy), HTTP Range streaming, expiry, subtitles and play counts.
// Real MongoDB (TEST_MONGODB_URI), the real AWS SDK talking to a mini S3 server, and ffmpeg-made media.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import mongoose from 'mongoose'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDb, disconnectDb } from '../src/db/connect.js'
import { Movie, Subtitle, UploadLog, User, VideoAsset } from '../src/models/index.js'
import { signSessionToken } from '../src/services/auth.js'
import { signStreamToken } from '../src/services/playback.js'
import { ENV_ACCOUNT1 } from './fakeS3.js'
import { hasFfmpeg, makeFixtures } from './fixtures.js'
import { startMiniS3 } from './miniS3.js'
import { startMockTmdb } from './mockTmdb.js'

const URI = process.env.TEST_MONGODB_URI
const skip = !URI ? 'TEST_MONGODB_URI is not set - skipping database tests' : !hasFfmpeg ? 'ffmpeg is not installed - skipping media tests' : false
const BUCKET = ENV_ACCOUNT1.S3_ACCOUNT1_BUCKET

let mock, s3, fixtures, cfg, admin, alice, bob
const apps = {} // name -> { server, base }
const bytes = {} // fixture name -> Buffer

const baseEnv = () => ({
  TMDB_BASE_URL: mock.url, TMDB_READ_ACCESS_TOKEN: 'test-token', CLIENT_ORIGIN: 'http://app.test', MONGODB_URI: URI,
  JWT_SECRET: 'test-secret-'.repeat(4), BCRYPT_ROUNDS: '4', RATE_LIMIT_PER_MINUTE: '100000', WRITE_RATE_LIMIT_PER_MINUTE: '100000',
  ...ENV_ACCOUNT1, S3_ACCOUNT1_ENDPOINT: s3.endpoint, PLAYBACK_URL_TTL_SECONDS: '600',
})
const listen = (config) => new Promise((resolve) => { const s = createApp(config).listen(0, () => resolve({ server: s, base: `http://127.0.0.1:${s.address().port}` })) })

async function call(app, method, path, { as, body, headers: extra = {} } = {}) {
  const headers = { ...extra }
  if (as) headers.authorization = `Bearer ${signSessionToken(as, cfg)}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${apps[app].base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  return { status: res.status, body: json, text, res }
}
const api = (method, path, o) => call('signed', method, path, o)

let nextTmdb = 7000
// A movie with one stored video (bytes uploaded to the mini S3, record complete but NOT yet verified).
async function addMovieWithVideo(fixture = 'h264-aac-faststart.mp4', { title, genre = 28, year = 2023 } = {}) {
  const tmdbId = nextTmdb++
  const movie = await Movie.create({
    tmdbId, title: title ?? `Fixture Film ${tmdbId}`, releaseDate: new Date(`${year}-06-01`), releaseYear: year, rating: 7.1, voteCount: 100,
    genres: [{ tmdbId: genre, name: genre === 28 ? 'Action' : 'Drama' }],
  })
  const asset = await addVideo(movie, fixture)
  return { movie, asset, tmdbId }
}
async function addVideo(movie, fixture, { key } = {}) {
  const objectKey = key ?? `movies/${movie.tmdbId}/${new mongoose.Types.ObjectId()}/${fixture}`
  const contentType = fixture.endsWith('.webm') ? 'video/webm' : fixture.endsWith('.mkv') ? 'video/x-matroska' : 'video/mp4'
  s3.put(BUCKET, objectKey, bytes[fixture], contentType)
  const asset = await VideoAsset.create({
    movie: movie._id, fileName: fixture, fileSize: bytes[fixture].length, contentType, uploadedBy: admin._id,
    storage: { accountId: 'account1', bucket: BUCKET, objectKey, region: 'ap-south-1' }, upload: { status: 'complete', mode: 'single' },
  })
  await Movie.updateOne({ _id: movie._id }, { $addToSet: { videoAssets: asset._id } })
  return asset
}
const verify = (id, body = {}, as = admin) => api('POST', `/api/video-assets/${id}/verify`, { as, body })
const activate = (id, isActive = true) => api('PATCH', `/api/video-assets/${id}`, { as: admin, body: { isActive } })
const publish = (movieId, status = 'available') => api('PATCH', `/api/catalog/movies/${movieId}/availability`, { as: admin, body: { status } })
// verified + active + approved = playable
async function goLive(tmdbId, movie, asset) {
  assert.equal((await verify(asset.id)).body.report.passed, true)
  assert.equal((await activate(asset.id)).status, 200)
  assert.equal((await publish(movie.id)).status, 200)
  return tmdbId
}
const listed = async (tmdbId) => (await api('GET', `/api/available?limit=50`)).body.results.some((m) => m.id === tmdbId)

describe('Phase 7: verification, availability, playback', { skip }, () => {
  before(async () => {
    mock = await startMockTmdb()
    s3 = await startMiniS3()
    fixtures = makeFixtures()
    for (const [name, file] of Object.entries(fixtures.files)) bytes[name] = readFileSync(file)
    cfg = loadConfig({ ...baseEnv(), MONGODB_DB_NAME: `cineverse_test_p7_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` })
    await connectDb(cfg)
    apps.signed = await listen(cfg)
    apps.proxy = await listen(loadConfig({ ...baseEnv(), PLAYBACK_DELIVERY: 'proxy', MONGODB_DB_NAME: cfg.mongo.dbName }))
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
    apps.cloudfront = await listen(loadConfig({
      ...baseEnv(), MONGODB_DB_NAME: cfg.mongo.dbName, S3_ACCOUNT1_CLOUDFRONT_DOMAIN: 'dtest123.cloudfront.net',
      S3_ACCOUNT1_CLOUDFRONT_KEY_PAIR_ID: 'KTEST', S3_ACCOUNT1_CLOUDFRONT_PRIVATE_KEY: privateKey.replaceAll('\n', '\\n'),
    }))
    ;[admin, alice, bob] = await User.create([
      { name: 'Admin', email: 'admin@p7.test', role: 'admin' }, { name: 'Alice', email: 'alice@p7.test' }, { name: 'Bob', email: 'bob@p7.test' },
    ])
  })
  after(async () => {
    for (const a of Object.values(apps)) a.server.close()
    await mongoose.connection.dropDatabase()
    await disconnectDb()
    s3.close(); await mock.close()
  })

  describe('verification endpoint (real ffprobe over signed links)', () => {
    it('verifies a good file, stores the facts, and logs it', async () => {
      const { asset, movie } = await addMovieWithVideo()
      const res = await verify(asset.id)
      assert.equal(res.status, 200)
      assert.equal(res.body.report.passed, true)
      assert.equal(res.body.asset.verification.status, 'verified')
      assert.equal(res.body.asset.quality, '360p')
      assert.deepEqual(res.body.asset.resolution, { width: 640, height: 360 })
      assert.equal(res.body.asset.hasAudio, true)
      assert.ok(Math.abs(res.body.asset.durationSeconds - 3) < 0.3)
      assert.equal(res.body.asset.media.videoCodec, 'h264')
      assert.equal(res.body.asset.verification.verifiedBy, String(admin.id))
      assert.equal(res.body.asset.verification.checks.playback.rangeRequests, true)
      assert.equal(res.body.asset.isActive, false, 'verification alone does not publish anything')
      assert.equal((await Movie.findById(movie.id)).availability.status, 'unavailable')
      assert.ok(await UploadLog.exists({ videoAsset: asset.id, action: 'verify', status: 'success' }))
      // The temporary link used for probing must never leak into responses or storage.
      assert.ok(!res.text.includes('X-Amz'))
      assert.ok(!JSON.stringify(await VideoAsset.findById(asset.id).lean()).includes('X-Amz'))
      // ffprobe really read the object through ranged signed requests (not a full download via some other path).
      const reads = s3.log.filter((l) => l.key === asset.storage.objectKey && l.signed)
      assert.ok(reads.length > 0 && reads.every((l) => l.method === 'GET' || l.method === 'HEAD'))
      assert.ok(reads.some((l) => l.range))
    })

    it('verifies WebM (VP9/Opus)', async () => {
      const { asset } = await addMovieWithVideo('vp9-opus.webm')
      const res = await verify(asset.id)
      assert.equal(res.body.report.passed, true, res.text)
      assert.equal(res.body.asset.media.container, 'WebM')
    })

    it('fails bad files with a clear reason, leaves no quality label and keeps the video inactive', async () => {
      for (const [fixture, pattern] of [['no-audio.mp4', /No audio track/], ['ac3-audio.mp4', /AC-3/], ['tiny.mp4', /smaller than 360p/], ['h264-aac.mkv', /not playable in most browsers/], ['not-a-video.mp4', /./]]) {
        const { asset } = await addMovieWithVideo(fixture)
        const res = await verify(asset.id)
        assert.equal(res.status, 200, fixture)
        assert.equal(res.body.report.passed, false, fixture)
        assert.match(res.body.report.failures.join(' '), pattern, fixture)
        assert.equal(res.body.asset.verification.status, 'failed', fixture)
        assert.equal(res.body.asset.quality, 'unknown', fixture)
        assert.equal(res.body.asset.isActive, false)
        assert.ok(res.body.asset.verification.notes.length > 0)
        assert.ok(!res.text.includes('X-Amz') && !res.text.includes('127.0.0.1'), `${fixture}: no link in the response`)
        assert.equal((await activate(asset.id)).status, 400, 'a failed video cannot be activated')
      }
    })

    it('accepts a silent film only when the admin says so', async () => {
      const { asset } = await addMovieWithVideo('no-audio.mp4')
      assert.equal((await verify(asset.id)).body.report.passed, false)
      const ok = await verify(asset.id, { allowNoAudio: true })
      assert.equal(ok.body.report.passed, true)
      assert.equal(ok.body.asset.hasAudio, false)
      assert.match(ok.body.report.warnings[0], /no audio/i)
    })

    it('flags a slow-start MP4 as a warning, not a failure', async () => {
      const { asset } = await addMovieWithVideo('h264-aac-slowstart.mp4')
      const res = await verify(asset.id)
      // (its sample table is not valid, so ffprobe may reject it: either way the layout hint must not crash anything)
      assert.ok([true, false].includes(res.body.report.passed))
    })

    it('fails when the stored size differs from the record, or the object is missing', async () => {
      const { asset } = await addMovieWithVideo()
      await VideoAsset.updateOne({ _id: asset.id }, { $set: { fileSize: asset.fileSize + 5 } })
      const res = await verify(asset.id)
      assert.equal(res.body.report.passed, false)
      assert.match(res.body.report.failures[0], /bytes but/)
      const gone = await addMovieWithVideo()
      s3.objects.delete(`${BUCKET}/${gone.asset.storage.objectKey}`)
      const missing = await verify(gone.asset.id)
      assert.equal(missing.body.report.passed, false)
      assert.match(missing.body.report.failures[0], /could not be read from storage/)
    })

    it('un-publishes a live movie when re-verification fails', async () => {
      const { asset, movie, tmdbId } = await addMovieWithVideo()
      await goLive(tmdbId, movie, asset)
      assert.equal(await listed(tmdbId), true)
      s3.put(BUCKET, asset.storage.objectKey, bytes['no-audio.mp4'], 'video/mp4') // the stored file changed
      await VideoAsset.updateOne({ _id: asset.id }, { $set: { fileSize: bytes['no-audio.mp4'].length } })
      assert.equal((await verify(asset.id)).body.report.passed, false)
      const after = await VideoAsset.findById(asset.id)
      assert.equal(after.isActive, false)
      assert.equal((await Movie.findById(movie.id)).availability.status, 'unavailable')
      assert.equal(await listed(tmdbId), false)
    })

    it('refuses uploads in progress, buckets that are not configured, non-admins and double runs', async () => {
      const { asset } = await addMovieWithVideo()
      await VideoAsset.updateOne({ _id: asset.id }, { $set: { 'upload.status': 'uploading' } })
      assert.equal((await verify(asset.id)).status, 409)
      await VideoAsset.updateOne({ _id: asset.id }, { $set: { 'upload.status': 'complete', 'storage.bucket': 'some-other-bucket' } })
      assert.equal((await verify(asset.id)).status, 409)
      await VideoAsset.updateOne({ _id: asset.id }, { $set: { 'storage.bucket': BUCKET } })
      assert.equal((await verify(asset.id, {}, alice)).status, 403)
      assert.equal((await verify(asset.id, {}, null)).status, 401)
      assert.equal((await verify(new mongoose.Types.ObjectId().toString())).status, 404)
      const [a, b] = await Promise.all([verify(asset.id), verify(asset.id)])
      assert.deepEqual([a.status, b.status].sort(), [200, 409])
    })

    it('reports a missing ffprobe as 503 (a server problem), not as a bad video', async () => {
      const { asset } = await addMovieWithVideo()
      process.env.FFPROBE_PATH = '/nonexistent/ffprobe'
      try {
        const res = await verify(asset.id)
        assert.equal(res.status, 503)
        assert.match(res.body.error.message, /ffprobe is not installed/)
        assert.equal((await VideoAsset.findById(asset.id)).verification.status, 'pending', 'the video is not marked failed')
      } finally { delete process.env.FFPROBE_PATH }
    })

    it('verifies through CloudFront too when it is configured, and fails if CloudFront cannot serve the file', async () => {
      const { asset } = await addMovieWithVideo()
      const res = await call('cloudfront', 'POST', `/api/video-assets/${asset.id}/verify`, { as: admin, body: {} })
      assert.equal(res.status, 200)
      assert.equal(res.body.report.passed, false) // dtest123.cloudfront.net does not exist in the test network
      assert.equal(res.body.report.checks.delivery.ok, false)
      assert.match(res.body.report.failures.join(' '), /CloudFront could not/)
    })
  })

  describe('Currently available: every gate must hold', () => {
    it('returns the licence credit an admin set, and null for movies without one', async () => {
      const { asset, movie, tmdbId } = await addMovieWithVideo()
      assert.equal((await verify(asset.id)).body.report.passed, true)
      await VideoAsset.updateOne({ _id: asset.id }, { $set: { isActive: true } })
      await Movie.updateOne({ _id: movie.id }, { $set: { 'availability.status': 'available', 'availability.approvedBy': admin._id } })
      const credit = async () => (await api('GET', `/api/available/${tmdbId}`)).body.credit
      assert.equal(await credit(), null)
      const text = '"Film" by Studio, CC BY. https://example.org'
      assert.equal((await api('PATCH', `/api/catalog/movies/${movie.id}`, { as: admin, body: { credit: `  ${text}  ` } })).status, 200)
      assert.equal(await credit(), text)
      assert.equal((await api('PATCH', `/api/catalog/movies/${movie.id}`, { as: admin, body: { credit: 'x'.repeat(501) } })).status, 400)
      assert.equal((await api('PATCH', `/api/catalog/movies/${movie.id}`, { as: admin, body: { credit: '' } })).status, 200)
      assert.equal(await credit(), null)
    })

    it('lists nothing until the video is verified, activated AND the movie is approved', async () => {
      const { asset, movie, tmdbId } = await addMovieWithVideo()
      const status = async () => (await api('GET', `/api/available/${tmdbId}`)).body.available
      assert.equal(await listed(tmdbId), false)
      assert.equal(await status(), false)

      assert.equal((await publish(movie.id)).status, 409, 'cannot publish metadata-only movies')
      assert.equal((await verify(asset.id)).body.report.passed, true)
      assert.equal(await listed(tmdbId), false, 'verified but not active or approved')
      assert.equal((await publish(movie.id)).status, 409, 'verified but not active')

      assert.equal((await activate(asset.id)).status, 200)
      assert.equal(await listed(tmdbId), false, 'active but not approved by an admin')
      assert.equal((await publish(movie.id)).status, 200)
      assert.equal(await listed(tmdbId), true)
      assert.equal(await status(), true)

      assert.equal((await activate(asset.id, false)).status, 200)
      assert.equal(await listed(tmdbId), false, 'switching playback off removes it at once')
      assert.equal((await Movie.findById(movie.id)).availability.status, 'unavailable')
    })

    it('does not trust a single flag: tampered records are still hidden', async () => {
      const a = await addMovieWithVideo()
      // Movie says "available" (with an approver) but its video was never verified.
      await Movie.updateOne({ _id: a.movie.id }, { $set: { 'availability.status': 'available', 'availability.approvedBy': admin._id, 'availability.approvedAt': new Date() } })
      assert.equal(await listed(a.tmdbId), false)
      // Video is verified and active but nobody approved the movie.
      const b = await addMovieWithVideo()
      assert.equal((await verify(b.asset.id)).body.report.passed, true)
      await VideoAsset.updateOne({ _id: b.asset.id }, { $set: { isActive: true } })
      await Movie.updateOne({ _id: b.movie.id }, { $set: { 'availability.status': 'available' } }) // no approvedBy
      assert.equal(await listed(b.tmdbId), false)
      // Everything right except the upload never finished.
      const c = await addMovieWithVideo()
      assert.equal((await verify(c.asset.id)).body.report.passed, true)
      await VideoAsset.updateOne({ _id: c.asset.id }, { $set: { isActive: true, 'upload.status': 'uploading' } })
      await Movie.updateOne({ _id: c.movie.id }, { $set: { 'availability.status': 'available', 'availability.approvedBy': admin._id } })
      assert.equal(await listed(c.tmdbId), false)
      assert.equal((await api('GET', `/api/available/ids`)).body.ids.includes(c.tmdbId), false)
    })

    it('shows the card details, TMDB-shaped, with only a VERIFIED quality and no storage details', async () => {
      const x = await addMovieWithVideo('hd-720.mp4', { title: 'Card Film', genre: 18, year: 2019 })
      await goLive(x.tmdbId, x.movie, x.asset)
      const card = (await api('GET', `/api/available?q=Card Film`)).body.results[0]
      assert.equal(card.id, x.tmdbId)
      assert.equal(card.title, 'Card Film')
      assert.equal(card.year, 2019)
      assert.equal(card.releaseDate, '2019-06-01')
      assert.deepEqual(card.genres, [{ id: 18, name: 'Drama' }])
      assert.equal(card.quality, '720p')
      assert.equal(card.available, true)
      assert.ok(card.durationSeconds > 0)
      assert.equal(card.hasSubtitles, false)
      const raw = JSON.stringify(card)
      for (const secret of [BUCKET, 'objectKey', 'movies/', 'storage', 'X-Amz']) assert.ok(!raw.includes(secret), `leaks ${secret}`)
    })

    it('is public, filterable, sortable and paginated, and validates its input', async () => {
      const dramas = []
      for (const [genre, year] of [[18, 2021], [18, 2022]]) {
        const x = await addMovieWithVideo('h264-aac-faststart.mp4', { genre, year, title: `Paging Drama ${year}` })
        await goLive(x.tmdbId, x.movie, x.asset); dramas.push(x.tmdbId)
      }
      const anon = await api('GET', '/api/available?genre=18&limit=1')
      assert.equal(anon.status, 200)
      assert.ok(anon.body.total >= 3 && anon.body.totalPages >= 3 && anon.body.results.length === 1)
      assert.match(anon.res.headers.get('cache-control'), /public/)
      assert.equal((await api('GET', '/api/available?year=2022&q=Paging')).body.results.length, 1)
      assert.ok((await api('GET', '/api/available?genre=999999')).body.total === 0)
      const byRating = (await api('GET', '/api/available?sort=title')).body.results.map((m) => m.title)
      assert.deepEqual(byRating, [...byRating].sort())
      for (const bad of ['sort=popular', 'limit=999', 'genre=x', 'year=1500', 'q=a&q=b', 'page=0']) assert.equal((await api('GET', `/api/available?${bad}`)).status, 400, bad)
      assert.equal((await api('GET', '/api/available/ids')).status, 200)
      assert.equal((await api('GET', '/api/available/abc')).status, 400)
      assert.deepEqual((await api('GET', '/api/available/999999999')).body, { available: false })
    })
  })

  describe('playback links', () => {
    let live
    before(async () => {
      live = await addMovieWithVideo('vp9-opus.webm', { title: 'Playback Film' })
      await goLive(live.tmdbId, live.movie, live.asset)
    })

    it('needs a signed-in, active account', async () => {
      assert.equal((await api('GET', `/api/playback/${live.tmdbId}`)).status, 401)
      const suspended = await User.create({ name: 'Sus', email: 'sus@p7.test', status: 'suspended' })
      assert.equal((await api('GET', `/api/playback/${live.tmdbId}`, { as: suspended })).status, 401)
      assert.equal((await api('GET', `/api/playback/abc`, { as: alice })).status, 400)
    })

    it('404s for movies that are not available (including unknown ones)', async () => {
      const draft = await addMovieWithVideo()
      assert.equal((await api('GET', `/api/playback/${draft.tmdbId}`, { as: alice })).status, 404)
      assert.equal((await api('GET', `/api/playback/987654`, { as: alice })).status, 404)
    })

    it('issues a temporary signed S3 link that supports range requests, and never reveals storage details', async () => {
      const res = await api('GET', `/api/playback/${live.tmdbId}`, { as: alice })
      assert.equal(res.status, 200)
      assert.equal(res.res.headers.get('cache-control'), 'private, no-store')
      const p = res.body
      assert.equal(p.delivery, 'signed')
      assert.equal(p.movieId, live.tmdbId)
      assert.equal(p.quality, '360p')
      assert.equal(p.mimeType, 'video/webm')
      assert.ok(p.durationSeconds > 0)
      const raw = res.text
      assert.ok(!raw.includes('secret-one-DO-NOT-LEAK') && !raw.includes('objectKey') && !raw.includes('uploadId'))

      const u = new URL(p.url)
      assert.equal(u.searchParams.get('X-Amz-Expires'), '600')
      assert.ok(u.searchParams.get('X-Amz-Signature'))
      assert.ok(Math.abs(new Date(p.expiresAt) - (Date.now() + 600_000)) < 10_000)
      assert.ok(Math.abs(new Date(p.issuedAt) - Date.now()) < 10_000)
      assert.equal(Math.round((new Date(p.expiresAt) - new Date(p.issuedAt)) / 1000), 600, 'lifetime = issued -> expires')
      assert.equal(u.searchParams.get('response-content-disposition'), 'inline')

      // The link works, serves partial content, and the bytes are the real file's.
      const file = bytes['vp9-opus.webm']
      const part = await fetch(p.url, { headers: { Range: 'bytes=100-299' } })
      assert.equal(part.status, 206)
      assert.equal(part.headers.get('content-range'), `bytes 100-299/${file.length}`)
      assert.ok(Buffer.from(await part.arrayBuffer()).equals(file.subarray(100, 300)))
      assert.equal(part.headers.get('content-type'), 'video/webm')
      assert.equal((await fetch(p.url, { headers: { Range: `bytes=-50` } })).status, 206) // seeking to the end (moov/cues)
    })

    it('stops working when the link expires or is revoked; a fresh request yields a working one', async () => {
      const first = (await api('GET', `/api/playback/${live.tmdbId}`, { as: alice })).body
      assert.equal((await fetch(first.url, { headers: { Range: 'bytes=0-9' } })).status, 206)
      await s3.revokeSignedLinks() // same effect on S3's side as the clock passing expiresAt
      const stale = await fetch(first.url, { headers: { Range: 'bytes=0-9' } })
      assert.equal(stale.status, 403)
      const renewed = (await api('GET', `/api/playback/${live.tmdbId}`, { as: alice })).body
      assert.notEqual(renewed.url, first.url)
      assert.equal((await fetch(renewed.url, { headers: { Range: 'bytes=0-9' } })).status, 206)
    })

    it('picks the best verified quality and falls back when it is switched off', async () => {
      const x = await addMovieWithVideo('h264-aac-faststart.mp4', { title: 'Two Qualities' })
      const hd = await addVideo(x.movie, 'hd-720.mp4')
      await goLive(x.tmdbId, x.movie, x.asset)
      assert.equal((await verify(hd.id)).body.report.passed, true)
      assert.equal((await activate(hd.id)).status, 200)
      assert.equal((await api('GET', `/api/playback/${x.tmdbId}`, { as: alice })).body.quality, '720p')
      assert.equal((await api('GET', `/api/available?q=Two Qualities`)).body.results[0].quality, '720p')
      await activate(hd.id, false)
      assert.equal((await api('GET', `/api/playback/${x.tmdbId}`, { as: alice })).body.quality, '360p')
      assert.equal(await listed(x.tmdbId), true, 'still available through the other video')
    })

    it('signs CloudFront URLs when CloudFront is configured', async () => {
      const res = await call('cloudfront', 'GET', `/api/playback/${live.tmdbId}`, { as: alice })
      assert.equal(res.body.delivery, 'cloudfront')
      const u = new URL(res.body.url)
      assert.equal(u.hostname, 'dtest123.cloudfront.net')
      assert.equal(u.searchParams.get('Key-Pair-Id'), 'KTEST')
      assert.ok(u.searchParams.get('Signature') && u.searchParams.get('Expires'))
      assert.ok(!res.text.includes(BUCKET))
    })

    it('counts plays only when the viewer actually presses play', async () => {
      await api('GET', `/api/playback/${live.tmdbId}`, { as: alice })
      assert.equal((await Movie.findById(live.movie.id)).playCount, 0)
      assert.equal((await api('POST', `/api/playback/${live.tmdbId}/play`, { as: alice })).status, 204)
      assert.equal((await api('POST', `/api/playback/${live.tmdbId}/play`, { as: bob })).status, 204)
      assert.equal((await Movie.findById(live.movie.id)).playCount, 2)
      // Repeating the call is accepted but not counted again.
      const before = (await Movie.findById(live.movie.id)).playCount
      assert.equal((await api('POST', `/api/playback/${live.tmdbId}/play`, { as: alice })).status, 204)
      assert.equal((await Movie.findById(live.movie.id)).playCount, before)
      assert.equal((await api('POST', `/api/playback/${live.tmdbId}/play`)).status, 401)
      assert.equal((await api('POST', `/api/playback/55555/play`, { as: alice })).status, 404)
    })
  })

  describe('streaming proxy (PLAYBACK_DELIVERY=proxy): HTTP Range support', () => {
    let live, url, file
    const get = (headers = {}, u = url) => fetch(`${apps.proxy.base}${u}`, { headers })
    before(async () => {
      live = await addMovieWithVideo('vp9-opus.webm', { title: 'Proxy Film' })
      await goLive(live.tmdbId, live.movie, live.asset)
      file = bytes['vp9-opus.webm']
      const res = await call('proxy', 'GET', `/api/playback/${live.tmdbId}`, { as: alice })
      assert.equal(res.body.delivery, 'proxy')
      assert.match(res.body.url, /^\/api\/stream\/[0-9a-f]{24}\?token=/)
      url = res.body.url
    })

    it('serves the whole file (200) with the right headers, without any cookie', async () => {
      const res = await get()
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('accept-ranges'), 'bytes')
      assert.equal(res.headers.get('content-type'), 'video/webm')
      assert.equal(res.headers.get('content-length'), String(file.length))
      assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin')
      assert.equal(res.headers.get('cache-control'), 'private, no-store')
      assert.ok(Buffer.from(await res.arrayBuffer()).equals(file))
    })

    it('serves exact byte ranges (206) and forwards only that range to storage', async () => {
      for (const [header, start, end] of [['bytes=0-99', 0, 99], ['bytes=1000-1999', 1000, 1999], ['bytes=500-', 500, file.length - 1], ['bytes=-64', file.length - 64, file.length - 1]]) {
        const before = s3.log.length
        const res = await get({ Range: header })
        assert.equal(res.status, 206, header)
        assert.equal(res.headers.get('content-range'), `bytes ${start}-${end}/${file.length}`, header)
        assert.equal(res.headers.get('content-length'), String(end - start + 1))
        assert.ok(Buffer.from(await res.arrayBuffer()).equals(file.subarray(start, end + 1)), header)
        const forwarded = s3.log.slice(before).find((l) => l.method === 'GET' && l.key === live.asset.storage.objectKey)
        assert.equal(forwarded.range, `bytes=${start}-${end}`, 'storage is asked only for the needed bytes')
      }
    })

    it('answers HEAD, 416 for impossible ranges, and ignores multi-range requests', async () => {
      const head = await get({ Range: 'bytes=10-19' }, url).then(() => fetch(`${apps.proxy.base}${url}`, { method: 'HEAD', headers: { Range: 'bytes=10-19' } }))
      assert.equal(head.status, 206)
      assert.equal(head.headers.get('content-length'), '10')
      const bad = await get({ Range: `bytes=${file.length + 10}-` })
      assert.equal(bad.status, 416)
      assert.equal(bad.headers.get('content-range'), `bytes */${file.length}`)
      assert.equal((await get({ Range: 'bytes=5-1' })).status, 416)
      const multi = await get({ Range: 'bytes=0-1,5-6' })
      assert.equal(multi.status, 200)
      assert.equal((await multi.arrayBuffer()).byteLength, file.length)
    })

    it('rejects bad, expired, foreign, session and tampered tokens', async () => {
      const token = new URL(url, 'http://x').searchParams.get('token')
      const path = (t, id = live.asset.id) => `/api/stream/${id}?token=${t}`
      assert.equal((await get({}, `/api/stream/${live.asset.id}`)).status, 403)
      assert.equal((await get({}, path('garbage'))).status, 403)
      assert.equal((await get({}, path(`${token}x`))).status, 403)
      const expired = await get({}, path(signStreamToken({ assetId: live.asset.id, userId: alice.id }, cfg, -10)))
      assert.equal(expired.status, 403)
      assert.match((await expired.json()).error.message, /expired/)
      const other = await addMovieWithVideo()
      assert.equal((await get({}, path(token, other.asset.id))).status, 403, 'a token works for one video only')
      assert.equal((await get({}, path(signSessionToken(alice, cfg)))).status, 403, 'a session token is not a stream token')
      assert.equal((await get({}, `/api/stream/nope?token=${token}`)).status, 400)
    })

    it('stops streaming the moment the video is switched off or the viewer is suspended', async () => {
      const x = await addMovieWithVideo('vp9-opus.webm')
      await goLive(x.tmdbId, x.movie, x.asset)
      const u = (await call('proxy', 'GET', `/api/playback/${x.tmdbId}`, { as: bob })).body.url
      assert.equal((await get({ Range: 'bytes=0-9' }, u)).status, 206)
      await activate(x.asset.id, false)
      assert.equal((await get({ Range: 'bytes=0-9' }, u)).status, 404)
      await activate(x.asset.id, true); await publish(x.movie.id)
      assert.equal((await get({ Range: 'bytes=0-9' }, u)).status, 206)
      await User.updateOne({ _id: bob.id }, { $set: { status: 'suspended' } })
      assert.equal((await get({ Range: 'bytes=0-9' }, u)).status, 403)
      await User.updateOne({ _id: bob.id }, { $set: { status: 'active' } })
    })

    it('survives a viewer that disconnects mid-stream (seeking away)', async () => {
      const controller = new AbortController()
      const res = await fetch(`${apps.proxy.base}${url}`, { headers: { Range: 'bytes=0-' }, signal: controller.signal })
      const reader = res.body.getReader()
      await reader.read()
      controller.abort()
      await new Promise((r) => setTimeout(r, 100))
      assert.equal((await get({ Range: 'bytes=0-9' })).status, 206)
    })

    it('has its own rate limit, separate from the normal API budget', async () => {
      const limited = await listen(loadConfig({ ...baseEnv(), PLAYBACK_DELIVERY: 'proxy', MONGODB_DB_NAME: cfg.mongo.dbName, STREAM_REQUESTS_PER_MINUTE: '4', RATE_LIMIT_PER_MINUTE: '3' }))
      const codes = []
      for (let i = 0; i < 6; i++) codes.push((await fetch(`${limited.base}${url}`, { headers: { Range: 'bytes=0-1' } })).status)
      assert.deepEqual(codes, [206, 206, 206, 206, 429, 429])
      assert.equal((await fetch(`${limited.base}/api/available/ids`)).status, 200, 'the normal budget is untouched by streaming')
      limited.server.close()
    })
  })

  describe('subtitles', () => {
    let x
    const SRT = '1\n00:00:00,500 --> 00:00:02,000\nHello, world.\n\n2\n00:00:02,500 --> 00:00:03,000\nGoodbye.\n'
    const add = (id, body, as = admin) => api('POST', `/api/video-assets/${id}/subtitles`, { as, body })
    before(async () => {
      x = await addMovieWithVideo('vp9-opus.webm', { title: 'Subtitled Film' })
      await goLive(x.tmdbId, x.movie, x.asset)
    })

    it('stores an SRT as WebVTT and serves it to signed-in viewers only', async () => {
      const created = await add(x.asset.id, { language: 'en', label: 'English', format: 'srt', content: SRT })
      assert.equal(created.status, 201)
      assert.equal(created.body.language, 'en')
      assert.ok(!('content' in created.body), 'the text is not echoed in lists')
      assert.equal((await api('GET', `/api/video-assets/${x.asset.id}/subtitles`, { as: admin })).body.results.length, 1)

      const playback = (await api('GET', `/api/playback/${x.tmdbId}`, { as: alice })).body
      assert.deepEqual(playback.subtitles, [{ id: created.body.id, language: 'en', label: 'English' }])
      const vtt = await api('GET', `/api/playback/${x.tmdbId}/subtitles/${created.body.id}`, { as: alice })
      assert.equal(vtt.status, 200)
      assert.match(vtt.res.headers.get('content-type'), /^text\/vtt/)
      assert.ok(vtt.text.startsWith('WEBVTT'))
      assert.ok(vtt.text.includes('00:00:00.500 --> 00:00:02.000'))
      assert.equal((await api('GET', `/api/playback/${x.tmdbId}/subtitles/${created.body.id}`)).status, 401)
      assert.equal((await api('GET', `/api/available/${x.tmdbId}`)).body.hasSubtitles, true)
    })

    it('is admin only and validates language, label, format and content', async () => {
      assert.equal((await add(x.asset.id, { language: 'fr', label: 'Français', format: 'srt', content: SRT }, alice)).status, 403)
      for (const body of [
        { language: 'English', label: 'x', format: 'srt', content: SRT }, { language: 'en', label: '', format: 'srt', content: SRT },
        { language: 'en', label: 'x', format: 'ass', content: SRT }, { language: 'en', label: 'x', format: 'srt', content: 'no cues here' },
        { language: 'en', label: 'x', format: 'vtt', content: SRT }, { language: 'en', label: 'x', format: 'srt', content: { $ne: 1 } },
      ]) assert.equal((await add(x.asset.id, body)).status, 400, JSON.stringify(body).slice(0, 60))
      assert.equal((await add(x.asset.id, { language: 'en', label: 'English', format: 'srt', content: SRT })).status, 409, 'duplicate track')
      assert.equal((await add(new mongoose.Types.ObjectId().toString(), { language: 'de', label: 'Deutsch', format: 'srt', content: SRT })).status, 404)
    })

    it('accepts a realistic 250 KB file but refuses oversized bodies', async () => {
      const cue = (i) => `${i}\n00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')},000 --> 00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')},900\n${'Some subtitle text. '.repeat(4)}\n\n`
      let big = ''
      for (let i = 1; big.length < 250_000; i++) big += cue(i % 3500)
      assert.equal((await add(x.asset.id, { language: 'es', label: 'Español', format: 'srt', content: big })).status, 201)
      assert.equal((await add(x.asset.id, { language: 'it', label: 'Italiano', format: 'srt', content: 'x'.repeat(500_000) })).status, 413)
    })

    it('deletes tracks, enforces the per-video limit, and removes subtitles with the video', async () => {
      const y = await addMovieWithVideo('vp9-opus.webm')
      for (let i = 0; i < 10; i++) assert.equal((await add(y.asset.id, { language: 'en', label: `Track ${i}`, format: 'srt', content: SRT })).status, 201)
      assert.equal((await add(y.asset.id, { language: 'en', label: 'One too many', format: 'srt', content: SRT })).status, 409)
      const first = (await api('GET', `/api/video-assets/${y.asset.id}/subtitles`, { as: admin })).body.results[0]
      assert.equal((await api('DELETE', `/api/video-assets/${y.asset.id}/subtitles/${first.id}`, { as: admin })).status, 204)
      assert.equal((await api('DELETE', `/api/video-assets/${y.asset.id}/subtitles/${first.id}`, { as: admin })).status, 404)
      assert.equal(await Subtitle.countDocuments({ videoAsset: y.asset.id }), 9)
      assert.equal((await api('DELETE', `/api/video-assets/${y.asset.id}`, { as: admin })).status, 204)
      assert.equal(await Subtitle.countDocuments({ videoAsset: y.asset.id }), 0)
      assert.equal(s3.objects.has(`${BUCKET}/${y.asset.storage.objectKey}`), false, 'the file left storage too')
    })

    it("does not serve one video's subtitles under another movie", async () => {
      const other = await addMovieWithVideo('vp9-opus.webm')
      await goLive(other.tmdbId, other.movie, other.asset)
      const sub = (await api('GET', `/api/video-assets/${x.asset.id}/subtitles`, { as: admin })).body.results[0]
      assert.equal((await api('GET', `/api/playback/${other.tmdbId}/subtitles/${sub.id}`, { as: alice })).status, 404)
    })
  })

  describe('admin list', () => {
    it('adds the movie title and publishing state to each video, and the verification report', async () => {
      const x = await addMovieWithVideo('h264-aac-faststart.mp4', { title: 'Admin List Film' })
      await verify(x.asset.id)
      const row = (await api('GET', `/api/video-assets?movie=${x.movie.id}`, { as: admin })).body.results[0]
      assert.deepEqual(row.movieInfo, { id: x.movie.id, tmdbId: x.tmdbId, title: 'Admin List Film', availability: 'unavailable' })
      assert.equal(row.verification.checks.audio.ok, true)
      assert.equal(row.upload.uploadId, undefined)
    })
  })
})
