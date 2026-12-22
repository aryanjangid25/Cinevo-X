import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import { isDbConfigured, isTmdbConfigured, loadConfig } from './config.js'
import { dbState, isDbReady } from './db/connect.js'
import { createTmdbClient } from './tmdb/client.js'
import { createMoviesRouter } from './routes/movies.js'
import { createCatalogRouter } from './routes/catalog.js'
import { createCategoriesRouter } from './routes/categories.js'
import { createVideoAssetsRouter } from './routes/videoAssets.js'
import { createUploadLogsRouter } from './routes/uploadLogs.js'
import { createUploadsRouter } from './routes/uploads.js'
import { createStorageRouter } from './routes/storage.js'
import { createAvailableRouter } from './routes/available.js'
import { createPlaybackRouter } from './routes/playback.js'
import { createAdminRouter } from './routes/admin.js'
import { createStreamRouter } from './routes/stream.js'
import { createStorage } from './storage/index.js'
import { createWatchlistRouter } from './routes/watchlist.js'
import { createHistoryRouter } from './routes/history.js'
import { createRecommendationsRouter } from './routes/recommendations.js'
import { createReviewsRouter } from './routes/reviews.js'
import { createUsersRouter } from './routes/users.js'
import { createWatchPartyRouter } from './routes/watchParty.js'
import { createAuthRouter } from './routes/auth.js'
import { createMailer } from './services/mailer.js'
import { limiter } from './middleware/rateLimit.js'
import { requireTrustedOrigin } from './middleware/originCheck.js'
import { authenticate } from './middleware/auth.js'
import { requireDb } from './middleware/requireDb.js'
import { rejectRepeatedParams } from './validators/common.js'
import { errorHandler, notFound } from './middleware/errorHandler.js'

export function createApp(config = loadConfig(), { mailer = createMailer(config), storage = createStorage(config.storage) } = {}) {
  const app = express()
  const tmdb = createTmdbClient(config)

  app.disable('x-powered-by')
  app.set('trust proxy', config.trustProxy) // see trustProxyHops() in config.js: wrong values break per-IP rate limiting
  app.use(helmet())
  // Temporary deployment aid for choosing TRUST_PROXY (docs/DEPLOYMENT.md). Off unless LOG_CLIENT_IP=true.
  if (config.logClientIp) {
    app.use('/api/health', (req, _res, next) => {
      console.log(`[client-ip] req.ip=${req.ip} x-forwarded-for=${req.get('x-forwarded-for') ?? '-'}`)
      next()
    })
  }
  app.use(cors({
    origin: config.clientOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true, // httpOnly auth cookie; safe because origins are an explicit allow-list
    maxAge: 86400,
  }))
  // Video streaming (proxy delivery) makes many small range requests while seeking, so it has its own budget and
  // does not use up the viewer's normal API allowance. The token in the URL is its authorisation.
  app.use('/api/stream', limiter({ windowMs: 60_000, limit: config.streamRequestsPerMinute }), requireDb, createStreamRouter({ storage, config }))

  app.use('/api', limiter({ windowMs: 60_000, limit: config.rateLimitPerMinute }))
  // Writes get a tighter budget than reads (separate counter).
  app.use('/api', limiter({
    windowMs: 60_000,
    limit: config.writeRateLimitPerMinute,
    skip: (req) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
  }))
  app.use('/api', requireTrustedOrigin(config)) // CSRF defence for cookie auth
  // Subtitle uploads are the one JSON body that may be large (a film's subtitles are ~100 KB).
  const smallJson = express.json({ limit: '50kb' })
  const subtitleJson = express.json({ limit: '420kb' })
  app.use((req, res, next) => (/^\/api\/video-assets\/[^/]+\/subtitles\/?$/.test(req.path) ? subtitleJson : smallJson)(req, res, next))
  app.use(cookieParser())

  // Liveness: is the process up? (Render's health check.) Readiness: can it serve database routes?
  app.get('/api/health', (_req, res) => res.json({
    ok: true,
    tmdbConfigured: isTmdbConfigured(config),
    storageConfigured: storage.isConfigured(),
    database: isDbConfigured(config) ? dbState() : 'not_configured',
    uptimeSeconds: Math.round(process.uptime()),
  }))
  app.get('/api/health/ready', (_req, res) =>
    isDbReady() ? res.json({ ok: true, database: 'connected' }) : res.status(503).json({ ok: false, database: dbState() }))

  // TMDB proxy (unchanged since Phase 2).
  app.use('/api/movies', createMoviesRouter({ tmdb, config }))

  // Everything below needs MongoDB.
  app.use(['/api/auth', '/api/catalog', '/api/categories', '/api/video-assets', '/api/upload-logs', '/api/uploads', '/api/storage', '/api/available', '/api/playback', '/api/watchlist', '/api/history', '/api/reviews', '/api/recommendations', '/api/users', '/api/admin', '/api/watch-party'], requireDb, rejectRepeatedParams, authenticate(config))
  app.use('/api/auth', createAuthRouter({ config, mailer }))
  app.use('/api/catalog/movies', createCatalogRouter({ tmdb }))
  app.use('/api/categories', createCategoriesRouter())
  app.use('/api/video-assets', createVideoAssetsRouter({ storage }))
  app.use('/api/uploads', createUploadsRouter({ storage }))
  app.use('/api/storage', createStorageRouter({ storage }))
  app.use('/api/available', createAvailableRouter())
  app.use('/api/playback', createPlaybackRouter({ storage, config }))
  app.use('/api/upload-logs', createUploadLogsRouter())
  app.use('/api/watchlist', createWatchlistRouter({ tmdb }))
  app.use('/api/history', createHistoryRouter({ tmdb }))
  app.use('/api/reviews', createReviewsRouter({ tmdb }))
  app.use('/api/recommendations', createRecommendationsRouter({ tmdb, config }))
  app.use('/api/users', createUsersRouter({ config }))
  app.use('/api/watch-party', createWatchPartyRouter({ config }))
  app.use('/api/admin', createAdminRouter({ storage, tmdb }))

  app.use(notFound)
  app.use(errorHandler)
  return app
}
