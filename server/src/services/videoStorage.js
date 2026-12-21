import { Movie, Subtitle, VideoAsset } from '../models/index.js'
import { HttpError } from '../utils/httpError.js'
import { syncMovieAvailability } from './availability.js'
import { logUpload } from './uploadLog.js'

export const logFields = (asset) => ({
  movie: asset.movie,
  videoAsset: asset._id,
  fileName: asset.fileName,
  fileSize: asset.fileSize,
  storageAccountId: asset.storage.accountId,
  bucket: asset.storage.bucket,
  objectKey: asset.storage.objectKey,
})

// We only ever touch a bucket that our own configuration names for that account, so a registered record
// pointing somewhere else can never make the server delete an object outside the configured buckets.
export const storedInConfiguredBucket = (storage, asset) => {
  const account = storage.accountConfig(asset.storage.accountId)
  return Boolean(account && account.status === 'ready' && account.bucket === asset.storage.bucket)
}

// Removes the record and its links. (Used after the S3 side is already gone.)
export async function removeAssetRecord(asset) {
  await asset.deleteOne()
  await Subtitle.deleteMany({ videoAsset: asset._id })
  await Movie.updateOne({ _id: asset.movie }, { $pull: { videoAssets: asset._id } })
  await syncMovieAvailability(asset.movie)
}

// Stops an upload that has not finished: discards the S3 session (or any stray object) and the record.
export async function discardUpload(storage, asset) {
  if (!storedInConfiguredBucket(storage, asset)) throw new HttpError(409, 'The storage account for this upload is no longer configured.')
  const target = { key: asset.storage.objectKey, uploadId: asset.upload?.uploadId }
  if (asset.upload?.mode === 'multipart' && target.uploadId) await storage.abortMultipart(asset.storage.accountId, target)
  // A single-request upload may have landed just before the cancel; make sure nothing is left.
  await storage.deleteObject(asset.storage.accountId, { key: target.key })
  await removeAssetRecord(asset)
}

// Secure deletion: the object leaves S3 first; the record is only removed once S3 confirms, so a failure
// never leaves an orphaned (billable) file with no record pointing at it.
export async function deleteVideo(storage, asset, { metadataOnly = false } = {}) {
  if (asset.upload?.status === 'uploading') return discardUpload(storage, asset)
  if (!metadataOnly) {
    if (!storedInConfiguredBucket(storage, asset)) {
      throw new HttpError(409, 'This video is stored in a bucket that is not configured on this server, so the file cannot be removed from storage. Use "metadataOnly=true" to delete just the record.')
    }
    await storage.deleteObject(asset.storage.accountId, { key: asset.storage.objectKey })
  }
  await removeAssetRecord(asset)
}

export const findAsset = async (id) => {
  const asset = await VideoAsset.findById(id)
  if (!asset) throw new HttpError(404, 'Video not found.')
  return asset
}

export { logUpload }
