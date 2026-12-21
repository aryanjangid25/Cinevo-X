import mongoose from 'mongoose'
import { cleanJson } from './plugins.js'

export const MAX_SUBTITLE_BYTES = 300 * 1024
export const MAX_SUBTITLES_PER_VIDEO = 10

// Subtitle text is tiny (a feature film is ~100 KB of WebVTT), so it lives in MongoDB next to the video's record.
// Stored as WebVTT; SRT uploads are converted on the way in.
const subtitleSchema = new mongoose.Schema(
  {
    videoAsset: { type: mongoose.Schema.Types.ObjectId, ref: 'VideoAsset', required: true, index: true },
    language: { type: String, required: true, trim: true, match: /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/ }, // e.g. en, pt-BR
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
    content: { type: String, required: true, select: false },
    sizeBytes: { type: Number, required: true, min: 1, max: MAX_SUBTITLE_BYTES },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

subtitleSchema.index({ videoAsset: 1, language: 1, label: 1 }, { unique: true })
cleanJson(subtitleSchema)

export const Subtitle = mongoose.models.Subtitle || mongoose.model('Subtitle', subtitleSchema)
