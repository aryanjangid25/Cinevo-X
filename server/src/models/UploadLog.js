import mongoose from 'mongoose'
import { cleanJson } from './plugins.js'

export const UPLOAD_ACTIONS = ['register', 'upload', 'verify', 'update', 'delete']
export const UPLOAD_STATUSES = ['in_progress', 'success', 'failed', 'cancelled']

// Append-only audit trail of video operations (also used by the Phase 6 S3 uploader).
const uploadLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    movie: { type: mongoose.Schema.Types.ObjectId, ref: 'Movie' },
    videoAsset: { type: mongoose.Schema.Types.ObjectId, ref: 'VideoAsset' },
    action: { type: String, enum: UPLOAD_ACTIONS, required: true },
    status: { type: String, enum: UPLOAD_STATUSES, required: true },
    fileName: { type: String, maxlength: 255 },
    fileSize: { type: Number, min: 0 },
    storageAccountId: { type: String, maxlength: 32 },
    bucket: { type: String, maxlength: 63 },
    objectKey: { type: String, maxlength: 1024 },
    message: { type: String, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

uploadLogSchema.index({ createdAt: -1 })
uploadLogSchema.index({ status: 1, createdAt: -1 })
uploadLogSchema.index({ videoAsset: 1 })
cleanJson(uploadLogSchema)

export const UploadLog = mongoose.models.UploadLog || mongoose.model('UploadLog', uploadLogSchema)
