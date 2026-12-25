import { Movie, Subtitle, VideoAsset } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { syncMovieAvailability } from '../services/availability.js'
import { toWebVtt } from '../services/subtitles.js'
import { verifyVideoAsset } from '../services/verification.js'
import { VIDEO_CONTENT_TYPES } from '../models/VideoAsset.js'
import { MAX_SUBTITLES_PER_VIDEO } from '../models/Subtitle.js'
import { logUpload } from '../services/uploadLog.js'
import { deleteVideo, logFields, storedInConfiguredBucket } from '../services/videoStorage.js'
import { extractDriveFileId } from '../storage/drive.js'
import { bodyOf, pageOf, paginationOf, paramsOf, queryOf } from '../validators/common.js'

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
  // Additive: the movie's title and publishing state, so an admin list can show them without extra requests.
  const movies = await Movie.find({ _id: { $in: results.map((a) => a.movie) } }).select('tmdbId title availability')
  const byId = new Map(movies.map((m) => [String(m._id), { id: m.id, tmdbId: m.tmdbId, title: m.title, availability: m.availability.status }]))
  res.json(pageOf(results.map((a) => ({ ...a.toJSON(), movieInfo: byId.get(String(a.movie)) ?? null })), total, paging))
}

export async function getVideoAsset(req, res) {
  const asset = await VideoAsset.findById(paramsOf(req).id)
  if (!asset) throw new HttpError(404, 'Video not found.')
  res.json(asset)
}

// Registers metadata for a file that already lives in S3, or (storage.accountId === "drive") a video
// sitting in the configured Google Drive folder - "object key" is then just the Drive file id, and an
// admin may paste the whole share link instead; it is normalised to the id here. New videos always start
// unverified and inactive. When the storage account is configured on this server, the bucket must be the
// configured one and the object must really exist; its real size replaces whatever the request claimed.
export const createVideoAsset = (storageService) => async (req, res) => {
  const { movie: movieId, storage, ...rest } = bodyOf(req)
  const movie = await Movie.findById(movieId)
  if (!movie) throw new HttpError(404, 'Movie not found.')

  if (storage.accountId === 'drive') {
    storage.objectKey = extractDriveFileId(storage.objectKey)
    storage.bucket = 'drive' // the only valid value for this account; see storage/drive.js
    storage.region = undefined
  }

  if (storage.accountId === 'drive' && !storageService.isReady('drive')) throw new HttpError(409, 'Google Drive storage is not configured.')

  if (storageService.isReady(storage.accountId)) {
    if (!storedInConfiguredBucket(storageService, { storage })) throw new HttpError(400, 'That bucket is not the one configured for this storage account.')
    const head = await storageService.head(storage.accountId, { key: storage.objectKey })
    if (!head) {
      throw new HttpError(400, storage.accountId === 'drive'
        ? 'No file found for that link. Check that the file sits directly inside the shared Drive folder.'
        : 'No file exists at that object key in the bucket.')
    }
    rest.fileSize = head.size
    // For Drive the file itself says what it is: the admin only pastes a link.
    if (storage.accountId === 'drive') {
      if (!VIDEO_CONTENT_TYPES.includes(head.contentType)) throw new HttpError(400, 'That Drive item is not a supported video. Use an MP4, WebM, MOV or MKV file.')
      rest.contentType = head.contentType
      rest.fileName = (rest.fileName || head.name || storage.objectKey).slice(0, 255)
    }
  }

  const asset = await VideoAsset.create({ ...rest, storage, movie: movieId, uploadedBy: req.user._id })
  await Movie.updateOne({ _id: movieId }, { $addToSet: { videoAssets: asset._id } })
  await logUpload({ ...logFields(asset), user: req.user._id, action: 'register', status: 'success', message: 'Video metadata registered.' })
  res.status(201).json(asset)
}

// Only the lifecycle can be edited by hand. Quality, duration, resolution and audio are FACTS found by
// verification (POST /:id/verify), so an admin can pull a video back (pending/failed) or switch playback on and
// off, but cannot declare a video "verified".
export async function updateVideoAsset(req, res) {
  const asset = await VideoAsset.findById(paramsOf(req).id)
  if (!asset) throw new HttpError(404, 'Video not found.')

  const { verificationStatus, verificationNotes, isActive } = bodyOf(req)
  if (isActive !== undefined) asset.isActive = isActive
  if (verificationNotes !== undefined) asset.verification.notes = verificationNotes
  if (verificationStatus) {
    asset.verification.status = verificationStatus
    asset.verification.verifiedAt = undefined
    asset.verification.verifiedBy = undefined
    asset.isActive = false // a video that is no longer verified can no longer be playable
  }
  await asset.save()
  await syncMovieAvailability(asset.movie)
  await logUpload({
    ...logFields(asset),
    user: req.user._id,
    action: verificationStatus ? 'verify' : 'update',
    status: 'success',
    message: verificationStatus ? `Verification set to ${verificationStatus}.` : isActive === undefined ? 'Video notes updated.' : `Playback ${isActive ? 'activated' : 'deactivated'}.`,
  })
  res.json(asset)
}

// Checks the real file (format, resolution, duration, audio, range requests) and records the verdict.
export const verifyVideo = (storage) => async (req, res) => {
  const asset = await VideoAsset.findById(paramsOf(req).id)
  if (!asset) throw new HttpError(404, 'Video not found.')
  const { allowNoAudio } = bodyOf(req)
  const { asset: saved, report } = await verifyVideoAsset({ storage, asset, userId: req.user._id, allowNoAudio })
  res.json({ asset: saved, report })
}

// --- Subtitles ---------------------------------------------------------------------------------------------------------
export async function listSubtitles(req, res) {
  const { id } = paramsOf(req)
  if (!(await VideoAsset.exists({ _id: id }))) throw new HttpError(404, 'Video not found.')
  res.json({ results: await Subtitle.find({ videoAsset: id }).sort({ language: 1, label: 1 }) })
}

export async function addSubtitle(req, res) {
  const { id } = paramsOf(req)
  const { language, label, format, content } = bodyOf(req)
  if (!(await VideoAsset.exists({ _id: id }))) throw new HttpError(404, 'Video not found.')
  if ((await Subtitle.countDocuments({ videoAsset: id })) >= MAX_SUBTITLES_PER_VIDEO) throw new HttpError(409, `A video can have at most ${MAX_SUBTITLES_PER_VIDEO} subtitle tracks.`)
  const vtt = toWebVtt(content, format)
  const sub = await Subtitle.create({ videoAsset: id, language, label, content: vtt, sizeBytes: Buffer.byteLength(vtt), uploadedBy: req.user._id })
  const { content: _omit, ...out } = sub.toJSON() // the text itself is not echoed back
  res.status(201).json(out)
}

export async function deleteSubtitle(req, res) {
  const { id, subId } = paramsOf(req)
  const { deletedCount } = await Subtitle.deleteOne({ _id: subId, videoAsset: id })
  if (!deletedCount) throw new HttpError(404, 'Subtitle not found.')
  res.status(204).end()
}

// Deletes the file from S3 first and the record second (see deleteVideo). `?metadataOnly=true` removes just the
// record, for videos whose bucket is not configured here.
export const deleteVideoAsset = (storageService) => async (req, res) => {
  const asset = await VideoAsset.findById(paramsOf(req).id)
  if (!asset) throw new HttpError(404, 'Video not found.')
  const metadataOnly = queryOf(req).metadataOnly === true
  try {
    await deleteVideo(storageService, asset, { metadataOnly })
  } catch (err) {
    await logUpload({ ...logFields(asset), user: req.user._id, action: 'delete', status: 'failed', message: `Delete failed: ${err.message}`.slice(0, 500) })
    throw err
  }
  await logUpload({ ...logFields(asset), user: req.user._id, action: 'delete', status: 'success', message: metadataOnly ? 'Video record deleted (storage file left in place).' : 'Video file and record deleted.' })
  res.status(204).end()
}
