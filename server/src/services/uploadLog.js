import { UploadLog } from '../models/index.js'

// Audit logging must never break the operation it records.
export async function logUpload(entry) {
  try {
    return await UploadLog.create(entry)
  } catch (err) {
    console.error('Could not write upload log:', err.message)
    return null
  }
}
