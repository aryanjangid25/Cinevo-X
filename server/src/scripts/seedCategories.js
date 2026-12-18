// Syncs categories from TMDB's genre list. Safe to run repeatedly.   npm run seed:categories
import { isDbConfigured, isTmdbConfigured, loadConfig } from '../config.js'
import { connectDb, disconnectDb } from '../db/connect.js'
import { Category } from '../models/index.js'
import { createTmdbClient } from '../tmdb/client.js'
import { slugify } from '../utils/text.js'

const config = loadConfig()
if (!isDbConfigured(config) || !isTmdbConfigured(config)) {
  console.error('Set MONGODB_URI and a TMDB credential in server/.env first.')
  process.exit(1)
}

try {
  await connectDb(config)
  const { genres } = await createTmdbClient(config).get('/genre/movie/list')
  for (const [i, g] of genres.entries()) {
    await Category.updateOne(
      { tmdbGenreId: g.id },
      { $set: { name: g.name }, $setOnInsert: { slug: slugify(g.name), sortOrder: i } },
      { upsert: true },
    )
  }
  console.log(`Synced ${genres.length} categories from TMDB.`)
} catch (err) {
  console.error('Seeding failed:', err.message)
  process.exitCode = 1
} finally {
  await disconnectDb()
}
