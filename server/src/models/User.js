import mongoose from 'mongoose'
import { cleanJson } from './plugins.js'

export const USER_ROLES = ['user', 'admin']
export const USER_STATUSES = ['active', 'suspended']
// Preset avatars (rendered by the frontend as initials on a coloured background).
export const MAX_FAVOURITE_GENRES = 8
export const AVATAR_PRESETS = ['amber', 'ember', 'violet', 'teal', 'rose', 'sky', 'lime', 'slate']

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.'],
    },
    // bcrypt hash only - plaintext passwords are never stored. Excluded from queries and JSON by default.
    passwordHash: { type: String, select: false },
    // Bumped on password change/reset: every JWT carries the version it was issued under, so older
    // sessions stop working immediately.
    tokenVersion: { type: Number, default: 0 },
    passwordChangedAt: Date,
    // Sessions that logged out before their token expired. A copy of such a token no longer works.
    revokedSessions: { type: [{ _id: false, jti: String, expiresAt: Date }], default: [] },
    // Password reset: only the SHA-256 of the emailed token is stored.
    passwordResetTokenHash: { type: String, select: false, index: { sparse: true } },
    passwordResetExpiresAt: { type: Date, select: false },
    avatar: { type: String, enum: AVATAR_PRESETS, default: 'amber' },
    role: { type: String, enum: USER_ROLES, default: 'user', index: true },
    status: { type: String, enum: USER_STATUSES, default: 'active' },
    // Onboarding taste preference (TMDB genre ids), used by recommendations before and alongside real activity.
    favouriteGenres: {
      type: [Number],
      default: [],
      validate: [(v) => v.length <= MAX_FAVOURITE_GENRES, `Choose at most ${MAX_FAVOURITE_GENRES} genres.`],
    },
    avatarUrl: { type: String, trim: true, maxlength: 500, default: '' },
    lastLoginAt: Date,
  },
  { timestamps: true },
)

userSchema.index({ createdAt: -1 })
userSchema.index({ lastLoginAt: -1 })
cleanJson(userSchema, ['passwordHash', 'tokenVersion', 'revokedSessions', 'passwordResetTokenHash', 'passwordResetExpiresAt'])

export const User = mongoose.models.User || mongoose.model('User', userSchema)
