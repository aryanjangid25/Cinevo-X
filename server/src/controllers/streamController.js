import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Movie, User, VideoAsset } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { PLAYABLE_ASSET } from '../services/availability.js'
import { AVAILABLE_MOVIE, parseRange, verifyStreamToken } from '../services/playback.js'
import { storedInConfiguredBucket } from '../services/videoStorage.js'

const deny = (status, message) => new HttpError(status, message)

// GET/HEAD /api/stream/:id?token=...   (only used when PLAYBACK_DELIVERY=proxy)
// Streams the video from storage with full HTTP Range support, so browsers can seek without downloading the file.
// Authorised by a short-lived token issued by GET /api/playback/:id (not by cookies), and re-checked on EVERY
// request: deactivating a video or suspending the viewer stops playback at the next range request.
export const streamVideo = (storage, config) => async (req, res) => {
  let payload
  try { payload = verifyStreamToken(String(req.query.token ?? ''), config) } catch (err) {
    throw deny(403, err.name === 'TokenExpiredError' ? 'This playback link has expired.' : 'Invalid playback link.')
  }
  const { id } = req.params
  if (payload.aid !== id) throw deny(403, 'Invalid playback link.')

  const [asset, viewer] = await Promise.all([
    VideoAsset.findOne({ _id: id, ...PLAYABLE_ASSET }),
    User.exists({ _id: payload.sub, status: 'active' }),
  ])
  if (!viewer) throw deny(403, 'Invalid playback link.')
  if (!asset || !(await Movie.exists({ _id: asset.movie, ...AVAILABLE_MOVIE }))) throw deny(404, 'This video is not available.')
  if (!storedInConfiguredBucket(storage, asset)) throw deny(503, 'Video storage is not configured.')

  const size = asset.fileSize
  const range = parseRange(req.get('range'), size)
  if (range === 'unsatisfiable') {
    res.set('Content-Range', `bytes */${size}`)
    throw deny(416, 'Requested range not satisfiable.')
  }

  const start = range?.start ?? 0
  const end = range?.end ?? size - 1
  const headers = {
    'Content-Type': asset.contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline',
    // Helmet's default (same-origin) would stop a site on another domain (Vercel) from embedding this video.
    'Cross-Origin-Resource-Policy': 'cross-origin',
    ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
  }
  if (req.method === 'HEAD') return res.status(range ? 206 : 200).set(headers).end()

  // Open the object BEFORE answering, so a storage failure becomes a clean error response instead of a broken video.
  const object = await storage.getObject(asset.storage.accountId, { key: asset.storage.objectKey, range: range ? `bytes=${start}-${end}` : undefined })
  res.status(range ? 206 : 200).set(headers)
  // If the viewer closes the tab or seeks away, stop reading from S3 right away.
  try {
    await pipeline(object.body instanceof Readable ? object.body : Readable.fromWeb(object.body), res)
  } catch (err) {
    if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE' && !res.destroyed) console.error('Stream interrupted:', err.message)
  }
}
