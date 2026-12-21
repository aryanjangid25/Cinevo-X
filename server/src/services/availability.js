import { Movie, VideoAsset } from '../models/index.js'

// What makes a video playable: it finished uploading, passed verification and an admin switched it on.
// (`$ne: 'uploading'` rather than `'complete'` because videos stored before Phase 6 have no upload field.)
export const PLAYABLE_ASSET = { isActive: true, 'verification.status': 'verified', 'upload.status': { $ne: 'uploading' } }

// A movie may only stay "available" while it has at least one playable video.
export const hasPlayableVideo = (movieId) => VideoAsset.exists({ movie: movieId, ...PLAYABLE_ASSET }).then(Boolean)

export async function syncMovieAvailability(movieId) {
  if (await hasPlayableVideo(movieId)) return
  await Movie.updateOne(
    { _id: movieId, 'availability.status': 'available' },
    { $set: { 'availability.status': 'unavailable' }, $unset: { 'availability.approvedBy': '', 'availability.approvedAt': '' } },
  )
}
