// Starts everything the browser end-to-end test needs, then keeps running:
//   - a real MongoDB database (E2E_MONGODB_URI), wiped at start
//   - a mini S3 server the real AWS SDK talks to, and a mock TMDB
//   - the real Express API on :5055, with signed or proxy playback delivery (E2E_DELIVERY)
//   - an admin, a viewer, and a real video uploaded through the real upload API
// Run from the repository root:  node server/test/e2e/harness.mjs   (then server/test/e2e/playback.e2e.py drives a browser against it)
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import mongoose from 'mongoose'
import { createApp } from '../../src/app.js'
import { loadConfig } from '../../src/config.js'
import { connectDb } from '../../src/db/connect.js'
import { Movie, User } from '../../src/models/index.js'
import { hashPassword, signSessionToken } from '../../src/services/auth.js'
import { ENV_ACCOUNT1 } from '../fakeS3.js'
import { startMiniS3 } from '../miniS3.js'
import { startMockTmdb } from '../mockTmdb.js'

const delivery = process.env.E2E_DELIVERY ?? 'signed'
const ttl = Number(process.env.E2E_TTL_SECONDS ?? 6) // the SHORT lifetime used by the expiry steps (the test sets 600 s for the other steps)
const uri = process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27555'
const PORT = 5055

const mock = await startMockTmdb({ port: 4010 })
const s3 = await startMiniS3({ bytesPerSecond: Number(process.env.E2E_BYTES_PER_SECOND ?? 800_000) }) // ~6.4 Mbit/s vs the video's 4 Mbit/s: enough headroom to play smoothly, too slow to download a whole movie in a moment
const cfg = loadConfig({
  TMDB_BASE_URL: mock.url, TMDB_READ_ACCESS_TOKEN: 'test-token', CLIENT_ORIGIN: 'http://localhost:5173,http://127.0.0.1:5173', MONGODB_URI: uri,
  MONGODB_DB_NAME: `cineverse_e2e_${delivery}`, JWT_SECRET: 'e2e-secret-'.repeat(4), BCRYPT_ROUNDS: '4', RATE_LIMIT_PER_MINUTE: '100000', WRITE_RATE_LIMIT_PER_MINUTE: '100000',
  ...ENV_ACCOUNT1, S3_ACCOUNT1_ENDPOINT: s3.endpoint, PLAYBACK_DELIVERY: delivery, STREAM_REQUESTS_PER_MINUTE: '100000',
})
cfg.storage.playbackTtlSeconds = 600 // the test switches to `ttl` (below the production minimum of 120 s) for the expiry steps
await connectDb(cfg)
await mongoose.connection.dropDatabase()
await connectDb(cfg)
createApp(cfg).listen(PORT)

const password = async (p) => hashPassword(p, cfg)
const [admin] = await User.create([
  { name: 'E2E Admin', email: 'admin@e2e.test', role: 'admin', passwordHash: await password('Admin12345') },
  { name: 'E2E Viewer', email: 'viewer@e2e.test', passwordHash: await password('Viewer12345') },
])
const auth = { authorization: `Bearer ${signSessionToken(admin, cfg)}`, 'content-type': 'application/json' }
const call = async (method, p, body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method, headers: auth, body: body && JSON.stringify(body) })
  const t = await r.text()
  if (!r.ok) throw new Error(`${method} ${p} -> ${r.status} ${t}`)
  return t ? JSON.parse(t) : null
}

// A real 40 s WebM (VP9 video + Opus audio, constant ~4 Mbit/s so it is big enough that the browser must keep fetching),
// with a visible frame counter and a tone, plus an SRT with cues at known times.
const dir = mkdtempSync(path.join(tmpdir(), 'cineverse-e2e-'))
const file = path.join(dir, 'feature.webm')
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=40', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=40',
  '-c:v', 'libvpx', '-b:v', '4M', '-minrate', '4M', '-maxrate', '4M', '-deadline', 'realtime', '-cpu-used', '8', '-g', '24', '-c:a', 'libopus', '-shortest', file])
const bytes = readFileSync(file)
const srt = '1\n00:00:01,000 --> 00:00:04,000\nHello from CineVerse.\n\n2\n00:00:10,000 --> 00:00:14,000\nSecond line of subtitles.\n'

async function addMovie(tmdbId, { publish }) {
  const movie = await call('POST', '/api/catalog/movies/import', { tmdbId })
  const started = await call('POST', '/api/uploads', { movie: movie.id, fileName: 'feature.webm', fileSize: bytes.length, accountId: 'account1' })
  const id = started.asset.id
  const signed = await call('POST', `/api/uploads/${id}/parts`, { partNumbers: [1] })
  const put = await fetch(signed.urls[0].url ?? signed.urls[0], { method: 'PUT', headers: signed.headers, body: bytes })
  if (!put.ok) throw new Error(`PUT to storage failed: ${put.status}`)
  await call('POST', `/api/uploads/${id}/complete`)
  if (publish) {
    const v = await call('POST', `/api/video-assets/${id}/verify`, {})
    if (!v.report.passed) throw new Error(`fixture failed verification: ${v.report.failures}`)
    await call('PATCH', `/api/video-assets/${id}`, { isActive: true })
    await call('PATCH', `/api/catalog/movies/${movie.id}/availability`, { status: 'available' })
    await call('POST', `/api/video-assets/${id}/subtitles`, { language: 'en', label: 'English', format: 'srt', content: srt })
  }
  return { movie, assetId: id }
}

const draft = await addMovie(1005, { publish: false }) // the admin-UI test verifies and publishes this one
const live = await addMovie(1006, { publish: true }) // the player tests watch this one
await Movie.updateOne({ tmdbId: 1005 }, { $set: { title: 'E2E Draft Feature' } })
await Movie.updateOne({ tmdbId: 1006 }, { $set: { title: 'E2E Live Feature' } })

// Tiny control server for the test script (it lives outside this process).
import http from 'node:http'
http.createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json')
  const ttlMatch = /^\/ttl\?s=(\d+)$/.exec(req.url) // the test lowers/raises the link lifetime between steps
  if (ttlMatch) { cfg.storage.playbackTtlSeconds = Number(ttlMatch[1]); return res.end(JSON.stringify({ ttl: cfg.storage.playbackTtlSeconds })) }
  if (req.url === '/s3log') return res.end(JSON.stringify(s3.log.filter((l) => l.method === 'GET' && l.range).slice(-200)))
  res.end(JSON.stringify({ delivery, ttl, draft: draft.movie.tmdbId, live: live.movie.tmdbId, bytes: bytes.length, srt }))
}).listen(4020)

console.log(`READY delivery=${delivery} ttl=${ttl}s video=${(bytes.length / 1e6).toFixed(1)}MB`)
