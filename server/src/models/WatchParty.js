import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

const schema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    host: { type: ObjectId, ref: 'User', required: true, index: true },
    movie: { type: ObjectId, ref: 'Movie', required: true },
    participants: [{ _id: false, user: { type: ObjectId, ref: 'User', required: true }, ready: { type: Boolean, default: false }, joinedAt: { type: Date, default: Date.now }, seenAt: Date }],
    removed: [{ type: ObjectId, ref: 'User' }],
    passwordHash: { type: String, select: false },
    participantLimit: { type: Number, default: 8, min: 2, max: 20 },
    isLocked: { type: Boolean, default: false },
    status: { type: String, enum: ['waiting', 'active', 'ended'], default: 'waiting' }, // "ready" and "expired" are derived
    startedAt: Date,
    endedAt: Date,
    attendees: [{ type: ObjectId, ref: 'User' }], // everyone who was in the room once the party had started
    playback: { position: Number, playing: Boolean, at: Number, by: ObjectId, version: Number },
    expiresAt: { type: Date, required: true },
    lastActivityAt: { type: Date, default: Date.now },
    purgeAt: { type: Date, required: true }, // MongoDB deletes the room at this time (TTL index, no cron needed)
  },
  { timestamps: true, optimisticConcurrency: true },
)
schema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 })

export const WatchParty = mongoose.models.WatchParty || mongoose.model('WatchParty', schema)
