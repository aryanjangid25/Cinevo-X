import mongoose from 'mongoose'
import { cleanJson } from './plugins.js'

// "My List": one document per (user, movie). Keyed by TMDB id so any TMDB movie can be saved,
// not only the ones in the local catalogue. Title/poster are a snapshot so the list renders instantly.
const watchlistSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tmdbId: { type: Number, required: true, min: 1 },
    movie: { type: mongoose.Schema.Types.ObjectId, ref: 'Movie' },
    title: { type: String, required: true, maxlength: 300 },
    posterPath: String,
    releaseYear: Number,
    rating: Number,
  },
  { timestamps: { createdAt: 'addedAt', updatedAt: false } },
)

watchlistSchema.index({ user: 1, tmdbId: 1 }, { unique: true })
watchlistSchema.index({ user: 1, addedAt: -1 })
cleanJson(watchlistSchema, ['user'])

export const Watchlist = mongoose.models.Watchlist || mongoose.model('Watchlist', watchlistSchema)
