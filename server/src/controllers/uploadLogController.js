import { UploadLog } from '../models/index.js'
import { pageOf, paginationOf, queryOf } from '../validators/common.js'

export async function listUploadLogs(req, res) {
  const { status, action, accountId, movie } = queryOf(req)
  const filter = {}
  if (status) filter.status = status
  if (action) filter.action = action
  if (accountId) filter.storageAccountId = accountId
  if (movie) filter.movie = movie
  const paging = paginationOf(req)
  const [results, total] = await Promise.all([
    UploadLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit),
    UploadLog.countDocuments(filter),
  ])
  res.json(pageOf(results, total, paging))
}
