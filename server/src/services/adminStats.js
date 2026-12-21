import { Movie, UploadLog, User, VideoAsset, WatchHistory } from '../models/index.js'
import { AVAILABLE_MOVIE } from './playback.js'
import { PLAYABLE_ASSET } from './availability.js'
import { describeAccounts, usageByAccount } from './storageUsage.js'

const DAY_MS = 86_400_000
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS)
const ALERT_LEVELS = ['warning', 'critical', 'full']

// Numbers for the admin dashboard's overview. Everything is counted by the database; nothing is loaded into memory.
export async function buildOverview(storage) {
  const [
    totalUsers, activeUsers, suspendedUsers, admins, newUsers7d,
    totalMovies, availableMovies, featuredMovies,
    videoRows, playRows, usage, recent, failedUploads7d,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ status: 'active' }),
    User.countDocuments({ status: 'suspended' }),
    User.countDocuments({ role: 'admin' }),
    User.countDocuments({ createdAt: { $gte: daysAgo(7) } }),
    Movie.countDocuments(),
    Movie.countDocuments(AVAILABLE_MOVIE),
    Movie.countDocuments({ featured: true }),
    VideoAsset.aggregate([{ $group: {
      _id: null,
      total: { $sum: 1 },
      uploading: { $sum: { $cond: [{ $eq: ['$upload.status', 'uploading'] }, 1, 0] } },
      verified: { $sum: { $cond: [{ $eq: ['$verification.status', 'verified'] }, 1, 0] } },
      failedVerification: { $sum: { $cond: [{ $eq: ['$verification.status', 'failed'] }, 1, 0] } },
      awaitingVerification: { $sum: { $cond: [{ $and: [{ $eq: ['$verification.status', 'pending'] }, { $ne: ['$upload.status', 'uploading'] }] }, 1, 0] } },
    } }]),
    Movie.aggregate([{ $group: { _id: null, plays: { $sum: '$playCount' } } }]),
    usageByAccount(),
    VideoAsset.find({ 'upload.status': { $ne: 'uploading' } }).sort({ createdAt: -1, _id: -1 }).limit(5).populate('movie', 'title tmdbId'),
    UploadLog.countDocuments({ status: 'failed', createdAt: { $gte: daysAgo(7) } }),
  ])

  const accounts = describeAccounts(storage, usage)
  const v = videoRows[0] ?? { total: 0, uploading: 0, verified: 0, failedVerification: 0, awaitingVerification: 0 }
  const playable = await VideoAsset.countDocuments(PLAYABLE_ASSET)

  return {
    users: { total: totalUsers, active: activeUsers, suspended: suspendedUsers, admins, newLast7Days: newUsers7d },
    movies: { total: totalMovies, available: availableMovies, unavailable: totalMovies - availableMovies, featured: featuredMovies },
    videos: { total: v.total, playable, verified: v.verified, awaitingVerification: v.awaitingVerification, failedVerification: v.failedVerification, uploading: v.uploading },
    plays: { total: playRows[0]?.plays ?? 0 },
    storage: {
      configured: storage.isConfigured(),
      totalBytes: accounts.reduce((sum, a) => sum + a.usedBytes + a.reservedBytes, 0),
      files: accounts.reduce((sum, a) => sum + a.files, 0),
      accounts: accounts.map((a) => ({ id: a.id, label: a.label, status: a.status, usedBytes: a.usedBytes, reservedBytes: a.reservedBytes, files: a.files, limitBytes: a.limitBytes, percentUsed: a.percentUsed, level: a.level })),
      alerts: accounts.filter((a) => ALERT_LEVELS.includes(a.level)).map((a) => ({ accountId: a.id, label: a.label, level: a.level, percentUsed: a.percentUsed })),
    },
    failedUploadsLast7Days: failedUploads7d,
    recentUploads: recent.map((a) => ({
      id: a.id,
      fileName: a.fileName,
      fileSize: a.fileSize,
      accountId: a.storage.accountId,
      quality: a.quality,
      verification: a.verification.status,
      isActive: a.isActive,
      movie: a.movie ? { id: a.movie.id, title: a.movie.title, tmdbId: a.movie.tmdbId } : null,
      createdAt: a.createdAt,
    })),
  }
}

// "Active" = signed in or watched something within the window. Plays are counted per movie (Movie.playCount),
// so there is no per-day play series: only totals.
async function activeUserCounts() {
  const windows = { last24Hours: daysAgo(1), last7Days: daysAgo(7), last30Days: daysAgo(30) }
  const entries = await Promise.all(Object.entries(windows).map(async ([name, since]) => {
    const [signedIn, watching] = await Promise.all([
      User.distinct('_id', { lastLoginAt: { $gte: since }, status: 'active' }),
      WatchHistory.distinct('user', { lastWatchedAt: { $gte: since } }),
    ])
    const ids = new Set([...signedIn, ...watching].map(String))
    return [name, ids.size]
  }))
  return Object.fromEntries(entries)
}

async function mostWatched(limit = 10) {
  const movies = await Movie.find({ playCount: { $gt: 0 } }).select('-videoAssets').sort({ playCount: -1, _id: -1 }).limit(limit)
  if (!movies.length) return []
  const rows = await WatchHistory.aggregate([
    { $match: { tmdbId: { $in: movies.map((m) => m.tmdbId) } } },
    { $group: { _id: '$tmdbId', viewers: { $sum: 1 }, finished: { $sum: { $cond: ['$completed', 1, 0] } } } },
  ])
  const byTmdb = new Map(rows.map((r) => [r._id, r]))
  return movies.map((m) => ({
    id: m.id,
    tmdbId: m.tmdbId,
    title: m.title,
    posterPath: m.posterPath ?? null,
    releaseYear: m.releaseYear ?? null,
    plays: m.playCount,
    viewers: byTmdb.get(m.tmdbId)?.viewers ?? 0,
    finished: byTmdb.get(m.tmdbId)?.finished ?? 0,
  }))
}

// One feed of what just happened: sign-ups, watching and video operations, newest first.
async function recentActivity(limit = 15) {
  const [signups, watches, uploads] = await Promise.all([
    User.find().select('name createdAt').sort({ createdAt: -1 }).limit(limit),
    WatchHistory.find().select('user title lastWatchedAt completed').sort({ lastWatchedAt: -1 }).limit(limit).populate('user', 'name'),
    UploadLog.find().sort({ createdAt: -1 }).limit(limit),
  ])
  const feed = [
    ...signups.map((u) => ({ type: 'signup', at: u.createdAt, user: u.name })),
    ...watches.map((w) => ({ type: 'watch', at: w.lastWatchedAt, user: w.user?.name ?? 'A deleted user', title: w.title, finished: w.completed })),
    ...uploads.map((l) => ({ type: 'video', at: l.createdAt, action: l.action, status: l.status, fileName: l.fileName ?? null, message: l.message ?? null })),
  ]
  return feed.sort((a, b) => b.at - a.at).slice(0, limit)
}

export async function buildAnalytics() {
  const [totals, activeUsers, top, activity] = await Promise.all([
    Movie.aggregate([{ $group: { _id: null, plays: { $sum: '$playCount' }, watchedTitles: { $sum: { $cond: [{ $gt: ['$playCount', 0] }, 1, 0] } } } }]),
    activeUserCounts(),
    mostWatched(),
    recentActivity(),
  ])
  return {
    totalPlays: totals[0]?.plays ?? 0,
    titlesWithPlays: totals[0]?.watchedTitles ?? 0,
    activeUsers,
    mostWatched: top,
    recentActivity: activity,
  }
}
