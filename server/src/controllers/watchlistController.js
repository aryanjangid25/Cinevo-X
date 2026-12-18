import { Watchlist } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { resolveMovieSnapshot } from '../services/movieSnapshot.js'
import { bodyOf, pageOf, paginationOf, paramsOf } from '../validators/common.js'

export async function listWatchlist(req, res) {
  const paging = paginationOf(req)
  const filter = { user: req.user._id }
  const [results, total] = await Promise.all([
    Watchlist.find(filter).sort({ addedAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit),
    Watchlist.countDocuments(filter),
  ])
  res.json(pageOf(results, total, paging))
}

// Just the ids: lets every movie card show a correct "in my list" state with one request.
export async function listWatchlistIds(req, res) {
  const items = await Watchlist.find({ user: req.user._id }).select('tmdbId').limit(5000)
  res.json({ tmdbIds: items.map((i) => i.tmdbId) })
}

// Adding is idempotent: saving the same movie twice keeps one entry (200 instead of 201).
export const addToWatchlist = (tmdb) => async (req, res) => {
  const { tmdbId } = bodyOf(req)
  const existing = await Watchlist.findOne({ user: req.user._id, tmdbId })
  if (existing) return res.json(existing)

  const snapshot = await resolveMovieSnapshot(tmdb, tmdbId)
  try {
    res.status(201).json(await Watchlist.create({ ...snapshot, user: req.user._id }))
  } catch (err) {
    if (err.code !== 11000) throw err // lost a race with a parallel request: fine
    res.json(await Watchlist.findOne({ user: req.user._id, tmdbId }))
  }
}

export async function removeFromWatchlist(req, res) {
  const { deletedCount } = await Watchlist.deleteOne({ user: req.user._id, tmdbId: paramsOf(req).tmdbId })
  if (!deletedCount) throw new HttpError(404, 'That movie is not in your list.')
  res.status(204).end()
}
