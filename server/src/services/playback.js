import jwt from 'jsonwebtoken'
import { Movie, VideoAsset } from '../models/index.js'
import { qualityRank } from '../media/evaluate.js'
import { PLAYABLE_ASSET } from './availability.js'
import { storedInConfiguredBucket } from './videoStorage.js'
import { HttpError } from '../utils/httpError.js'

const STREAM_AUDIENCE = 'cineverse-stream'

// A movie is "currently available" only when ALL of these hold; each is checked here, not assumed from one flag:
//   - the movie record says available (and records which admin approved it)
//   - a video exists that finished uploading
//   - that video passed verification
//   - an admin switched it on
export const AVAILABLE_MOVIE = { 'availability.status': 'available', 'availability.approvedBy': { $exists: true } }

// The best playable video of a movie: highest verified quality, newest first.
export async function pickPlayableAsset(movieId) {
  const assets = await VideoAsset.find({ movie: movieId, ...PLAYABLE_ASSET })
  return assets.sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality) || (b.verification.verifiedAt ?? 0) - (a.verification.verifiedAt ?? 0))[0] ?? null
}

export async function findAvailableMovie(tmdbId) {
  const movie = await Movie.findOne({ tmdbId, ...AVAILABLE_MOVIE })
  if (!movie) return null
  const asset = await pickPlayableAsset(movie._id)
  return asset ? { movie, asset } : null
}

// --- Streaming tokens (proxy delivery) ---------------------------------------------------------------------------
// A short-lived capability for ONE video and ONE person. It is signed with the server secret but is NOT a session
// token (different audience), so it cannot be used to call the API, and a session cookie cannot be used to stream.
export const signStreamToken = ({ assetId, userId }, config, ttlSeconds) =>
  jwt.sign({ aid: String(assetId) }, config.auth.jwtSecret, { algorithm: 'HS256', audience: STREAM_AUDIENCE, subject: String(userId), expiresIn: ttlSeconds })

export const verifyStreamToken = (token, config) =>
  jwt.verify(token, config.auth.jwtSecret, { algorithms: ['HS256'], audience: STREAM_AUDIENCE })

// Where this viewer should fetch the video from, and until when. Never the permanent object URL.
//   cloudfront: signed CloudFront URL    signed: signed S3 URL    proxy: this API streams it (needs the token)
export async function issuePlayback({ storage, config, asset, userId }) {
  if (!storedInConfiguredBucket(storage, asset)) throw new HttpError(503, 'This video is stored in a bucket that is not configured on the server.')
  const account = asset.storage.accountId
  const ttl = storage.config.playbackTtlSeconds
  // A Drive-backed video has no bucket to presign a URL against and no CloudFront distribution, so it is
  // always served through our own proxy, regardless of the server-wide PLAYBACK_DELIVERY setting.
  const mode = account === 'drive' ? 'proxy' : storage.config.playbackDelivery

  if (mode === 'proxy') {
    const token = signStreamToken({ assetId: asset._id, userId }, config, ttl)
    return { delivery: 'proxy', url: `/api/stream/${asset.id}?token=${token}`, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() }
  }
  if (mode === 'auto' && storage.hasCloudFront(account)) {
    return { delivery: 'cloudfront', ...storage.signCloudFront(account, { key: asset.storage.objectKey, ttlSeconds: ttl }) }
  }
  return { delivery: 'signed', ...(await storage.presignGet(account, { key: asset.storage.objectKey, contentType: asset.contentType, ttlSeconds: ttl })) }
}

// RFC 9110 range header for a body of `size` bytes. Only a single range is supported (all browsers send one).
// Returns { start, end } (inclusive), null for "no/ignorable header, send everything", or 'unsatisfiable'.
export function parseRange(header, size) {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(header).trim())
  if (!m || (m[1] === '' && m[2] === '')) return null // malformed or multi-range: RFC 9110 lets the server ignore it
  let start
  let end
  if (m[1] === '') { // suffix: the last N bytes
    const n = Number(m[2])
    if (n === 0) return 'unsatisfiable'
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return 'unsatisfiable'
  return { start, end }
}
