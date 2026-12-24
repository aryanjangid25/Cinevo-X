// Upload API tests WITHOUT a database: the real routers, validators, controllers and Mongoose model validation
// run against an in-memory stand-in for the Movie/VideoAsset/UploadLog collections and a fake S3.
// (Tests against real MongoDB live in db.test.js and need TEST_MONGODB_URI.)
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import mongoose from 'mongoose'
import { Movie, Subtitle, UploadLog, VideoAsset } from '../src/models/index.js'
import { loadStorageConfig } from '../src/storage/config.js'
import { createStorage } from '../src/storage/index.js'
import { createUploadsRouter } from '../src/routes/uploads.js'
import { createStorageRouter } from '../src/routes/storage.js'
import { createVideoAssetsRouter } from '../src/routes/videoAssets.js'
import { errorHandler, notFound } from '../src/middleware/errorHandler.js'
import { createFakeS3, ENV_ACCOUNT1, ENV_ACCOUNT2 } from './fakeS3.js'

const MB = 1024 ** 2
const GB = 1024 ** 3
const frac = (gb) => Math.floor(gb * GB)
const oid = () => new mongoose.Types.ObjectId()

let fake, storage, server, base, assets, logs, movie

function installStore() {
  assets = new Map()
  logs = []
  movie = { _id: oid(), tmdbId: 603, title: 'The Matrix' }
  const wire = (doc) => {
    doc.save = async () => { await doc.validate(); return doc }
    doc.deleteOne = async () => { assets.delete(String(doc._id)) }
    return doc
  }
  mock.method(Movie, 'findById', async (id) => (String(id) === String(movie._id) ? movie : null))
  mock.method(Movie, 'updateOne', async () => ({}))
  mock.method(Subtitle, 'deleteMany', async () => ({}))
  mock.method(VideoAsset, 'exists', async () => null)
  mock.method(UploadLog, 'create', async (entry) => { logs.push(entry); return entry })
  mock.method(VideoAsset, 'create', async (data) => {
    const doc = wire(new VideoAsset(data))
    await doc.validate()
    assets.set(String(doc._id), doc)
    return doc
  })
  mock.method(VideoAsset, 'findById', async (id) => assets.get(String(id)) ?? null)
  mock.method(VideoAsset, 'countDocuments', async () => [...assets.values()].filter((a) => a.upload.status === 'uploading').length)
  mock.method(VideoAsset, 'find', () => {
    const rows = [...assets.values()].filter((a) => a.upload.status === 'uploading')
    const q = { sort: () => q, skip: () => q, limit: () => q, then: (ok, bad) => Promise.resolve(rows).then(ok, bad) }
    return q
  })
  mock.method(VideoAsset, 'aggregate', async () => {
    const by = new Map()
    for (const a of assets.values()) {
      const r = by.get(a.storage.accountId) ?? { _id: a.storage.accountId, usedBytes: 0, reservedBytes: 0, files: 0, uploading: 0 }
      if (a.upload.status === 'uploading') { r.reservedBytes += a.fileSize; r.uploading += 1 } else { r.usedBytes += a.fileSize; r.files += 1 }
      by.set(a.storage.accountId, r)
    }
    return [...by.values()]
  })
}

async function startServer(env) {
  fake = createFakeS3()
  storage = createStorage(loadStorageConfig(env), { clientFactory: fake.clientFactory })
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { // stands in for the real session middleware
    const role = req.get('x-role')
    if (role) req.user = { _id: oid(), role }
    next()
  })
  app.use('/api/uploads', createUploadsRouter({ storage }))
  app.use('/api/storage', createStorageRouter({ storage }))
  app.use('/api/video-assets', createVideoAssetsRouter({ storage }))
  app.use(notFound)
  app.use(errorHandler)
  await new Promise((resolve) => { server = app.listen(0, resolve) })
  base = `http://127.0.0.1:${server.address().port}`
}

async function call(method, path, { as = 'admin', body } = {}) {
  const headers = {}
  if (as) headers['x-role'] = as
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}
const get = (p, o) => call('GET', p, o)
const post = (p, body, o) => call('POST', p, { ...o, body })
const del = (p, o) => call('DELETE', p, o)

const start = (fileSize, extra = {}) => post('/api/uploads', { movie: String(movie._id), fileName: 'The Matrix (1999).mp4', fileSize, ...extra })

// Plays the browser: asks for URLs for the given parts and "uploads" them.
async function uploadParts(id, partNumbers, partSize, lastPartSize) {
  const signed = await post(`/api/uploads/${id}/parts`, { partNumbers })
  assert.equal(signed.status, 200)
  const etags = []
  for (const { partNumber, url, expiresAt } of signed.body.urls) {
    const size = lastPartSize && partNumber === Math.max(...partNumbers) ? lastPartSize : partSize
    etags.push(fake.browserPut({ url, expiresAt }, { size, headers: signed.body.headers }))
  }
  return etags
}

describe('upload API', () => {
  before(() => startServer({ ...ENV_ACCOUNT1, ...ENV_ACCOUNT2, S3_ACCOUNT1_STORAGE_LIMIT_GB: '2', S3_ACCOUNT2_STORAGE_LIMIT_GB: '2' }))
  after(() => server.close())
  beforeEach(() => { installStore(); fake.objects.clear(); fake.sessions.clear(); fake.calls.length = 0 })
  afterEach(() => mock.restoreAll())

  describe('access control', () => {
    it('is admin only: 401 when signed out, 403 for members', async () => {
      for (const [m, p] of [['GET', '/api/uploads'], ['POST', '/api/uploads'], ['POST', '/api/uploads/' + oid() + '/abort'], ['GET', '/api/storage'], ['POST', '/api/storage/account1/test'], ['DELETE', '/api/video-assets/' + oid()]]) {
        assert.equal((await call(m, p, { as: null, body: m === 'POST' ? {} : undefined })).status, 401, `${m} ${p} signed out`)
        assert.equal((await call(m, p, { as: 'user', body: m === 'POST' ? {} : undefined })).status, 403, `${m} ${p} member`)
      }
    })
  })

  describe('starting an upload', () => {
    it('plans a single-request upload for a small file', async () => {
      const res = await start(50 * MB)
      assert.equal(res.status, 201)
      assert.deepEqual(res.body.upload, { mode: 'single', partSize: 50 * MB, partCount: 1, contentType: 'video/mp4' })
      const a = res.body.asset
      assert.equal(a.upload.status, 'uploading')
      assert.equal(a.storage.accountId, 'account1')
      assert.match(a.storage.objectKey, /^movies\/603\/[0-9a-f-]{36}\/The-Matrix-1999.mp4$/)
      assert.equal(a.verification.status, 'pending')
      assert.equal(a.isActive, false)
      assert.equal(fake.callsTo('CreateMultipartUploadCommand').length, 0)
    })

    it('plans a multipart upload for a large file and never reveals the S3 session id', async () => {
      const res = await start(250 * MB)
      assert.equal(res.status, 201)
      assert.equal(res.body.upload.mode, 'multipart')
      assert.equal(res.body.upload.partCount, 16)
      const stored = [...assets.values()][0].upload.uploadId
      assert.ok(stored.startsWith('upload-'))
      assert.ok(!JSON.stringify(res.body).includes(stored), 'upload id must not be sent to the browser')
      assert.equal(fake.sessions.size, 1)
      assert.equal(logs.at(-1).status, 'in_progress')
    })

    it('rejects unsupported formats, empty files and unknown movies', async () => {
      assert.equal((await post('/api/uploads', { movie: String(movie._id), fileName: 'x.exe', fileSize: 10 })).status, 400)
      assert.equal((await start(0)).status, 400)
      assert.equal((await post('/api/uploads', { movie: String(oid()), fileName: 'x.mp4', fileSize: 10 })).status, 404)
      assert.equal((await post('/api/uploads', { movie: 'nope', fileName: 'x.mp4', fileSize: 10 })).status, 400)
      assert.equal(assets.size, 0)
    })

    it('rejects files over the size limit', async () => {
      assert.equal((await start(11 * GB, { accountId: 'account1' })).status, 413)
    })

    it('chooses the account: default, explicit, and never an unconfigured one', async () => {
      assert.equal((await start(MB)).body.asset.storage.accountId, 'account1')
      const two = await start(MB, { accountId: 'account2' })
      assert.equal(two.body.asset.storage.accountId, 'account2')
      assert.equal(two.body.asset.storage.bucket, 'cineverse-videos-two')
      assert.equal((await start(MB, { accountId: 'bogus_1' })).status, 409)
    })

    it('enforces the soft storage limit, counting uploads still in progress', async () => {
      assert.equal((await start(frac(1.5), { accountId: 'account1' })).status, 201)
      assert.equal((await start(1 * GB, { accountId: 'account1' })).status, 409) // 1.5 + 1 > 2 GB
      const auto = await start(1 * GB) // automatic choice falls through to account 2
      assert.equal(auto.body.asset.storage.accountId, 'account2')
    })

    it('cleans up and reports 502 when S3 refuses to start the upload', async () => {
      fake.failNext('CreateMultipartUploadCommand', fake.awsError('AccessDenied', 403))
      const res = await start(250 * MB)
      assert.equal(res.status, 502)
      assert.equal(assets.size, 0)
      assert.equal(logs.at(-1).status, 'failed')
    })
  })

  describe('transferring and completing', () => {
    it('signs part URLs on demand, validates part numbers, and lets a single upload be signed again', async () => {
      const { asset, upload } = (await start(250 * MB)).body
      const signed = await post(`/api/uploads/${asset.id}/parts`, { partNumbers: [1, 2, 2] })
      assert.deepEqual(signed.body.urls.map((u) => u.partNumber), [1, 2])
      const url = new URL(signed.body.urls[0].url)
      assert.equal(url.pathname, `/${asset.storage.objectKey}`)
      assert.equal(url.searchParams.get('uploadId'), assets.get(asset.id).upload.uploadId)
      assert.equal((await post(`/api/uploads/${asset.id}/parts`, { partNumbers: [upload.partCount + 1] })).status, 400)
      assert.equal((await post(`/api/uploads/${asset.id}/parts`, { partNumbers: [] })).status, 400)
      assert.equal((await post(`/api/uploads/${asset.id}/parts`, { partNumbers: [0] })).status, 400)

      const one = (await start(MB)).body.asset
      const s1 = await post(`/api/uploads/${one.id}/parts`, { partNumbers: [1] })
      assert.deepEqual(s1.body.headers, { 'Content-Type': 'video/mp4' })
      assert.equal(s1.body.urls.length, 1)
    })

    it('completes a single-request upload once the file has arrived with the right size', async () => {
      const size = 40 * MB // below the 100 MB multipart threshold
      const { asset, upload } = (await start(size)).body
      assert.equal(upload.mode, 'single')
      await uploadParts(asset.id, [1], size)
      const done = await post(`/api/uploads/${asset.id}/complete`)
      assert.equal(done.status, 200)
      assert.equal(done.body.asset.upload.status, 'complete')
      assert.ok(done.body.asset.upload.completedAt)
      assert.equal(logs.at(-1).status, 'success')
      assert.equal((await post(`/api/uploads/${asset.id}/complete`)).status, 200) // finishing twice is harmless
    })

    it('multipart: reports missing parts, then completes', async () => {
      const started = (await start(150 * MB)).body // 10 parts of 16 MB (the last is 6 MB)
      assert.equal(started.upload.partCount, 10)
      const id = started.asset.id
      await uploadParts(id, [1, 2, 3, 4, 5, 6, 7, 8, 9], 16 * MB)
      const early = await post(`/api/uploads/${id}/complete`)
      assert.equal(early.status, 409)
      assert.match(early.body.error.details[0].message, /Missing: 10/)
      await uploadParts(id, [10], 6 * MB)
      const done = await post(`/api/uploads/${id}/complete`)
      assert.equal(done.status, 200)
      assert.equal(done.body.asset.upload.uploadId, undefined)
      assert.equal(fake.callsTo('CompleteMultipartUploadCommand').length, 1)
      assert.equal(fake.objects.get(`cineverse-videos-one/${started.asset.storage.objectKey}`).size, 9 * 16 * MB + 6 * MB)
    })

    it('can be retried when S3 assembled the file but saving the result failed', async () => {
      const { asset } = (await start(150 * MB)).body // 10 parts of 16 MB, the last one 6 MB
      await uploadParts(asset.id, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 16 * MB, 6 * MB)
      const doc = assets.get(asset.id)
      const real = doc.save
      const { uploadId } = doc.upload
      doc.save = async () => {
        doc.save = real
        Object.assign(doc.upload, { status: 'uploading', uploadId, completedAt: undefined }) // nothing was written
        throw new Error('database is away')
      }
      try {
        assert.equal((await post(`/api/uploads/${asset.id}/complete`)).status, 500)
        const resume = await call('GET', `/api/uploads/${asset.id}`)
        assert.equal(resume.body.upload.parts.length, resume.body.upload.partCount)
        const retry = await post(`/api/uploads/${asset.id}/complete`)
        assert.equal(retry.status, 200)
        assert.equal(retry.body.asset.upload.status, 'complete')
        assert.equal(fake.callsTo('CompleteMultipartUploadCommand').length, 1)
      } finally { doc.save = real }
    })

    it('discards the file when the stored size is not what was announced', async () => {
      const { asset } = (await start(40 * MB)).body
      await uploadParts(asset.id, [1], 39 * MB) // browser sent a different file
      const done = await post(`/api/uploads/${asset.id}/complete`)
      assert.equal(done.status, 422)
      assert.equal(assets.size, 0)
      assert.equal(fake.objects.size, 0)
      assert.equal(logs.at(-1).status, 'failed')
    })

    it('says so when nothing has been uploaded yet', async () => {
      const { asset } = (await start(40 * MB)).body
      assert.equal((await post(`/api/uploads/${asset.id}/complete`)).status, 409)
    })

    it('rejects an upload URL that did not carry the required Content-Type (signature would not match)', async () => {
      const { asset } = (await start(MB)).body
      const signed = await post(`/api/uploads/${asset.id}/parts`, { partNumbers: [1] })
      assert.throws(() => fake.browserPut(signed.body.urls[0], { size: MB, headers: {} }), /SignatureDoesNotMatch/)
    })
  })

  describe('resuming and failure recovery', () => {
    it('lists the parts S3 already has so an interrupted upload can continue', async () => {
      const { asset } = (await start(150 * MB)).body
      await uploadParts(asset.id, [1, 2, 3], 16 * MB)
      const status = await get(`/api/uploads/${asset.id}`)
      assert.deepEqual(status.body.upload.parts.map((p) => p.partNumber), [1, 2, 3])
      assert.equal(status.body.upload.partCount, 10)
      const active = await get('/api/uploads')
      assert.equal(active.body.total, 1)
    })

    it('reports an expired S3 session as 410 so the admin can cancel and restart', async () => {
      const { asset } = (await start(150 * MB)).body
      fake.expireSession(assets.get(asset.id).upload.uploadId)
      assert.equal((await get(`/api/uploads/${asset.id}`)).status, 410)
      assert.equal((await post(`/api/uploads/${asset.id}/abort`)).status, 204) // still cancellable
      assert.equal(assets.size, 0)
    })
  })

  describe('cancelling', () => {
    it('aborts the S3 session, removes the record and logs it', async () => {
      const { asset } = (await start(150 * MB)).body
      await uploadParts(asset.id, [1, 2], 16 * MB)
      assert.equal((await post(`/api/uploads/${asset.id}/abort`, { reason: 'cancelled' })).status, 204)
      assert.equal(fake.sessions.size, 0)
      assert.equal(assets.size, 0)
      assert.equal(logs.at(-1).status, 'cancelled')
      assert.equal((await get(`/api/uploads/${asset.id}`)).status, 404)
    })

    it('logs a browser-reported failure and also removes any stray object', async () => {
      const { asset } = (await start(MB)).body
      await uploadParts(asset.id, [1], MB)
      assert.equal(fake.objects.size, 1)
      assert.equal((await post(`/api/uploads/${asset.id}/abort`, { reason: 'failed', message: 'Network lost' })).status, 204)
      assert.equal(fake.objects.size, 0)
      assert.equal(logs.at(-1).status, 'failed')
      assert.match(logs.at(-1).message, /Network lost/)
    })

    it('refuses to "cancel" a finished upload', async () => {
      const { asset } = (await start(MB)).body
      await uploadParts(asset.id, [1], MB)
      await post(`/api/uploads/${asset.id}/complete`)
      assert.equal((await post(`/api/uploads/${asset.id}/abort`)).status, 409)
      assert.equal(assets.size, 1)
    })
  })

  describe('an unfinished upload can never be played', () => {
    it('cannot be verified or activated while uploading', async () => {
      const { asset } = (await start(MB)).body
      const doc = assets.get(asset.id)
      doc.verification.status = 'verified'
      doc.quality = '1080p'
      doc.durationSeconds = 100
      await assert.rejects(() => doc.validate(), /still uploading/)
      doc.verification.status = 'pending'
      doc.isActive = true
      await assert.rejects(() => doc.validate(), /still uploading|verified/)
    })
  })

  describe('deleting videos', () => {
    const finish = async (extra) => {
      const { asset } = (await start(MB, extra)).body
      await uploadParts(asset.id, [1], MB)
      return (await post(`/api/uploads/${asset.id}/complete`)).body.asset
    }

    it('removes the file from S3 and then the record', async () => {
      const asset = await finish()
      assert.equal(fake.objects.size, 1)
      assert.equal((await del(`/api/video-assets/${asset.id}`)).status, 204)
      assert.equal(fake.objects.size, 0)
      assert.equal(assets.size, 0)
      assert.equal(logs.at(-1).action, 'delete')
      assert.equal(logs.at(-1).status, 'success')
    })

    it('deletes from the right account', async () => {
      const asset = await finish({ accountId: 'account2' })
      await del(`/api/video-assets/${asset.id}`)
      assert.deepEqual(fake.callsTo('DeleteObjectCommand').at(-1).input.Bucket, 'cineverse-videos-two')
    })

    it('keeps the record when S3 fails, so no orphaned file is left untracked', async () => {
      const asset = await finish()
      fake.failNext('DeleteObjectCommand', fake.awsError('InternalError', 500))
      assert.equal((await del(`/api/video-assets/${asset.id}`)).status, 502)
      assert.equal(assets.size, 1)
      assert.equal(logs.at(-1).status, 'failed')
      assert.equal((await del(`/api/video-assets/${asset.id}`)).status, 204) // retry works
    })

    it('never deletes from a bucket the server is not configured for', async () => {
      const foreign = await post('/api/video-assets', { movie: String(movie._id), fileName: 'x.mp4', fileSize: 5, storage: { accountId: 'account1', bucket: 'someone-elses-bucket', objectKey: 'movies/x.mp4' } })
      assert.equal(foreign.status, 400) // registering is refused for a configured account with a different bucket
      const legacy = await post('/api/video-assets', { movie: String(movie._id), fileName: 'x.mp4', fileSize: 5, storage: { accountId: 'account9', bucket: 'legacy-bucket', objectKey: 'movies/x.mp4' } })
      assert.equal(legacy.status, 201) // unconfigured account: metadata only
      assert.equal((await del(`/api/video-assets/${legacy.body.id}`)).status, 409)
      assert.equal(fake.callsTo('DeleteObjectCommand').length, 0)
      assert.equal((await del(`/api/video-assets/${legacy.body.id}?metadataOnly=true`)).status, 204)
    })

    it('deleting an in-progress upload cancels it', async () => {
      const { asset } = (await start(150 * MB)).body
      assert.equal((await del(`/api/video-assets/${asset.id}`)).status, 204)
      assert.equal(fake.sessions.size, 0)
    })
  })

  describe('registering a file that is already in S3', () => {
    it('checks that it exists and uses its real size', async () => {
      const payload = (key) => ({ movie: String(movie._id), fileName: 'a.mp4', fileSize: 1, storage: { accountId: 'account1', bucket: 'cineverse-videos-one', objectKey: key } })
      assert.equal((await post('/api/video-assets', payload('movies/603/missing.mp4'))).status, 400)
      fake.objects.set('cineverse-videos-one/movies/603/here.mp4', { size: 777, contentType: 'video/mp4' })
      const ok = await post('/api/video-assets', payload('movies/603/here.mp4'))
      assert.equal(ok.status, 201)
      assert.equal(ok.body.fileSize, 777)
      assert.equal(ok.body.upload.status, 'complete')
    })
  })

  describe('storage overview', () => {
    it('shows both accounts, usage and alerts - and no credentials', async () => {
      const a = (await start(MB)).body.asset
      await uploadParts(a.id, [1], MB)
      await post(`/api/uploads/${a.id}/complete`)
      await start(frac(1.7), { accountId: 'account2' }) // still uploading: reserved, 85% of 2 GB
      const res = await get('/api/storage')
      assert.equal(res.status, 200)
      const [one, two] = res.body.accounts
      assert.equal(one.usedBytes, MB)
      assert.equal(one.files, 1)
      assert.equal(one.level, 'ok')
      assert.equal(two.reservedBytes, frac(1.7))
      assert.equal(two.level, 'warning')
      assert.equal(res.body.totalBytes, MB + frac(1.7))
      const text = JSON.stringify(res.body)
      assert.ok(!text.includes('secret-') && !text.includes('AKIA'))
    })

    it('can measure the real bucket and test a connection', async () => {
      fake.objects.set('cineverse-videos-one/movies/1/a.mp4', { size: 1000 })
      const live = await get('/api/storage?live=true')
      assert.deepEqual(live.body.accounts[0].bucketUsage, { bytes: 1000, objects: 1, truncated: false })
      const test = await post('/api/storage/account1/test', {})
      assert.equal(test.body.ok, true)
      assert.equal((await post('/api/storage/bogus/test', {})).status, 409)
    })
  })
})

describe('upload API with storage not configured', () => {
  before(() => startServer({}))
  after(() => server.close())
  beforeEach(installStore)
  afterEach(() => mock.restoreAll())

  it('refuses uploads with a clear 503 while everything else keeps working', async () => {
    assert.equal((await start(MB)).status, 503)
    const overview = await get('/api/storage')
    assert.equal(overview.body.configured, false)
    assert.ok(overview.body.accounts.every((a) => a.status === 'not_configured'))
  })
})

describe('Account 2 unavailable', () => {
  before(() => startServer({ ...ENV_ACCOUNT1, S3_ACCOUNT2_BUCKET: 'cineverse-videos-two' })) // half-configured
  after(() => server.close())
  beforeEach(installStore)
  afterEach(() => mock.restoreAll())

  it('keeps working on Account 1', async () => {
    const res = await start(MB)
    assert.equal(res.status, 201)
    assert.equal(res.body.asset.storage.accountId, 'account1')
    assert.equal((await start(MB, { accountId: 'account2' })).status, 409)
    const overview = await get('/api/storage')
    assert.equal(overview.body.accounts[1].status, 'misconfigured')
  })
})
