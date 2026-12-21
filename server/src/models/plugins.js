import mongoose from 'mongoose'

// Shared JSON output: expose `id` instead of `_id`, drop `__v` and any hidden fields.
export function cleanJson(schema, hidden = []) {
  schema.set('toJSON', {
    versionKey: false,
    transform(_doc, ret) {
      ret.id = String(ret._id)
      delete ret._id
      for (const key of hidden) delete ret[key]
      return ret
    },
  })
}

export const TMDB_IMAGE_PATH = /^\/[A-Za-z0-9_.-]+\.(jpg|jpeg|png|webp)$/i

// The movie details copied next to a user's list / history entry (a snapshot, so those pages render
// without a TMDB call and recommendations know each title's genres). Older entries may lack the newer fields.
export const genreSnapshot = new mongoose.Schema(
  { tmdbId: { type: Number, required: true }, name: { type: String, required: true, maxlength: 60 } },
  { _id: false },
)

export const snapshotFields = {
  title: { type: String, required: true, maxlength: 300 },
  overview: { type: String, maxlength: 5000, default: '' },
  posterPath: String,
  releaseDate: { type: String, match: [/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD.'] },
  releaseYear: Number,
  rating: Number,
  voteCount: { type: Number, min: 0, default: 0 },
  genres: { type: [genreSnapshot], default: [] },
}
