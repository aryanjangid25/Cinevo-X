import { WatchHistory } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { resolveMovieSnapshot } from '../services/movieSnapshot.js'
import { bodyOf, pageOf, paginationOf, paramsOf, queryOf } from '../validators/common.js'

const COMPLETED_AT = 0.95 // treat 95% watched as finished

export async function listHistory(req, res) {
  const { inProgress } = queryOf(req)
  const filter = { user: req.user._id }
  // "Continue Watching": started but not finished.
  if (inProgress) Object.assign(filter, { completed: false, positionSeconds: { $gt: 0 } })
  const paging = paginationOf(req)
  const [results, total] = await Promise.all([
    WatchHistory.find(filter).sort({ lastWatchedAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit),
    WatchHistory.countDocuments(filter),
  ])
  res.json(pageOf(results, total, paging))
}

export async function getProgress(req, res) {
  const entry = await WatchHistory.findOne({ user: req.user._id, tmdbId: paramsOf(req).tmdbId })
  if (!entry) throw new HttpError(404, 'No watch history for that movie.')
  res.json(entry)
}

// Called repeatedly by the player. The common case (entry exists) is a single update;
// TMDB is only consulted the first time a movie is watched.
export const saveProgress = (tmdb) => async (req, res) => {
  const { tmdbId } = paramsOf(req)
  const { positionSeconds, durationSeconds } = bodyOf(req)
  const update = {
    positionSeconds,
    durationSeconds,
    completed: positionSeconds / durationSeconds >= COMPLETED_AT,
    lastWatchedAt: new Date(),
  }
  const where = { user: req.user._id, tmdbId }
  const options = { returnDocument: 'after', runValidators: true }

  let entry = await WatchHistory.findOneAndUpdate(where, { $set: update }, options)
  if (!entry) {
    const snapshot = await resolveMovieSnapshot(tmdb, tmdbId)
    try {
      entry = await WatchHistory.create({ ...snapshot, ...update, user: req.user._id })
    } catch (err) {
      if (err.code !== 11000) throw err
      entry = await WatchHistory.findOneAndUpdate(where, { $set: update }, options)
    }
  }
  res.json(entry)
}

export async function removeHistoryEntry(req, res) {
  const { deletedCount } = await WatchHistory.deleteOne({ user: req.user._id, tmdbId: paramsOf(req).tmdbId })
  if (!deletedCount) throw new HttpError(404, 'No watch history for that movie.')
  res.status(204).end()
}

export async function clearHistory(req, res) {
  await WatchHistory.deleteMany({ user: req.user._id })
  res.status(204).end()
}
