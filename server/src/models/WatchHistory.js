import mongoose from 'mongoose'
import { cleanJson, snapshotFields } from './plugins.js'

// Playback progress + history in one document per (user, movie).
const watchHistorySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tmdbId: { type: Number, required: true, min: 1 },
    movie: { type: mongoose.Schema.Types.ObjectId, ref: 'Movie' },
    ...snapshotFields,
    positionSeconds: { type: Number, required: true, min: 0, default: 0 },
    durationSeconds: { type: Number, required: true, min: 1 },
    completed: { type: Boolean, default: false },
    lastWatchedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
)

watchHistorySchema.index({ user: 1, tmdbId: 1 }, { unique: true })
watchHistorySchema.index({ user: 1, lastWatchedAt: -1 })
watchHistorySchema.index({ lastWatchedAt: -1 })
watchHistorySchema.index({ tmdbId: 1 })

watchHistorySchema.pre('validate', function () {
  if (this.positionSeconds > this.durationSeconds) {
    this.invalidate('positionSeconds', 'Position cannot be greater than the duration.')
  }
})

cleanJson(watchHistorySchema, ['user'])

export const WatchHistory = mongoose.models.WatchHistory || mongoose.model('WatchHistory', watchHistorySchema)
