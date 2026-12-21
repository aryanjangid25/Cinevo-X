import { VideoAsset } from '../models/index.js'
import { storageAlert } from '../storage/usage.js'

// Bytes per storage account from our own records. Finished uploads count as `usedBytes`; uploads still in
// progress count as `reservedBytes` so two admins cannot both squeeze under the limit at once.
// (Videos registered before Phase 6 have no `upload` field and count as finished.)
export async function usageByAccount() {
  const rows = await VideoAsset.aggregate([
    { $match: { 'upload.status': { $nin: ['failed', 'cancelled'] } } },
    { $group: {
      _id: '$storage.accountId',
      usedBytes: { $sum: { $cond: [{ $eq: ['$upload.status', 'uploading'] }, 0, '$fileSize'] } },
      reservedBytes: { $sum: { $cond: [{ $eq: ['$upload.status', 'uploading'] }, '$fileSize', 0] } },
      files: { $sum: { $cond: [{ $eq: ['$upload.status', 'uploading'] }, 0, 1] } },
      uploading: { $sum: { $cond: [{ $eq: ['$upload.status', 'uploading'] }, 1, 0] } },
    } },
  ])
  return new Map(rows.map((r) => [r._id, { usedBytes: r.usedBytes, reservedBytes: r.reservedBytes, files: r.files, uploading: r.uploading }]))
}

// Bytes counted against each account's limit (finished + reserved), for choosing where to upload.
export const committedBytes = (usage) => new Map([...usage].map(([id, u]) => [id, u.usedBytes + u.reservedBytes]))

export function describeAccounts(storage, usage) {
  return storage.publicAccounts().map((a) => {
    const u = usage.get(a.id) ?? { usedBytes: 0, reservedBytes: 0, files: 0, uploading: 0 }
    return {
      ...a,
      isDefault: a.id === storage.config.defaultAccountId,
      ...u,
      ...storageAlert({ usedBytes: u.usedBytes + u.reservedBytes, limitBytes: a.limitBytes, alertPercent: storage.config.alertPercent }),
    }
  })
}
