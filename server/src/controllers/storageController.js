import { HttpError } from '../utils/httpError.js'
import { describeAccounts, usageByAccount } from '../services/storageUsage.js'
import { queryOf, paramsOf } from '../validators/common.js'

// Accounts (without credentials), their limits and how full they are.
export const getStorage = (storage) => async (req, res) => {
  const { live } = queryOf(req)
  const usage = await usageByAccount()
  const accounts = describeAccounts(storage, usage)

  if (live) {
    await Promise.all(accounts.filter((a) => a.status === 'ready').map(async (a) => {
      try { a.bucketUsage = await storage.liveUsage(a.id) } catch (err) { a.bucketUsage = { error: err.message } }
    }))
  }
  const total = accounts.reduce((sum, a) => sum + a.usedBytes + a.reservedBytes, 0)
  res.json({
    configured: storage.isConfigured(),
    strategy: storage.config.strategy,
    defaultAccountId: storage.config.defaultAccountId,
    limits: {
      maxFileBytes: storage.config.maxFileBytes,
      partSizeBytes: storage.config.partSizeBytes,
      multipartThresholdBytes: storage.config.multipartThresholdBytes,
      alertPercent: storage.config.alertPercent,
    },
    totalBytes: total,
    accounts,
  })
}

export const testAccount = (storage) => async (req, res) => {
  const { accountId } = paramsOf(req)
  if (!storage.isReady(accountId)) throw new HttpError(409, `Storage account "${accountId}" is not available.`)
  res.json(await storage.probe(accountId))
}
