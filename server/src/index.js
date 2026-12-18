import { isDbConfigured, isTmdbConfigured, loadConfig } from './config.js'
import { connectDb, disconnectDb } from './db/connect.js'
import { createApp } from './app.js'

let config
try {
  config = loadConfig()
} catch (err) {
  console.error(`✗ Invalid configuration: ${err.message}`)
  process.exit(1)
}

if (!isTmdbConfigured(config)) {
  console.warn('⚠ TMDB credentials are missing. Set TMDB_READ_ACCESS_TOKEN (or TMDB_API_KEY) in server/.env. Movie routes will return 503 until then.')
}

if (isDbConfigured(config)) {
  try {
    await connectDb(config)
    console.log('✓ Connected to MongoDB')
  } catch (err) {
    // Fail fast so the host (Render) reports a bad deploy instead of serving a half-working API.
    console.error(`✗ Could not connect to MongoDB (${err.name}: ${err.message}). Check MONGODB_URI and Atlas Network Access.`)
    process.exit(1)
  }
} else if (config.isProduction) {
  console.error('✗ MONGODB_URI is required in production.')
  process.exit(1)
} else {
  console.warn('⚠ MONGODB_URI is not set. Database routes will return 503 until you add it to server/.env.')
}

if (config.auth.jwtSecretIsEphemeral) console.warn('⚠ JWT_SECRET is not set: using a random secret, so every restart signs everyone out. Set JWT_SECRET in server/.env.')

const server = createApp(config).listen(config.port, () => {
  console.log(`CineVerse API listening on http://localhost:${config.port}`)
})

const shutdown = (signal) => {
  console.log(`${signal} received, shutting down`)
  server.close(async () => {
    await disconnectDb()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 10_000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
