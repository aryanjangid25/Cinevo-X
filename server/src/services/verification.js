import { Movie } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { resolveFfprobePath, runFfprobe, maskUrls, ProbeError } from '../media/ffprobe.js'
import { inspectMp4Layout } from '../media/mp4Layout.js'
import { startRelay } from '../media/relay.js'
import { evaluateMedia } from '../media/evaluate.js'
import { syncMovieAvailability } from './availability.js'
import { logFields, logUpload, storedInConfiguredBucket } from './videoStorage.js'

// At most this many videos are analysed at once (ffprobe is CPU and network heavy; Render's small instances are weak).
const MAX_CONCURRENT = 2
const inFlight = new Set()
let running = 0

const PROBE_URL_TTL_SECONDS = 600

// Reads a byte range through a (signed) URL. Returns { status, buffer, total } so callers can check range support.
async function fetchRange(url, start, end, { fetchImpl, headers, timeoutMs = 20_000 }) {
  const res = await fetchImpl(url, { headers: { ...headers, Range: `bytes=${start}-${end}` }, signal: AbortSignal.timeout(timeoutMs), redirect: headers ? 'follow' : 'error' })
  const total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]) || null
  const buffer = res.ok ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0)
  return { status: res.status, buffer, total }
}

// Runs every verification check for one stored video and saves the verdict on its record.
//
// Nothing here trusts the browser or the admin: the facts come from ffprobe reading the real object in S3
// through a temporary signed link. `deps` exists so tests can replace the network pieces.
export async function verifyVideoAsset({ storage, asset, userId, allowNoAudio = false, deps = {} }) {
  const fetchImpl = deps.fetch ?? fetch
  const probe = deps.probe ?? (async (url, opts) => {
    const relay = await startRelay(url, { headers: opts.headers })
    try {
      return await runFfprobe(relay.url, { ffprobePath: await resolveFfprobePath(), protocols: 'http,tcp', ...opts })
    } finally {
      await relay.close()
    }
  })

  if (asset.upload?.status === 'uploading') throw new HttpError(409, 'This video is still uploading.')
  if (!storedInConfiguredBucket(storage, asset)) throw new HttpError(409, 'This video is stored in a bucket that is not configured on this server, so it cannot be checked.')
  const key = String(asset._id)
  if (inFlight.has(key)) throw new HttpError(409, 'This video is already being verified.')
  if (running >= MAX_CONCURRENT) throw new HttpError(503, 'The server is busy verifying other videos. Try again in a minute.', { retryAfter: 30 })

  inFlight.add(key)
  running += 1
  try {
    const account = asset.storage.accountId
    const movie = await Movie.findById(asset.movie).select('runtime')
    const { url, headers } = await storage.readSource(account, { key: asset.storage.objectKey, contentType: asset.contentType, ttlSeconds: PROBE_URL_TTL_SECONDS })

    let report
    try {
      report = await analyse({ url, headers, asset, movie, allowNoAudio, storage, fetchImpl, probe })
    } catch (err) {
      if (err instanceof HttpError) throw err // configuration problems (e.g. ffprobe missing) are not the video's fault
      report = failedReport(err)
    }
    return await saveVerdict({ asset, report, userId })
  } finally {
    inFlight.delete(key)
    running -= 1
  }
}

async function analyse({ url, headers, asset, movie, allowNoAudio, storage, fetchImpl, probe }) {
  // Playback availability: the object must be readable through a temporary link and honour range requests.
  let rangeRequests = false
  try {
    const r = await fetchRange(url, 0, 15, { fetchImpl, headers })
    if (r.status === 404 || r.status === 403) throw new ProbeError('The file could not be read from storage (it may have been removed, or the credentials lack read permission).')
    rangeRequests = r.status === 206 && r.total === asset.fileSize
    if (r.status === 206 && r.total !== asset.fileSize) throw new ProbeError(`The stored file is ${r.total} bytes but ${asset.fileSize} were expected.`)
  } catch (err) {
    if (err instanceof ProbeError) throw err
    throw new ProbeError(err.name === 'TimeoutError' ? 'Storage took too long to respond.' : `Storage could not be reached (${maskUrls(err.message)}).`, { code: 'timeout' })
  }

  const probed = await probe(url, { contentType: asset.contentType, headers })

  let layout = null
  if (['video/mp4', 'video/quicktime'].includes(asset.contentType)) {
    try { layout = await inspectMp4Layout(async (a, b) => (await fetchRange(url, a, b, { fetchImpl, headers })).buffer, asset.fileSize) } catch { layout = null } // a hint only
  }

  // If viewers are served through CloudFront, prove that path works too: otherwise "verified" would not mean "playable".
  let delivery = null
  if (storage.config.playbackDelivery === 'auto' && storage.hasCloudFront(asset.storage.accountId)) {
    try {
      const cf = storage.signCloudFront(asset.storage.accountId, { key: asset.storage.objectKey, ttlSeconds: PROBE_URL_TTL_SECONDS })
      const r = await fetchRange(cf.url, 0, 15, { fetchImpl })
      delivery = r.status === 206
        ? { ok: true, message: 'CloudFront delivers this file.' }
        : { ok: false, message: `CloudFront could not deliver this file (HTTP ${r.status}). Check the distribution, its origin access and the key group.` }
    } catch (err) {
      delivery = { ok: false, message: `CloudFront could not be reached (${maskUrls(err.message)}).` }
    }
  }

  return evaluateMedia({ probe: probed, contentType: asset.contentType, movieRuntimeMinutes: movie?.runtime, allowNoAudio, rangeRequests, layout, delivery })
}

const failedReport = (err) => ({
  passed: false,
  failures: [maskUrls(err.message || 'The file could not be analysed.')],
  warnings: [],
  checks: { playback: { ok: false } },
  quality: null, resolution: null, durationSeconds: null, hasAudio: undefined, media: {},
})

async function saveVerdict({ asset, report, userId }) {
  const now = new Date()
  asset.verification.checks = report.checks
  asset.verification.warnings = report.warnings.length ? report.warnings : undefined
  asset.verification.checkedAt = now

  if (report.passed) {
    asset.quality = report.quality
    asset.durationSeconds = report.durationSeconds
    asset.resolution = report.resolution
    asset.hasAudio = report.hasAudio
    asset.media = report.media
    asset.verification.status = 'verified'
    asset.verification.verifiedAt = now
    asset.verification.verifiedBy = userId
    asset.verification.notes = undefined
  } else {
    // A failed check never leaves stale quality labels or an active switch behind.
    asset.quality = 'unknown'
    asset.durationSeconds = undefined
    asset.resolution = undefined
    asset.hasAudio = report.hasAudio
    asset.media = report.media
    asset.verification.status = 'failed'
    asset.verification.verifiedAt = undefined
    asset.verification.verifiedBy = undefined
    asset.verification.notes = report.failures.join(' ').slice(0, 500)
    asset.isActive = false
  }
  await asset.save()
  await syncMovieAvailability(asset.movie)
  await logUpload({
    ...logFields(asset), user: userId, action: 'verify', status: report.passed ? 'success' : 'failed',
    message: (report.passed ? `Verified: ${report.quality}, ${Math.round(report.durationSeconds / 60)} min.` : `Verification failed: ${report.failures[0]}`).slice(0, 500),
  })
  return { asset, report: { passed: report.passed, failures: report.failures, warnings: report.warnings, checks: report.checks } }
}
