import mongoose from 'mongoose'
import { cleanJson, TMDB_IMAGE_PATH } from './plugins.js'

export const AVAILABILITY_STATUSES = ['unavailable', 'available']

const imagePath = { type: String, trim: true, match: [TMDB_IMAGE_PATH, 'Must be a TMDB image path such as /abc123.jpg'] }

const movieSchema = new mongoose.Schema(
  {
    tmdbId: { type: Number, required: true, unique: true, min: 1 },
    title: { type: String, required: true, trim: true, maxlength: 300 },
    tagline: { type: String, trim: true, maxlength: 500, default: '' },
    overview: { type: String, trim: true, maxlength: 5000, default: '' },
    // TMDB *paths*, not full URLs: the client builds URLs from TMDB's image configuration.
    posterPath: imagePath,
    backdropPath: imagePath,
    releaseDate: Date,
    releaseYear: { type: Number, min: 1888, max: 2100 },
    runtime: { type: Number, min: 1, max: 1000 },
    genres: {
      type: [new mongoose.Schema({ tmdbId: { type: Number, required: true }, name: { type: String, required: true, maxlength: 60 } }, { _id: false })],
      validate: [(v) => v.length <= 20, 'A movie can have at most 20 genres.'],
    },
    rating: { type: Number, min: 0, max: 10, default: 0 },
    voteCount: { type: Number, min: 0, default: 0 },
    featured: { type: Boolean, default: false },
    // Licence / attribution line shown under a watchable movie (e.g. for Creative Commons films). Empty for most.
    credit: { type: String, trim: true, maxlength: 500, default: '' },
    playCount: { type: Number, min: 0, default: 0 }, // times someone pressed play (Phase 7)

    // "Available" means a verified, active video exists AND an admin approved it.
    // Large files never live in MongoDB; this only references VideoAsset metadata.
    availability: {
      status: { type: String, enum: AVAILABILITY_STATUSES, default: 'unavailable' },
      approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      approvedAt: Date,
    },
    videoAssets: [{ type: mongoose.Schema.Types.ObjectId, ref: 'VideoAsset' }],
  },
  { timestamps: true },
)

movieSchema.index({ 'availability.status': 1, featured: -1, createdAt: -1 })
movieSchema.index({ 'genres.tmdbId': 1 })
movieSchema.index({ releaseYear: -1 })
movieSchema.index({ rating: -1 })
movieSchema.index({ title: 1 })
movieSchema.index({ playCount: -1 })
cleanJson(movieSchema)

export const Movie = mongoose.models.Movie || mongoose.model('Movie', movieSchema)
