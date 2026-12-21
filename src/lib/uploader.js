// Browser-side engine for large video uploads. The file goes straight to S3 using short-lived signed URLs
// from our API (video bytes never pass through our server). Big files are cut into parts that upload in
// parallel; each part is retried on its own and an interrupted upload can be resumed, because S3 remembers
// which parts it already has.
//
// Everything that touches the network is injected (`api`, `putPart`), so the logic is unit tested in Node.

export class UploadError extends Error {
  // `assetId` lets the caller resume or discard the half-finished upload.
  constructor(message, { assetId, status = 0, retryable = true } = {}) {
    super(message)
    this.name = 'UploadError'
    this.assetId = assetId
    this.status = status
    this.retryable = retryable
  }
}

const abortError = () => Object.assign(new Error('Upload cancelled'), { name: 'AbortError' })
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(abortError())
  const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
  const onAbort = () => { clearTimeout(timer); reject(abortError()) }
  signal?.addEventListener('abort', onAbort, { once: true })
})

export const expectedPartSize = (n, { partSize, partCount }, fileSize) =>
  n < partCount ? partSize : fileSize - partSize * (partCount - 1)

/**
 * @param {object} o
 * @param {File} o.file
 * @param {(path: string, init?: object) => Promise<any>} o.api  our API client (lib/api.js)
 * @param {(url: string, blob: Blob, opts: {headers: object, signal: AbortSignal, onProgress: (loaded: number) => void}) => Promise<void>} o.putPart
 * @param {string} [o.movieId] / [o.accountId]  to start a new upload
 * @param {string} [o.assetId]  to resume an existing one (the same file must be chosen again)
 */
export async function runUpload({
  file, api, putPart, movieId, accountId, assetId, signal,
  onStart = () => {}, onProgress = () => {},
  concurrency = 3, maxAttempts = 4, retryDelayMs = 1000, urlBatchSize = 12, now = Date.now,
}) {
  // --- 1. start a new upload, or pick up an existing one ---
  let asset
  let plan
  let done = new Set()
  if (assetId) {
    const status = await api(`/uploads/${assetId}`, { signal })
    if (!status.upload) throw new UploadError('This upload has already finished or was cancelled.', { assetId, retryable: false })
    asset = status.asset
    plan = status.upload
    if (asset.fileName !== file.name || asset.fileSize !== file.size) {
      throw new UploadError(`Choose the same file to resume (${asset.fileName}).`, { assetId, retryable: false })
    }
    done = new Set(status.upload.parts.filter((p) => p.size === expectedPartSize(p.partNumber, plan, file.size)).map((p) => p.partNumber))
  } else {
    const started = await api('/uploads', { method: 'POST', body: { movie: movieId, fileName: file.name, fileSize: file.size, ...(accountId ? { accountId } : {}) }, signal })
    asset = started.asset
    plan = started.upload
  }
  assetId = asset.id
  onStart({ asset, plan })

  const { partCount, partSize } = plan
  const total = file.size
  const loadedByPart = new Map() // bytes of each part sent so far (including in-flight)
  for (const n of done) loadedByPart.set(n, expectedPartSize(n, plan, total))

  // --- progress (bytes, speed over the last few seconds, time left) ---
  const startedAt = now()
  const baseline = [...loadedByPart.values()].reduce((a, b) => a + b, 0)
  const samples = [{ t: startedAt, bytes: baseline }]
  const report = () => {
    const loaded = Math.min(total, [...loadedByPart.values()].reduce((a, b) => a + b, 0))
    const t = now()
    samples.push({ t, bytes: loaded })
    while (samples.length > 2 && t - samples[0].t > 8000) samples.shift()
    const first = samples[0]
    const elapsed = (t - first.t) / 1000
    const bytesPerSecond = elapsed > 0.5 ? (loaded - first.bytes) / elapsed : 0
    onProgress({
      loaded, total, fraction: total ? loaded / total : 1, bytesPerSecond,
      secondsLeft: bytesPerSecond > 0 ? (total - loaded) / bytesPerSecond : null,
      partsDone: [...loadedByPart].filter(([n, b]) => b === expectedPartSize(n, plan, total)).length, partCount,
    })
  }
  report()

  // --- 2. signed URLs, requested in small batches (keeps API calls few and URLs fresh) ---
  const pending = Array.from({ length: partCount }, (_, i) => i + 1).filter((n) => !done.has(n))
  const urls = new Map()
  let headers = {}
  let signing = Promise.resolve()
  const fresh = (n) => { const u = urls.get(n); return u && Date.parse(u.expiresAt) - now() > 60_000 }
  const ensureUrl = (n, { force = false } = {}) => {
    signing = signing.then(async () => {
      if (!force && fresh(n)) return
      const batch = [n, ...pending.filter((p) => p !== n && !fresh(p))].slice(0, urlBatchSize)
      const res = await api(`/uploads/${assetId}/parts`, { method: 'POST', body: { partNumbers: batch }, signal })
      headers = res.headers ?? {}
      for (const u of res.urls) urls.set(u.partNumber, u)
    })
    return signing.then(() => urls.get(n))
  }

  // --- 3. upload one part with retries ---
  const sendPart = async (n) => {
    const start = (n - 1) * partSize
    const blob = file.slice(start, start + expectedPartSize(n, plan, total))
    let lastError
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (signal?.aborted) throw abortError()
      try {
        const target = await ensureUrl(n, { force: attempt > 1 && lastError?.status === 403 })
        loadedByPart.set(n, 0)
        await putPart(target.url, blob, {
          headers, signal,
          onProgress: (loaded) => { loadedByPart.set(n, Math.min(loaded, blob.size)); report() },
        })
        loadedByPart.set(n, blob.size)
        report()
        return
      } catch (err) {
        if (err.name === 'AbortError' || signal?.aborted) throw abortError()
        lastError = err
        loadedByPart.set(n, 0)
        report()
        if (attempt < maxAttempts) await sleep(retryDelayMs * 2 ** (attempt - 1), signal)
      }
    }
    throw new UploadError(`Part ${n} of ${partCount} failed after ${maxAttempts} attempts${lastError?.message ? `: ${lastError.message}` : ''}`, { assetId, status: lastError?.status })
  }

  // --- 4. run the parts through a small worker pool ---
  const queue = [...pending]
  let failure = null
  const worker = async () => {
    while (queue.length && !failure) {
      const n = queue.shift()
      try { await sendPart(n) } catch (err) { failure ??= err }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
  if (failure) {
    if (failure.name === 'AbortError') throw failure
    throw failure instanceof UploadError ? failure : new UploadError(failure.message, { assetId })
  }

  // --- 5. ask the server to stitch the parts together and verify the size ---
  const finished = await api(`/uploads/${assetId}/complete`, { method: 'POST', body: {}, signal })
  onProgress({ loaded: total, total, fraction: 1, bytesPerSecond: 0, secondsLeft: 0, partsDone: partCount, partCount })
  return finished.asset
}

// Real network transfer used in the browser. XMLHttpRequest is used (not fetch) because it reports upload progress.
export function xhrPutPart(url, blob, { headers = {}, signal, onProgress }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    const xhr = new XMLHttpRequest()
    const onAbort = () => xhr.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    const finish = (fn, value) => { signal?.removeEventListener('abort', onAbort); fn(value) }
    xhr.open('PUT', url)
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded) }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
      ? finish(resolve)
      : finish(reject, Object.assign(new Error(`Storage answered ${xhr.status}`), { status: xhr.status })))
    xhr.onerror = () => finish(reject, Object.assign(new Error('Network error while uploading (check the bucket CORS settings if this keeps happening)'), { status: 0 }))
    xhr.ontimeout = () => finish(reject, new Error('The upload timed out'))
    xhr.onabort = () => finish(reject, abortError())
    xhr.send(blob)
  })
}
