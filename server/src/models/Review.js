import mongoose from 'mongoose'
import { cleanJson } from './plugins.js'

const reviewSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tmdbId: { type: Number, required: true, min: 1 },
    movieTitle: { type: String, required: true, maxlength: 300 },
    rating: { type: Number, required: true, min: 1, max: 5, validate: { validator: Number.isInteger, message: 'Rating must be a whole number from 1 to 5.' } },
    body: { type: String, trim: true, maxlength: 2000, default: '' },
  },
  { timestamps: true },
)

reviewSchema.index({ user: 1, tmdbId: 1 }, { unique: true }) // one review per user per movie
reviewSchema.index({ tmdbId: 1, createdAt: -1 })
cleanJson(reviewSchema)

export const Review = mongoose.models.Review || mongoose.model('Review', reviewSchema)
