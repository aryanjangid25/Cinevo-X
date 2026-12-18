import { Movie, VideoAsset } from '../models/index.js'

// A movie may only stay "available" while it has at least one verified, active video.
export const hasPlayableVideo = (movieId) =>
  VideoAsset.exists({ movie: movieId, isActive: true, 'verification.status': 'verified' }).then(Boolean)

export async function syncMovieAvailability(movieId) {
  if (await hasPlayableVideo(movieId)) return
  await Movie.updateOne(
    { _id: movieId, 'availability.status': 'available' },
    { $set: { 'availability.status': 'unavailable' }, $unset: { 'availability.approvedBy': '', 'availability.approvedAt': '' } },
  )
}
