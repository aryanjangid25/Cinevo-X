import { Movie, Subtitle } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { findAvailableMovie, issuePlayback } from '../services/playback.js'
import { paramsOf } from '../validators/common.js'

const notAvailable = () => new HttpError(404, 'This movie is not available to watch right now.')

// Signed-in viewers only. Returns a temporary link to the video plus what the player needs; the permanent
// storage location (bucket, key) is never part of the response. The player calls this again when the link expires.
export const getPlayback = (storage, config) => async (req, res) => {
  const found = await findAvailableMovie(paramsOf(req).tmdbId)
  if (!found) throw notAvailable()
  const { movie, asset } = found
  const [playback, subtitles] = await Promise.all([
    issuePlayback({ storage, config, asset, userId: req.user._id }),
    Subtitle.find({ videoAsset: asset._id }).sort({ language: 1, label: 1 }),
  ])
  res.set('Cache-Control', 'private, no-store')
  res.json({
    movieId: movie.tmdbId,
    title: movie.title,
    quality: asset.quality,
    durationSeconds: asset.durationSeconds,
    mimeType: asset.contentType,
    ...playback, // { delivery, url, expiresAt }
    issuedAt: new Date().toISOString(), // lets the player measure the link's lifetime without trusting its own clock
    subtitles: subtitles.map((s) => ({ id: s.id, language: s.language, label: s.label })),
  })
}

// Called once when a viewer actually presses play (not when a link is issued or renewed).
export async function recordPlay(req, res) {
  const found = await findAvailableMovie(paramsOf(req).tmdbId)
  if (!found) throw notAvailable()
  await Movie.updateOne({ _id: found.movie._id }, { $inc: { playCount: 1 } })
  res.status(204).end()
}

export async function getSubtitle(req, res) {
  const { tmdbId, subId } = paramsOf(req)
  const found = await findAvailableMovie(tmdbId)
  if (!found) throw notAvailable()
  const sub = await Subtitle.findOne({ _id: subId, videoAsset: found.asset._id }).select('+content')
  if (!sub) throw new HttpError(404, 'Subtitle not found.')
  res.set({ 'Content-Type': 'text/vtt; charset=utf-8', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' })
  res.send(sub.content)
}
