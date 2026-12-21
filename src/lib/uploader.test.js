import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { expectedPartSize, runUpload, UploadError } from './uploader.js'
import { formatBytes, formatEta } from './format.js'

const MB = 1024 ** 2
// A stand-in for File that does not allocate gigabytes: slice() just reports the part's size.
const fileOf = (size, name = 'film.mp4') => ({ name, size, slice: (a, b) => ({ size: Math.min(b, size) - a }) })

// A fake CineVerse API + S3 that records what the uploader does.
function fakeBackend({ partCount, partSize, mode = 'multipart', existing = [], size, urlTtlMs = 900_000 }) {
  const calls = []
  let clock = 0
  const api = async (path, { method = 'GET', body } = {}) => {
    calls.push({ method, path, body })
    if (method === 'POST' && path === '/uploads') return { asset: { id: 'a1', fileName: body.fileName, fileSize: body.fileSize }, upload: { mode, partSize, partCount, contentType: 'video/mp4' } }
    if (method === 'GET' && path === '/uploads/a1') return { asset: { id: 'a1', fileName: 'film.mp4', fileSize: size }, upload: { mode, partSize, partCount, parts: existing } }
    if (path === '/uploads/a1/parts') {
      return { method: 'PUT', headers: mode === 'single' ? { 'Content-Type': 'video/mp4' } : {}, urls: body.partNumbers.map((partNumber) => ({ partNumber, url: `https://s3.test/part/${partNumber}?v=${calls.length}`, expiresAt: new Date(Date.now() + urlTtlMs).toISOString() })) }
    }
    if (path === '/uploads/a1/complete') return { asset: { id: 'a1', upload: { status: 'complete' } } }
    throw new Error(`unexpected ${method} ${path}`)
  }
  return { api, calls, tick: (ms) => { clock += ms }, now: () => clock }
}

describe('runUpload', () => {
  const size = 50 * MB // 5 parts of 10 MB
  const plan = { partCount: 5, partSize: 10 * MB, size }

  it('uploads every part, reports progress up to 100% and completes', async () => {
    const be = fakeBackend(plan)
    const sent = []
    const progress = []
    const asset = await runUpload({
      file: fileOf(size), movieId: 'm1', api: be.api, now: be.now,
      putPart: async (url, blob, { onProgress }) => { onProgress(blob.size / 2); onProgress(blob.size); sent.push(Number(new URL(url).pathname.split('/').pop())) },
      onProgress: (p) => progress.push(p.fraction),
    })
    assert.deepEqual(sent.sort(), [1, 2, 3, 4, 5])
    assert.equal(asset.upload.status, 'complete')
    assert.equal(progress.at(-1), 1)
    assert.deepEqual([...progress], [...progress].sort((a, b) => a - b), 'progress never goes backwards')
    assert.equal(be.calls.at(-1).path, '/uploads/a1/complete')
  })

  it('asks for signed URLs in batches rather than once per part', async () => {
    const be = fakeBackend({ partCount: 40, partSize: 10 * MB, size: 400 * MB })
    await runUpload({ file: fileOf(400 * MB), movieId: 'm1', api: be.api, now: be.now, putPart: async () => {} })
    const signCalls = be.calls.filter((c) => c.path.endsWith('/parts'))
    assert.ok(signCalls.length <= 6, `expected few signing calls, got ${signCalls.length}`)
  })

  it('never has more parts in flight than the concurrency limit', async () => {
    const be = fakeBackend({ partCount: 12, partSize: 10 * MB, size: 120 * MB })
    let inFlight = 0
    let peak = 0
    await runUpload({
      file: fileOf(120 * MB), movieId: 'm1', api: be.api, now: be.now, concurrency: 3,
      putPart: async () => { inFlight += 1; peak = Math.max(peak, inFlight); await new Promise((r) => setTimeout(r, 5)); inFlight -= 1 },
    })
    assert.equal(peak, 3)
  })

  it('retries a flaky part and still completes', async () => {
    const be = fakeBackend(plan)
    let failures = 0
    await runUpload({
      file: fileOf(size), movieId: 'm1', api: be.api, now: be.now, retryDelayMs: 1,
      putPart: async (url) => { if (url.includes('/part/3') && failures < 2) { failures += 1; throw Object.assign(new Error('boom'), { status: 500 }) } },
    })
    assert.equal(failures, 2)
    assert.equal(be.calls.at(-1).path, '/uploads/a1/complete')
  })

  it('gets a fresh URL after the old one was rejected as expired (403)', async () => {
    const be = fakeBackend(plan)
    let first = true
    await runUpload({
      file: fileOf(size), movieId: 'm1', api: be.api, now: be.now, retryDelayMs: 1, concurrency: 1,
      putPart: async (url) => { if (url.includes('/part/1') && first) { first = false; throw Object.assign(new Error('expired'), { status: 403 }) } },
    })
    assert.ok(be.calls.filter((c) => c.path.endsWith('/parts') && c.body.partNumbers[0] === 1).length >= 2)
  })

  it('gives up after the attempts run out, keeps the upload for resuming, and does not complete', async () => {
    const be = fakeBackend(plan)
    await assert.rejects(
      () => runUpload({ file: fileOf(size), movieId: 'm1', api: be.api, now: be.now, retryDelayMs: 1, maxAttempts: 2, putPart: async (url) => { if (url.includes('/part/2')) throw new Error('offline') } }),
      (err) => err instanceof UploadError && err.assetId === 'a1' && /Part 2 of 5/.test(err.message),
    )
    assert.ok(!be.calls.some((c) => c.path.endsWith('/complete')))
    assert.ok(!be.calls.some((c) => c.path.endsWith('/abort')), 'the half-finished upload is kept so it can be resumed')
  })

  it('stops when cancelled: no more parts, no completion', async () => {
    const be = fakeBackend({ partCount: 20, partSize: 10 * MB, size: 200 * MB })
    const controller = new AbortController()
    let sent = 0
    await assert.rejects(
      () => runUpload({
        file: fileOf(200 * MB), movieId: 'm1', api: be.api, now: be.now, signal: controller.signal, concurrency: 2,
        putPart: async () => { sent += 1; if (sent === 3) controller.abort(); await new Promise((r) => setTimeout(r, 2)) },
      }),
      { name: 'AbortError' },
    )
    assert.ok(sent < 20)
    assert.ok(!be.calls.some((c) => c.path.endsWith('/complete')))
  })

  it('resumes: skips parts S3 already has and redoes parts with the wrong size', async () => {
    const be = fakeBackend({ ...plan, existing: [{ partNumber: 1, size: 10 * MB }, { partNumber: 2, size: 10 * MB }, { partNumber: 3, size: 4 * MB }] })
    const sent = []
    await runUpload({ file: fileOf(size), assetId: 'a1', api: be.api, now: be.now, putPart: async (url) => { sent.push(Number(new URL(url).pathname.split('/').pop())) } })
    assert.deepEqual(sent.sort(), [3, 4, 5])
    assert.ok(!be.calls.some((c) => c.method === 'POST' && c.path === '/uploads'), 'does not start a second upload')
  })

  it('refuses to resume with a different file', async () => {
    const be = fakeBackend(plan)
    await assert.rejects(() => runUpload({ file: fileOf(size + 1), assetId: 'a1', api: be.api, putPart: async () => {} }), /same file/)
    await assert.rejects(() => runUpload({ file: fileOf(size, 'other.mp4'), assetId: 'a1', api: be.api, putPart: async () => {} }), /same file/)
  })

  it('sends a single-request upload with its required Content-Type header', async () => {
    const be = fakeBackend({ partCount: 1, partSize: 5 * MB, size: 5 * MB, mode: 'single' })
    let seen
    await runUpload({ file: fileOf(5 * MB), movieId: 'm1', api: be.api, now: be.now, putPart: async (_u, _b, opts) => { seen = opts.headers } })
    assert.deepEqual(seen, { 'Content-Type': 'video/mp4' })
  })

  it('sizes the last part correctly', () => {
    assert.equal(expectedPartSize(5, plan, 45 * MB), 5 * MB)
    assert.equal(expectedPartSize(2, plan, 45 * MB), 10 * MB)
  })
})

describe('byte and time formatting', () => {
  it('formats sizes and durations', () => {
    assert.equal(formatBytes(0), '0 B')
    assert.equal(formatBytes(1536), '1.5 KB')
    assert.equal(formatBytes(5 * 1024 ** 3), '5 GB')
    assert.equal(formatBytes(150 * MB), '150 MB')
    assert.equal(formatEta(45), '45s')
    assert.equal(formatEta(125), '2m 5s')
    assert.equal(formatEta(3700), '1h 1m')
    assert.equal(formatEta(null), null)
  })
})
