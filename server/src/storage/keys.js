import { randomUUID } from 'node:crypto'
import path from 'node:path'

// Only these container formats are accepted for upload (matches VIDEO_CONTENT_TYPES in the VideoAsset model).
export const VIDEO_EXTENSIONS = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
}

export const contentTypeFor = (fileName) => VIDEO_EXTENSIONS[path.extname(String(fileName)).toLowerCase()] ?? null

// Keeps the name readable but safe inside an object key: no path parts, no spaces or odd characters.
export function sanitizeFileName(fileName) {
  const base = path.basename(String(fileName).replaceAll('\\', '/'))
  const ext = path.extname(base).toLowerCase()
  const stem = base.slice(0, base.length - ext.length)
    .normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 100)
  return `${stem || 'video'}${ext}`
}

// movies/<tmdbId>/<random id>/<clean name>. The server chooses the key; clients can never pick where to write.
export const buildObjectKey = ({ tmdbId, fileName, id = randomUUID() }) =>
  `movies/${tmdbId}/${id}/${sanitizeFileName(fileName)}`

const MAX_PARTS = 10_000 // S3 limit
const MAX_PART_BYTES = 5 * 1024 ** 3 // S3 limit
const MB = 1024 ** 2

// Small files go up in one request; large ones are split into parts that upload in parallel and can be
// retried or resumed individually. The part size grows when needed so any file fits in 10,000 parts.
export function planUpload(fileSize, { partSizeBytes, multipartThresholdBytes }) {
  const threshold = Math.min(multipartThresholdBytes, MAX_PART_BYTES)
  if (fileSize <= threshold) return { mode: 'single', partSize: fileSize, partCount: 1 }
  const needed = Math.ceil(fileSize / MAX_PARTS / MB) * MB
  const partSize = Math.max(partSizeBytes, needed)
  if (partSize > MAX_PART_BYTES) throw new RangeError('File is too large for S3 multipart upload.')
  return { mode: 'multipart', partSize, partCount: Math.ceil(fileSize / partSize) }
}
