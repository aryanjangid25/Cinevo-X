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
import { createWatchlistRouter } from './routes/watchlist.js'
import { createHistoryRouter } from './routes/history.js'
import { createReviewsRouter } from './routes/reviews.js'
import { createUsersRouter } from './routes/users.js'
import { createAuthRouter } from './routes/auth.js'
import { createMailer } from './services/mailer.js'
import { limiter } from './middleware/rateLimit.js'
import { requireTrustedOrigin } from './middleware/originCheck.js'
import { authenticate } from './middleware/auth.js'
import { requireDb } from './middleware/requireDb.js'
import { rejectRepeatedParams } from './validators/common.js'
import { errorHandler, notFound } from './middleware/errorHandler.js'

export function createApp(config = loadConfig(), { mailer = createMailer(config) } = {}) {
  const app = express()
  const tmdb = createTmdbClient(config)

  app.disable('x-powered-by')
  app.set('trust proxy', 1) // Render sits behind one proxy; needed for per-IP rate limiting
  app.use(helmet())
  app.use(cors({
    origin: config.clientOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true, // httpOnly auth cookie; safe because origins are an explicit allow-list
    maxAge: 86400,
  }))
  app.use('/api', limiter({ windowMs: 60_000, limit: config.rateLimitPerMinute }))
  // Writes get a tighter budget than reads (separate counter).
  app.use('/api', limiter({
    windowMs: 60_000,
    limit: config.writeRateLimitPerMinute,
    skip: (req) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
  }))
  app.use('/api', requireTrustedOrigin(config)) // CSRF defence for cookie auth
  app.use(express.json({ limit: '50kb' }))
  app.use(cookieParser())

  // Liveness: is the process up? (Render's health check.) Readiness: can it serve database routes?
  app.get('/api/health', (_req, res) => res.json({
    ok: true,
    tmdbConfigured: isTmdbConfigured(config),
    database: isDbConfigured(config) ? dbState() : 'not_configured',
    uptimeSeconds: Math.round(process.uptime()),
  }))
  app.get('/api/health/ready', (_req, res) =>
    isDbReady() ? res.json({ ok: true, database: 'connected' }) : res.status(503).json({ ok: false, database: dbState() }))

  // TMDB proxy (unchanged since Phase 2).
  app.use('/api/movies', createMoviesRouter({ tmdb, config }))

  // Everything below needs MongoDB.
  app.use(['/api/auth', '/api/catalog', '/api/categories', '/api/video-assets', '/api/upload-logs', '/api/watchlist', '/api/history', '/api/reviews', '/api/users'], requireDb, rejectRepeatedParams, authenticate(config))
  app.use('/api/auth', createAuthRouter({ config, mailer }))
  app.use('/api/catalog/movies', createCatalogRouter({ tmdb }))
  app.use('/api/categories', createCategoriesRouter())
  app.use('/api/video-assets', createVideoAssetsRouter())
  app.use('/api/upload-logs', createUploadLogsRouter())
  app.use('/api/watchlist', createWatchlistRouter({ tmdb }))
  app.use('/api/history', createHistoryRouter({ tmdb }))
  app.use('/api/reviews', createReviewsRouter({ tmdb }))
  app.use('/api/users', createUsersRouter({ config }))

  app.use(notFound)
  app.use(errorHandler)
  return app
}
