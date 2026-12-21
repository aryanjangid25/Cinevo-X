import { Review } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { resolveMovieSnapshot } from '../services/movieSnapshot.js'
import { bodyOf, pageOf, paginationOf, paramsOf } from '../validators/common.js'

const author = { path: 'user', select: 'name avatar' }

export async function listMovieReviews(req, res) {
  const { tmdbId } = paramsOf(req)
  const paging = paginationOf(req)
  const [results, total, [summary], mine] = await Promise.all([
    Review.find({ tmdbId }).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit).populate(author),
    Review.countDocuments({ tmdbId }),
    Review.aggregate([{ $match: { tmdbId } }, { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } }]),
    // The public list is readable by anyone; a signed-in caller additionally gets their own review (if any),
    // so the page can offer "edit" instead of "write" without scanning pages.
    req.user ? Review.findOne({ tmdbId, user: req.user._id }).populate(author) : null,
  ])
  res.set('Cache-Control', 'private, no-store')
  res.json({
    ...pageOf(results, total, paging),
    summary: { average: summary ? Math.round(summary.average * 10) / 10 : null, count: summary?.count ?? 0 },
    mine,
  })
}

export async function listMyReviews(req, res) {
  const paging = paginationOf(req)
  const filter = { user: req.user._id }
  const [results, total] = await Promise.all([
    Review.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit),
    Review.countDocuments(filter),
  ])
  res.json(pageOf(results, total, paging))
}

export const createReview = (tmdb) => async (req, res) => {
  const { tmdbId, rating, body } = bodyOf(req)
  if (await Review.exists({ user: req.user._id, tmdbId })) {
    throw new HttpError(409, 'You have already reviewed this movie. Edit your review instead.')
  }
  const { title } = await resolveMovieSnapshot(tmdb, tmdbId)
  const review = await Review.create({ user: req.user._id, tmdbId, movieTitle: title, rating, body })
  res.status(201).json(await review.populate(author))
}

// Only the author may edit. (Admins can delete for moderation, but not rewrite someone's words.)
async function ownReview(req) {
  const review = await Review.findById(paramsOf(req).id)
  if (!review) throw new HttpError(404, 'Review not found.')
  if (!review.user.equals(req.user._id)) throw new HttpError(403, 'You can only change your own reviews.')
  return review
}

export async function updateReview(req, res) {
  const review = await ownReview(req)
  review.set(bodyOf(req))
  await review.save()
  res.json(await review.populate(author))
}

export async function deleteReview(req, res) {
  const review = await Review.findById(paramsOf(req).id)
  if (!review) throw new HttpError(404, 'Review not found.')
  if (!review.user.equals(req.user._id) && req.user.role !== 'admin') {
    throw new HttpError(403, 'You can only delete your own reviews.')
  }
  await review.deleteOne()
  res.status(204).end()
}
