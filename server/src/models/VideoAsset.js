import mongoose from 'mongoose'
import { cleanJson } from './plugins.js'

export const VIDEO_QUALITIES = ['unknown', '360p', '480p', '720p', '1080p', '1440p', '2160p']
export const VERIFICATION_STATUSES = ['pending', 'verified', 'failed']
export const UPLOAD_STATES = ['uploading', 'complete']
export const VIDEO_CONTENT_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska']

// Metadata about a video stored in S3. The bytes never touch MongoDB.
const videoAssetSchema = new mongoose.Schema(
  {
    movie: { type: mongoose.Schema.Types.ObjectId, ref: 'Movie', required: true, index: true },
    fileName: { type: String, required: true, trim: true, maxlength: 255 },
    fileSize: { type: Number, required: true, min: 0 }, // bytes
    contentType: { type: String, enum: VIDEO_CONTENT_TYPES, default: 'video/mp4' },
    storage: {
      accountId: { type: String, required: true, trim: true, match: /^[a-z0-9_-]{1,32}$/ }, // e.g. "account1"
      bucket: { type: String, required: true, trim: true, minlength: 3, maxlength: 63 },
      objectKey: { type: String, required: true, trim: true, maxlength: 1024 },
      region: { type: String, trim: true, maxlength: 30 },
    },
    quality: { type: String, enum: VIDEO_QUALITIES, default: 'unknown' },
    durationSeconds: { type: Number, min: 0 },
    resolution: { type: new mongoose.Schema({ width: Number, height: Number }, { _id: false }) },
    hasAudio: Boolean,
    verification: {
      status: { type: String, enum: VERIFICATION_STATUSES, default: 'pending' },
      verifiedAt: Date,
      verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      notes: { type: String, maxlength: 500 },
      // Phase 7: the report of the last automatic check (see media/evaluate.js). Mixed because its shape is the checks' own.
      checks: { type: mongoose.Schema.Types.Mixed },
      warnings: { type: [String], default: undefined },
      checkedAt: Date,
    },
    // What the last verification found in the file (shown to admins, never trusted from the browser).
    media: {
      container: String,
      videoCodec: String,
      audioCodec: String,
      bitRate: Number,
      fastStart: Boolean,
    },
    // Upload lifecycle (Phase 6). Videos registered without an upload, and all older records, are 'complete'.
    // Cancelled and failed uploads are removed (their story stays in UploadLog), so only these two states exist.
    upload: {
      status: { type: String, enum: UPLOAD_STATES, default: 'complete' },
      mode: { type: String, enum: ['single', 'multipart'] },
      uploadId: { type: String, maxlength: 1024 }, // S3 multipart session id; never sent to clients
      partSize: Number,
      partCount: Number,
      startedAt: Date,
      completedAt: Date,
    },
    // Playback switch. Only a verified asset can be active.
    isActive: { type: Boolean, default: false },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

videoAssetSchema.index({ 'storage.accountId': 1, 'storage.bucket': 1, 'storage.objectKey': 1 }, { unique: true })
videoAssetSchema.index({ 'verification.status': 1, isActive: 1 })

videoAssetSchema.index({ 'upload.status': 1, createdAt: -1 })
videoAssetSchema.index({ movie: 1, isActive: 1, 'verification.status': 1 })

videoAssetSchema.pre('validate', function () {
  if ((this.verification?.status === 'verified' || this.isActive) && this.upload?.status === 'uploading') {
    this.invalidate('upload.status', 'A video that is still uploading cannot be verified or activated.')
  }
  if (this.verification?.status === 'verified') {
    if (this.quality === 'unknown') this.invalidate('quality', 'A verified video must have a known quality.')
    if (!(this.durationSeconds > 0)) this.invalidate('durationSeconds', 'A verified video must have a duration.')
  }
  if (this.isActive && this.verification?.status !== 'verified') {
    this.invalidate('isActive', 'Only a verified video can be activated for playback.')
  }
})

cleanJson(videoAssetSchema)
// The S3 multipart session id is a credential-like value: keep it out of every response.
const baseTransform = videoAssetSchema.get('toJSON').transform
videoAssetSchema.set('toJSON', {
  versionKey: false,
  transform(doc, ret, options) {
    const out = baseTransform(doc, ret, options)
    if (out.upload) delete out.upload.uploadId
    return out
  },
})

export const VideoAsset = mongoose.models.VideoAsset || mongoose.model('VideoAsset', videoAssetSchema)
