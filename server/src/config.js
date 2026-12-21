import 'dotenv/config'
import { randomBytes } from 'node:crypto'
import { loadStorageConfig } from './storage/config.js'

const list = (value, fallback) =>
  (value ?? fallback).split(',').map((s) => s.trim()).filter(Boolean)

const SAME_SITE = ['lax', 'strict', 'none']
const intOr = (value, fallback, { min = 1 } = {}) => {
  const n = Number(value)
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback
}

// How many reverse proxies sit in front of the API (Render = 1). X-Forwarded-For is only believed that far in;
// believing it when there is no proxy lets any client invent an address per request and dodge every per-IP rate limit
// (including the login brute-force limit). So: production trusts exactly one hop unless told otherwise, development none.
function trustProxyHops(value, isProduction) {
  const text = (value ?? '').trim().toLowerCase()
  if (text === '') return isProduction ? 1 : 0
  if (text === 'false') return 0
  if (!/^[0-5]$/.test(text)) throw new Error('TRUST_PROXY must be the number of proxies in front of the API (0-5), e.g. 1 on Render.')
  return Number(text)
}

// Read lazily so tests can change process.env before calling createApp().
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development'
  const clientOrigins = list(env.CLIENT_ORIGIN, 'http://localhost:5173,http://127.0.0.1:5173')
  if (clientOrigins.includes('*')) {
    throw new Error('CLIENT_ORIGIN must list explicit origins; "*" is not allowed (credentials are enabled).')
  }

  // --- Authentication ---
  const jwtFromEnv = (env.JWT_SECRET || '').trim()
  if (nodeEnv === 'production' && jwtFromEnv.length < 32) {
    throw new Error('JWT_SECRET is required in production and must be at least 32 characters. Generate one with: node -e \"console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))\"')
  }
  const bcryptRounds = intOr(env.BCRYPT_ROUNDS, 12, { min: 4 })
  if (nodeEnv === 'production' && bcryptRounds < 10) {
    throw new Error('BCRYPT_ROUNDS must be at least 10 in production (4-9 is only for fast tests). The default is 12.')
  }
  const sameSite = (env.COOKIE_SAMESITE || (nodeEnv === 'production' ? 'none' : 'lax')).toLowerCase()
  if (!SAME_SITE.includes(sameSite)) throw new Error(`COOKIE_SAMESITE must be one of: ${SAME_SITE.join(', ')}.`)

  return {
    port: Number(env.PORT) || 5000,
    nodeEnv,
    isProduction: nodeEnv === 'production',
    trustProxy: trustProxyHops(env.TRUST_PROXY, nodeEnv === 'production'),
    logClientIp: env.LOG_CLIENT_IP === 'true',
    // Comma separated list of browser origins allowed to call this API.
    clientOrigins,
    mongo: {
      uri: env.MONGODB_URI || '',
      dbName: env.MONGODB_DB_NAME || undefined,
      serverSelectionTimeoutMs: Number(env.MONGODB_TIMEOUT_MS) || 10_000,
    },
    tmdb: {
      baseUrl: (env.TMDB_BASE_URL || 'https://api.themoviedb.org/3').replace(/\/$/, ''),
      // Preferred: the "API Read Access Token" (v4 auth, sent as a Bearer header).
      readToken: env.TMDB_READ_ACCESS_TOKEN || '',
      // Alternative: the classic v3 API key (sent as ?api_key=).
      apiKey: env.TMDB_API_KEY || '',
      language: env.TMDB_LANGUAGE || 'en-US',
      region: env.TMDB_REGION || '',
      timeoutMs: Number(env.TMDB_TIMEOUT_MS) || 10_000,
      cacheTtlMs: (Number(env.TMDB_CACHE_TTL_SECONDS) || 300) * 1000,
    },
    // AWS S3 video storage (Phase 6): up to two independent accounts; see docs/AWS_SETUP.md.
    storage: loadStorageConfig(env),
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE) || 120,
    // Per IP, for /api/stream (range requests while seeking). Separate from the general limit.
    streamRequestsPerMinute: Number(env.STREAM_REQUESTS_PER_MINUTE) || 600,
    // Stricter per-IP limit for POST/PUT/PATCH/DELETE.
    writeRateLimitPerMinute: Number(env.WRITE_RATE_LIMIT_PER_MINUTE) || 60,
    auth: {
      // Without JWT_SECRET (development only) a random secret is generated, so sessions end on restart.
      jwtSecret: jwtFromEnv || randomBytes(48).toString('hex'),
      jwtSecretIsEphemeral: !jwtFromEnv,
      sessionDays: intOr(env.SESSION_DAYS, 7),
      cookieName: 'cv_token',
      cookieSameSite: sameSite,
      // Browsers reject SameSite=None cookies that are not Secure, so None implies Secure.
      cookieSecure: nodeEnv === 'production' || sameSite === 'none' || env.COOKIE_SECURE === 'true',
      bcryptRounds,
      resetTokenMinutes: intOr(env.RESET_TOKEN_MINUTES, 30),
      // Per IP. Login counts failed attempts only.
      loginAttemptsPer15Min: intOr(env.LOGIN_ATTEMPTS_PER_15_MIN, 10),
      registrationsPerHour: intOr(env.REGISTRATIONS_PER_HOUR, 10),
      resetRequestsPerHour: intOr(env.RESET_REQUESTS_PER_HOUR, 5),
    },
    // Public URL of the frontend; used in password-reset links. Defaults to the first allowed origin.
    appUrl: (env.APP_URL || clientOrigins[0]).replace(/\/$/, ''),
    mail: {
      host: env.SMTP_HOST || '',
      port: intOr(env.SMTP_PORT, 587),
      secure: env.SMTP_SECURE === 'true',
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.MAIL_FROM || 'CineVerse <no-reply@cineverse.local>',
    },
  }
}

export const isTmdbConfigured = (config) => Boolean(config.tmdb.readToken || config.tmdb.apiKey)
export const isDbConfigured = (config) => Boolean(config.mongo.uri)
