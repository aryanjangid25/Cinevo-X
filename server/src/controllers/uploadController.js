import { randomUUID } from 'node:crypto'
import { Movie, VideoAsset } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { buildObjectKey, contentTypeFor, planUpload } from '../storage/keys.js'
import { committedBytes, usageByAccount } from '../services/storageUsage.js'
import { discardUpload, findAsset, logFields, logUpload, removeAssetRecord, storedInConfiguredBucket } from '../services/videoStorage.js'
import { bodyOf, pageOf, paginationOf, paramsOf } from '../validators/common.js'

const sendFailure = (res, status, message) => res.status(status).json({ error: { status, message } })

const requireUploading = (asset) => {
  if (asset.upload?.status !== 'uploading') throw new HttpError(409, 'This upload is not in progress.')
  return asset
}

// What the browser needs to run the upload (never the S3 session id or any credentials).
const planOf = (asset) => ({
  mode: asset.upload.mode,
  partSize: asset.upload.partSize,
  partCount: asset.upload.partCount,
  contentType: asset.contentType,
})

export const startUpload = (storage) => async (req, res) => {
  const { movie: movieId, fileName, fileSize, accountId } = bodyOf(req)
  const contentType = contentTypeFor(fileName)
  if (!contentType) throw new HttpError(400, 'Unsupported video format. Use .mp4, .m4v, .webm, .mov or .mkv.')
  if (fileSize > storage.config.maxFileBytes) {
    throw new HttpError(413, `That file is larger than the ${Math.round(storage.config.maxFileBytes / 1024 ** 3)} GB upload limit.`)
  }
  const movie = await Movie.findById(movieId)
  if (!movie) throw new HttpError(404, 'Movie not found.')

  const usage = committedBytes(await usageByAccount())
  const account = storage.choose({ accountId, fileSize, usage })
  const plan = planUpload(fileSize, storage.config)
  const objectKey = buildObjectKey({ tmdbId: movie.tmdbId, fileName, id: randomUUID() })

  const asset = await VideoAsset.create({
    movie: movie._id,
    fileName,
    fileSize,
    contentType,
    storage: { accountId: account.id, bucket: account.bucket, objectKey, region: account.region },
    upload: { status: 'uploading', mode: plan.mode, partSize: plan.partSize, partCount: plan.partCount, startedAt: new Date() },
    uploadedBy: req.user._id,
  })

  try {
    if (plan.mode === 'multipart') {
      asset.upload.uploadId = await storage.createMultipart(account.id, { key: objectKey, contentType })
      await asset.save()
    }
    await Movie.updateOne({ _id: movie._id }, { $addToSet: { videoAssets: asset._id } })
  } catch (err) {
    await asset.deleteOne().catch(() => {})
    await logUpload({ ...logFields(asset), user: req.user._id, action: 'upload', status: 'failed', message: `Could not start upload: ${err.message}`.slice(0, 500) })
    throw err
  }

  await logUpload({ ...logFields(asset), user: req.user._id, action: 'upload', status: 'in_progress', message: `Upload started (${plan.mode}${plan.mode === 'multipart' ? `, ${plan.partCount} parts` : ''}).` })
  res.status(201).json({ asset, upload: planOf(asset) })
}

// Uploads still in progress (so an admin can resume or cancel after closing the tab).
export async function listActiveUploads(req, res) {
  const paging = paginationOf(req)
  const filter = { 'upload.status': 'uploading' }
  const [results, total] = await Promise.all([
    VideoAsset.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit),
    VideoAsset.countDocuments(filter),
  ])
  res.json(pageOf(results, total, paging))
}

// Status plus the parts S3 already has, which is what makes resuming after a failure possible.
export const getUpload = (storage) => async (req, res) => {
  const asset = await findAsset(paramsOf(req).id)
  if (asset.upload?.status !== 'uploading') return res.json({ asset, upload: null })
  let parts = []
  if (asset.upload.mode === 'multipart') {
    const { accountId } = asset.storage
    const key = asset.storage.objectKey
    const head = await storage.head(accountId, { key })
    // Already assembled (see completeUpload): report every part as present so that resuming goes straight to
    // "complete" instead of asking S3 about a session that no longer exists.
    parts = head?.size === asset.fileSize
      ? Array.from({ length: asset.upload.partCount }, (_, i) => ({ partNumber: i + 1, size: i + 1 < asset.upload.partCount ? asset.upload.partSize : asset.fileSize - asset.upload.partSize * i }))
      : await storage.listParts(accountId, { key, uploadId: asset.upload.uploadId })
  }
  res.json({ asset, upload: { ...planOf(asset), parts: parts.map(({ partNumber, size }) => ({ partNumber, size })) } })
}

// Short-lived signed URLs, one per requested part. Requested just in time so they never expire mid-upload.
export const signParts = (storage) => async (req, res) => {
  const asset = requireUploading(await findAsset(paramsOf(req).id))
  const { partNumbers } = bodyOf(req)
  const unique = [...new Set(partNumbers)]
  if (unique.some((n) => n > asset.upload.partCount)) throw new HttpError(400, `This upload has ${asset.upload.partCount} part(s).`)
  if (!storedInConfiguredBucket(storage, asset)) throw new HttpError(409, 'The storage account for this upload is no longer configured.')

  const key = asset.storage.objectKey
  const id = asset.storage.accountId
  const signed = await Promise.all(unique.map(async (partNumber) => {
    const { url, expiresAt } = asset.upload.mode === 'single'
      ? await storage.presignPut(id, { key, contentType: asset.contentType })
      : await storage.presignPart(id, { key, uploadId: asset.upload.uploadId, partNumber })
    return { partNumber, url, expiresAt }
  }))
  res.json({ method: 'PUT', headers: asset.upload.mode === 'single' ? { 'Content-Type': asset.contentType } : {}, urls: signed })
}

export const completeUpload = (storage) => async (req, res) => {
  const asset = await findAsset(paramsOf(req).id)
  if (asset.upload?.status === 'complete') return res.json({ asset }) // already finished (safe to retry)
  requireUploading(asset)
  const id = asset.storage.accountId
  const key = asset.storage.objectKey
  const fail = async (status, message) => {
    // The file on S3 is not what was announced: remove it so nothing unverifiable is kept.
    await discardUpload(storage, asset).catch((err) => console.error('Cleanup after failed upload also failed:', err.message))
    await logUpload({ ...logFields(asset), user: req.user._id, action: 'upload', status: 'failed', message })
    return sendFailure(res, status, message)
  }

  // The object may already be there: an earlier "complete" assembled it and then failed before saving. S3 has
  // forgotten the upload session by then, so look for the file before asking about parts.
  let head = await storage.head(id, { key })

  if (!head && asset.upload.mode === 'multipart') {
    const parts = await storage.listParts(id, { key, uploadId: asset.upload.uploadId })
    const have = new Set(parts.map((p) => p.partNumber))
    const missing = Array.from({ length: asset.upload.partCount }, (_, i) => i + 1).filter((n) => !have.has(n))
    if (missing.length) {
      throw new HttpError(409, `${missing.length} part(s) have not been uploaded yet.`, { details: [{ field: 'parts', message: `Missing: ${missing.slice(0, 20).join(', ')}${missing.length > 20 ? '…' : ''}` }] })
    }
    parts.sort((a, b) => a.partNumber - b.partNumber)
    await storage.completeMultipart(id, { key, uploadId: asset.upload.uploadId, parts })
  }

  head ??= await storage.head(id, { key })
  if (!head) throw new HttpError(409, 'The file has not arrived in storage yet.')
  if (head.size !== asset.fileSize) {
    return fail(422, `The stored file is ${head.size} bytes but ${asset.fileSize} were expected. The upload was discarded; please upload again.`)
  }

  asset.upload.status = 'complete'
  asset.upload.completedAt = new Date()
  asset.upload.uploadId = undefined
  await asset.save()
  await logUpload({ ...logFields(asset), user: req.user._id, action: 'upload', status: 'success', message: 'Upload completed and size verified. Awaiting verification.' })
  res.json({ asset })
}

// Cancel (by the admin) or give up after an error (reported by the browser). Either way the S3 session and the
// partial data are removed, so cancelled uploads never keep costing storage.
export const abortUpload = (storage) => async (req, res) => {
  const { id } = paramsOf(req)
  const { reason = 'cancelled', message } = bodyOf(req)
  const asset = await findAsset(id)
  if (asset.upload?.status === 'complete') throw new HttpError(409, 'This upload already finished. Delete the video instead.')
  await discardUpload(storage, asset)
  await logUpload({
    ...logFields(asset), user: req.user._id, action: 'upload', status: reason,
    message: reason === 'cancelled' ? 'Upload cancelled.' : `Upload failed: ${message || 'unknown error'}`.slice(0, 500),
  })
  res.status(204).end()
}

export { removeAssetRecord }
