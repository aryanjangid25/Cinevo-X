import { Movie, VideoAsset } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { syncMovieAvailability } from '../services/availability.js'
import { logUpload } from '../services/uploadLog.js'
import { bodyOf, pageOf, paginationOf, paramsOf, queryOf } from '../validators/common.js'

const logFields = (asset) => ({
  movie: asset.movie,
  videoAsset: asset._id,
  fileName: asset.fileName,
  fileSize: asset.fileSize,
  storageAccountId: asset.storage.accountId,
  bucket: asset.storage.bucket,
  objectKey: asset.storage.objectKey,
})

export async function listVideoAssets(req, res) {
  const { movie, status, accountId } = queryOf(req)
  const filter = {}
  if (movie) filter.movie = movie
  if (status) filter['verification.status'] = status
  if (accountId) filter['storage.accountId'] = accountId
  const paging = paginationOf(req)
  const [results, total] = await Promise.all([
    VideoAsset.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit),
    VideoAsset.countDocuments(filter),
  ])
  res.json(pageOf(results, total, paging))
}

export async function getVideoAsset(req, res) {
  const asset = await VideoAsset.findById(paramsOf(req).id)
  if (!asset) throw new HttpError(404, 'Video not found.')
  res.json(asset)
}

// Registers metadata for a file that already lives in S3. (Phase 6 calls the same path
// after an upload completes.) New videos always start unverified and inactive.
export async function createVideoAsset(req, res) {
  const { movie: movieId, storage, ...rest } = bodyOf(req)
  const movie = await Movie.findById(movieId)
  if (!movie) throw new HttpError(404, 'Movie not found.')

  const asset = await VideoAsset.create({ ...rest, storage, movie: movieId, uploadedBy: req.user._id })
  await Movie.updateOne({ _id: movieId }, { $addToSet: { videoAssets: asset._id } })
  await logUpload({ ...logFields(asset), user: req.user._id, action: 'register', status: 'success', message: 'Video metadata registered.' })
  res.status(201).json(asset)
}

export async function updateVideoAsset(req, res) {
  const asset = await VideoAsset.findById(paramsOf(req).id)
  if (!asset) throw new HttpError(404, 'Video not found.')

  const { verificationStatus, verificationNotes, resolution, ...rest } = bodyOf(req)
  asset.set(rest)
  if (resolution) asset.resolution = resolution
  if (verificationNotes !== undefined) asset.verification.notes = verificationNotes
  if (verificationStatus) {
    asset.verification.status = verificationStatus
    asset.verification.verifiedAt = verificationStatus === 'verified' ? new Date() : undefined
    asset.verification.verifiedBy = verificationStatus === 'verified' ? req.user._id : undefined
    // A video that is no longer verified can no longer be playable.
    if (verificationStatus !== 'verified') asset.isActive = false
  }
  await asset.save()
  await syncMovieAvailability(asset.movie)
  await logUpload({
    ...logFields(asset),
    user: req.user._id,
    action: verificationStatus ? 'verify' : 'update',
    status: 'success',
    message: verificationStatus ? `Verification set to ${verificationStatus}.` : 'Video metadata updated.',
  })
  res.json(asset)
}

// Removes the metadata record. Deleting the S3 object itself is wired in during Phase 6.
export async function deleteVideoAsset(req, res) {
  const asset = await VideoAsset.findById(paramsOf(req).id)
  if (!asset) throw new HttpError(404, 'Video not found.')
  await asset.deleteOne()
  await Movie.updateOne({ _id: asset.movie }, { $pull: { videoAssets: asset._id } })
  await syncMovieAvailability(asset.movie)
  await logUpload({ ...logFields(asset), user: req.user._id, action: 'delete', status: 'success', message: 'Video metadata deleted.' })
  res.status(204).end()
}
