import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { loadStorageConfig, publicAccount } from '../src/storage/config.js'
import { buildObjectKey, contentTypeFor, planUpload, sanitizeFileName } from '../src/storage/keys.js'
import { createStorage, mapS3Error } from '../src/storage/index.js'
import { extractDriveFileId } from '../src/storage/drive.js'
import { storageAlert } from '../src/storage/usage.js'
import { loadConfig } from '../src/config.js'
import { HttpError } from '../src/utils/httpError.js'
import { createFakeS3, ENV_ACCOUNT1, ENV_ACCOUNT2 } from './fakeS3.js'

const MB = 1024 ** 2
const GB = 1024 ** 3
const make = (env = {}) => {
  const fake = createFakeS3()
  const storage = createStorage(loadStorageConfig({ ...ENV_ACCOUNT1, ...env }), { clientFactory: fake.clientFactory })
  return { fake, storage }
}

describe('storage configuration', () => {
  it('works with only Account 1 configured; Account 2 (and Drive) are simply not configured', () => {
    const c = loadStorageConfig(ENV_ACCOUNT1)
    assert.deepEqual(c.accounts.map((a) => [a.id, a.status]), [['account1', 'ready'], ['account2', 'not_configured'], ['drive', 'not_configured']])
  })

  it('reads two independent accounts with their own bucket, region and credentials', () => {
    const c = loadStorageConfig({ ...ENV_ACCOUNT1, ...ENV_ACCOUNT2 })
    assert.deepEqual(c.accounts.map((a) => [a.bucket, a.region, a.accessKeyId]), [
      ['cineverse-videos-one', 'ap-south-1', 'AKIATESTACCOUNT1'], ['cineverse-videos-two', 'us-east-1', 'AKIATESTACCOUNT2'], ['drive', null, null]])
  })

  it('marks a half-configured account as misconfigured (with reasons) instead of crashing', () => {
    const c = loadStorageConfig({ ...ENV_ACCOUNT1, S3_ACCOUNT2_BUCKET: 'cineverse-videos-two' })
    const two = c.accounts[1]
    assert.equal(two.status, 'misconfigured')
    assert.ok(two.problems.some((p) => p.includes('S3_ACCOUNT2_ACCESS_KEY_ID')))
    assert.equal(c.accounts[0].status, 'ready')
  })

  it('rejects invalid bucket names and regions', () => {
    const c = loadStorageConfig({ ...ENV_ACCOUNT1, S3_ACCOUNT1_BUCKET: 'Bad_Bucket', S3_ACCOUNT1_REGION: 'mars' })
    assert.equal(c.accounts[0].status, 'misconfigured')
    assert.equal(c.accounts[0].problems.length, 2)
  })

  it('can switch an account off without removing its settings', () => {
    const c = loadStorageConfig({ ...ENV_ACCOUNT1, ...ENV_ACCOUNT2, S3_ACCOUNT2_ENABLED: 'false' })
    assert.equal(c.accounts[1].status, 'disabled')
  })

  it('defaults to a conservative 5 GB soft limit; 0 means no CineVerse limit', () => {
    assert.equal(loadStorageConfig(ENV_ACCOUNT1).accounts[0].limitBytes, 5 * GB)
    assert.equal(loadStorageConfig({ ...ENV_ACCOUNT1, S3_ACCOUNT1_STORAGE_LIMIT_GB: '0' }).accounts[0].limitBytes, 0)
    assert.equal(loadStorageConfig({ ...ENV_ACCOUNT1, S3_ACCOUNT1_STORAGE_LIMIT_GB: '1.5' }).accounts[0].limitBytes, 1.5 * GB)
  })

  it('fails fast on an unknown strategy or default account, and clamps unsafe numbers', () => {
    assert.throws(() => loadStorageConfig({ S3_STORAGE_STRATEGY: 'random' }), /S3_STORAGE_STRATEGY/)
    assert.throws(() => loadStorageConfig({ S3_DEFAULT_ACCOUNT: 'account9' }), /S3_DEFAULT_ACCOUNT/)
    const c = loadStorageConfig({ S3_PART_SIZE_MB: '1', S3_PRESIGN_TTL_SECONDS: '999999' })
    assert.equal(c.partSizeBytes, 5 * MB) // S3's minimum part size
    assert.equal(c.presignTtlSeconds, 3600)
  })

  it('never exposes credentials through publicAccount()', () => {
    const json = JSON.stringify(loadStorageConfig({ ...ENV_ACCOUNT1, ...ENV_ACCOUNT2 }).accounts.map(publicAccount))
    assert.ok(!json.includes('secret-one') && !json.includes('secret-two') && !json.includes('AKIA'))
  })

  it('is part of the main config, and the app still loads with no storage settings at all', () => {
    const c = loadConfig({ NODE_ENV: 'development' })
    assert.ok(c.storage.accounts.every((a) => a.status === 'not_configured'))
    assert.equal(createStorage(c.storage).isConfigured(), false)
  })
})

describe('object keys and upload planning', () => {
  it('only accepts supported video formats', () => {
    assert.equal(contentTypeFor('Film.MP4'), 'video/mp4')
    assert.equal(contentTypeFor('a.mkv'), 'video/x-matroska')
    assert.equal(contentTypeFor('virus.exe'), null)
    assert.equal(contentTypeFor('noextension'), null)
  })

  it('sanitises file names so they cannot escape the key prefix', () => {
    assert.equal(sanitizeFileName('../../etc/passwd.mp4'), 'passwd.mp4')
    assert.equal(sanitizeFileName('C:\\evil\\Movie Final (v2).MP4'), 'Movie-Final-v2.mp4')
    assert.equal(sanitizeFileName('....mp4'), 'video.mp4')
    const key = buildObjectKey({ tmdbId: 603, fileName: '../x y.mp4', id: 'abc' })
    assert.equal(key, 'movies/603/abc/x-y.mp4')
    assert.ok(!key.includes('..'))
  })

  const cfg = { partSizeBytes: 16 * MB, multipartThresholdBytes: 100 * MB }
  it('uses one request for small files and parts for large ones', () => {
    assert.deepEqual(planUpload(50 * MB, cfg), { mode: 'single', partSize: 50 * MB, partCount: 1 })
    assert.equal(planUpload(100 * MB, cfg).mode, 'single')
    assert.deepEqual(planUpload(100 * MB + 1, cfg), { mode: 'multipart', partSize: 16 * MB, partCount: 7 })
    assert.equal(planUpload(250 * MB, cfg).partCount, 16)
  })

  it('grows the part size so any file fits within S3\'s 10,000-part limit', () => {
    const plan = planUpload(500 * GB, cfg)
    assert.ok(plan.partCount <= 10_000)
    assert.ok(plan.partSize * plan.partCount >= 500 * GB)
  })
})

describe('storage alerts', () => {
  const alert = (usedBytes, limitBytes = 100) => storageAlert({ usedBytes, limitBytes, alertPercent: 80 }).level
  it('levels', () => {
    assert.equal(alert(10), 'ok')
    assert.equal(alert(80), 'warning')
    assert.equal(alert(95), 'critical')
    assert.equal(alert(100), 'full')
    assert.equal(alert(10, 0), 'none')
  })
})

describe('account selection', () => {
  it('uses Account 1 by default and when Account 2 is unavailable', () => {
    const { storage } = make()
    assert.equal(storage.choose({ fileSize: MB }).id, 'account1')
  })

  it('honours the default-account setting and an explicit choice', () => {
    const { storage } = make({ ...ENV_ACCOUNT2, S3_DEFAULT_ACCOUNT: 'account2' })
    assert.equal(storage.choose({ fileSize: MB }).id, 'account2')
    assert.equal(storage.choose({ fileSize: MB, accountId: 'account1' }).id, 'account1')
  })

  it('never silently swaps an explicit choice that is unavailable', () => {
    const { storage } = make()
    assert.throws(() => storage.choose({ fileSize: MB, accountId: 'account2' }), (e) => e instanceof HttpError && e.status === 409)
  })

  it('moves on to the next account when the preferred one is full, and refuses when none has room', () => {
    const { storage } = make({ ...ENV_ACCOUNT2, S3_ACCOUNT1_STORAGE_LIMIT_GB: '1', S3_ACCOUNT2_STORAGE_LIMIT_GB: '1' })
    const usage = new Map([['account1', 1 * GB - MB]])
    assert.equal(storage.choose({ fileSize: 10 * MB, usage }).id, 'account2')
    assert.throws(() => storage.choose({ fileSize: 10 * MB, accountId: 'account1', usage }), /no room/)
    const full = new Map([['account1', GB], ['account2', GB]])
    assert.throws(() => storage.choose({ fileSize: MB, usage: full }), (e) => e.status === 409)
  })

  it('"least-used" picks the emptier account', () => {
    const { storage } = make({ ...ENV_ACCOUNT2, S3_STORAGE_STRATEGY: 'least-used', S3_ACCOUNT1_STORAGE_LIMIT_GB: '10', S3_ACCOUNT2_STORAGE_LIMIT_GB: '10' })
    assert.equal(storage.choose({ fileSize: MB, usage: new Map([['account1', 5 * GB], ['account2', GB]]) }).id, 'account2')
    assert.equal(storage.choose({ fileSize: MB, usage: new Map([['account1', GB], ['account2', 5 * GB]]) }).id, 'account1')
  })

  it('reports "not configured" (503) when there is no storage at all', () => {
    const storage = createStorage(loadStorageConfig({}))
    assert.throws(() => storage.choose({ fileSize: MB }), (e) => e.status === 503)
  })
})

describe('S3 operations (fake S3 below the real SDK)', () => {
  it('signs real presigned URLs: right bucket and key, short expiry, no checksum baked in', async () => {
    const { storage } = make()
    const part = await storage.presignPart('account1', { key: 'movies/1/x/a.mp4', uploadId: 'u1', partNumber: 3 })
    const url = new URL(part.url)
    assert.equal(url.hostname, 'cineverse-videos-one.s3.ap-south-1.amazonaws.com')
    assert.equal(url.pathname, '/movies/1/x/a.mp4')
    assert.equal(url.searchParams.get('partNumber'), '3')
    assert.equal(url.searchParams.get('uploadId'), 'u1')
    assert.equal(url.searchParams.get('X-Amz-Expires'), '900')
    assert.ok(url.searchParams.get('X-Amz-Signature'))
    assert.ok(![...url.searchParams.keys()].some((k) => k.toLowerCase().includes('checksum')), 'a baked-in checksum would make browser uploads fail')
    assert.ok(!part.url.includes('secret-one'))
    assert.ok(new Date(part.expiresAt) > new Date())

    const put = await storage.presignPut('account1', { key: 'movies/1/x/a.mp4', contentType: 'video/mp4' })
    assert.ok(new URL(put.url).searchParams.get('X-Amz-SignedHeaders').includes('content-type'))
  })

  it('runs a whole multipart upload and verifies the stored size', async () => {
    const { fake, storage } = make()
    const key = 'movies/1/x/a.mp4'
    const uploadId = await storage.createMultipart('account1', { key, contentType: 'video/mp4' })
    for (const n of [1, 2, 3]) {
      const signed = await storage.presignPart('account1', { key, uploadId, partNumber: n })
      fake.browserPut(signed, { size: n === 3 ? 1 * MB : 16 * MB })
    }
    const parts = await storage.listParts('account1', { key, uploadId })
    assert.deepEqual(parts.map((p) => p.partNumber), [1, 2, 3])
    await storage.completeMultipart('account1', { key, uploadId, parts })
    assert.deepEqual(await storage.head('account1', { key }), { size: 33 * MB, contentType: 'video/mp4' })
    await storage.deleteObject('account1', { key })
    assert.equal(await storage.head('account1', { key }), null)
  })

  it('treats aborting an already-gone upload as success', async () => {
    const { storage } = make()
    await storage.abortMultipart('account1', { key: 'k', uploadId: 'does-not-exist' })
  })

  it('maps AWS failures to safe errors without leaking raw messages', () => {
    const denied = mapS3Error(Object.assign(new Error('User arn:aws:iam::123456789012:user/x is not authorized'), { name: 'AccessDenied' }))
    assert.equal(denied.status, 502)
    assert.ok(!denied.message.includes('123456789012'))
    assert.equal(mapS3Error(Object.assign(new Error('x'), { name: 'NoSuchUpload' })).status, 410)
  })

  it('connection test reports each check and Block Public Access', async () => {
    const { storage } = make()
    const result = await storage.probe('account1')
    assert.equal(result.ok, true)
    assert.equal(result.checks.blockPublicAccess.state, 'fully_enabled')
    const { fake: f2, storage: s2 } = make()
    f2.failNext('ListObjectsV2Command', f2.awsError('AccessDenied', 403))
    const bad = await s2.probe('account1')
    assert.equal(bad.ok, false)
    assert.equal(bad.checks.listBucket.ok, false)
  })

  it('uses separate clients (and credentials) per account', async () => {
    const { fake, storage } = make(ENV_ACCOUNT2)
    await storage.head('account1', { key: 'a' })
    await storage.head('account2', { key: 'a' })
    assert.deepEqual(fake.callsTo('HeadObjectCommand').map((c) => [c.account, c.input.Bucket]), [['account1', 'cineverse-videos-one'], ['account2', 'cineverse-videos-two']])
  })
})

describe('Google Drive storage account', () => {
  const ENV_DRIVE = {
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'bot@cinevo-x.iam.gserviceaccount.com',
    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----\n',
    GOOGLE_DRIVE_FOLDER_ID: 'FOLDER123',
  }

  // In-memory stand-in for the Drive client, plugged in via driveClientFactory exactly like fakeS3's
  // clientFactory - no network, no real google-auth-library JWT signing.
  function fakeDrive(files = new Map()) {
    return () => ({
      async head(fileId) {
        const f = files.get(fileId)
        return f ? { size: f.size, contentType: f.contentType } : null
      },
      async getObject(fileId, range) {
        const f = files.get(fileId)
        if (!f) throw new HttpError(400, 'No file exists at that Google Drive link/ID.')
        return { body: f.body, contentLength: f.size, contentRange: range ? `bytes 0-${f.size - 1}/${f.size}` : undefined, contentType: f.contentType }
      },
    })
  }

  it('extracts a file id from every common link shape, and passes a bare id through', () => {
    assert.equal(extractDriveFileId('https://drive.google.com/file/d/1R9D0LmQh_IpaJoFXWbvgYAmJrBM3kcEJ/view?usp=drive_link'), '1R9D0LmQh_IpaJoFXWbvgYAmJrBM3kcEJ')
    assert.equal(extractDriveFileId('https://drive.google.com/open?id=1R9D0LmQh_IpaJoFXWbvgYAmJrBM3kcEJ'), '1R9D0LmQh_IpaJoFXWbvgYAmJrBM3kcEJ')
    assert.equal(extractDriveFileId('1R9D0LmQh_IpaJoFXWbvgYAmJrBM3kcEJ'), '1R9D0LmQh_IpaJoFXWbvgYAmJrBM3kcEJ')
  })

  it('is appended as a third account, separate from the S3 upload slots', () => {
    const c = loadStorageConfig({ ...ENV_ACCOUNT1, ...ENV_DRIVE })
    const d = c.accounts.find((a) => a.id === 'drive')
    assert.equal(d.status, 'ready')
    assert.equal(d.bucket, 'drive')
    assert.equal(d.type, 'drive')
  })

  it('reports each missing setting instead of crashing', () => {
    const c = loadStorageConfig({ GOOGLE_SERVICE_ACCOUNT_EMAIL: 'bot@cinevo-x.iam.gserviceaccount.com' })
    const d = c.accounts.find((a) => a.id === 'drive')
    assert.equal(d.status, 'misconfigured')
    assert.ok(d.problems.some((p) => p.includes('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY')))
    assert.ok(d.problems.some((p) => p.includes('GOOGLE_DRIVE_FOLDER_ID')))
  })

  it('serves head() and getObject() through the fake Drive client, range included', async () => {
    const files = new Map([['FILE1', { size: 1000, contentType: 'video/mp4', body: 'fake-stream' }]])
    const storage = createStorage(loadStorageConfig(ENV_DRIVE), { driveClientFactory: fakeDrive(files) })
    assert.deepEqual(await storage.head('drive', { key: 'FILE1' }), { size: 1000, contentType: 'video/mp4' })
    assert.equal(await storage.head('drive', { key: 'MISSING' }), null)
    const read = await storage.getObject('drive', { key: 'FILE1', range: 'bytes=0-99' })
    assert.equal(read.contentRange, 'bytes 0-999/1000')
  })

  it('is never auto-picked for a new upload (choose() skips it even though Drive itself is "ready")', () => {
    const storage = createStorage(loadStorageConfig(ENV_DRIVE), { driveClientFactory: fakeDrive() })
    // No S3 account is configured, so there is nowhere for choose() to put a new upload - Drive does not
    // count as a candidate even though its own status is "ready" (it just isn't ready for uploads).
    assert.throws(() => storage.choose({ fileSize: 10 }), /room left|not configured/)
  })

  it('gives verification an authorised read source for Drive, and a signed URL for S3', async () => {
    const source = { url: 'https://example.test/file', headers: { Authorization: 'Bearer t' } }
    const storage = createStorage(loadStorageConfig({ ...ENV_ACCOUNT1, ...ENV_DRIVE }), { driveClientFactory: () => ({ readSource: async () => source }) })
    assert.deepEqual(await storage.readSource('drive', { key: 'FILE1' }), source)
    const s3 = await storage.readSource('account1', { key: 'a', contentType: 'video/mp4', ttlSeconds: 60 })
    assert.match(s3.url, /^https:/)
    assert.equal(s3.headers, undefined)
  })

  it('rejects S3-only operations (no bucket or credentials exist for Drive)', () => {
    const storage = createStorage(loadStorageConfig(ENV_DRIVE), { driveClientFactory: fakeDrive() })
    // presignPut reads the bucket name synchronously before signing, so this throws immediately rather
    // than returning a rejected promise.
    assert.throws(() => storage.presignPut('drive', { key: 'x', contentType: 'video/mp4' }), /not supported for a Google Drive/)
  })

  it('deleting a Drive-backed object is a no-op (Viewer-only access): removes nothing, throws nothing', async () => {
    const storage = createStorage(loadStorageConfig(ENV_DRIVE), { driveClientFactory: fakeDrive() })
    await storage.deleteObject('drive', { key: 'FILE1' })
  })
})
