import { spawn } from 'node:child_process'
import { HttpError } from '../utils/httpError.js'

// Signed URLs are credentials. ffprobe prints the input URL in its error messages, so anything that looks
// like a URL is masked before a message can reach a log line, a database field or an API response.
export const maskUrls = (text) => String(text ?? '').replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[url]')

export class ProbeError extends Error {
  constructor(message, { code = 'unreadable' } = {}) {
    super(maskUrls(message))
    this.name = 'ProbeError'
    this.code = code // 'unreadable' | 'timeout'
  }
}

let cachedPath
// Where to find ffprobe: FFPROBE_PATH, else the binary bundled by @ffprobe-installer/ffprobe, else the system PATH.
export async function resolveFfprobePath(env = process.env) {
  if (env.FFPROBE_PATH) return env.FFPROBE_PATH
  if (cachedPath) return cachedPath
  try {
    const mod = await import('@ffprobe-installer/ffprobe')
    cachedPath = mod.default?.path || mod.path
  } catch { /* optional dependency not installed on this platform */ }
  return cachedPath || 'ffprobe'
}

// The demuxer is forced from the declared container instead of being guessed from the bytes, and only network
// protocols are allowed. Together this stops a hostile file that pretends to be a playlist from making ffprobe
// read local files or call other servers.
export const DEMUXERS = {
  'video/mp4': 'mov,mp4,m4a,3gp,3g2,mj2',
  'video/quicktime': 'mov,mp4,m4a,3gp,3g2,mj2',
  'video/webm': 'matroska,webm',
  'video/x-matroska': 'matroska,webm',
}

// Runs ffprobe on an https/http URL and returns its parsed JSON. Reads only what it needs through range requests.
export function runFfprobe(url, { contentType, ffprobePath, timeoutMs = 60_000, maxOutputBytes = 4 * 1024 * 1024, protocols = 'http,https,tcp,tls,crypto' } = {}) {
  const demuxer = DEMUXERS[contentType]
  const args = [
    '-v', 'error',
    '-protocol_whitelist', protocols,
    ...(demuxer ? ['-f', demuxer] : []),
    '-rw_timeout', String(Math.floor((timeoutMs * 1000) / 2)), // microseconds, per network read
    '-probesize', '10000000',
    '-analyzeduration', '10000000',
    '-print_format', 'json', '-show_format', '-show_streams',
    '-i', url,
  ]
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(ffprobePath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }) // no shell: args are never parsed
    } catch (err) { return reject(err) }

    let stdout = ''
    let stderr = ''
    let settled = false
    const done = (fn, value) => { if (!settled) { settled = true; clearTimeout(timer); fn(value) } }
    const timer = setTimeout(() => { child.kill('SIGKILL'); done(reject, new ProbeError('The file could not be read in time.', { code: 'timeout' })) }, timeoutMs)

    child.stdout.on('data', (d) => {
      stdout += d
      if (stdout.length > maxOutputBytes) { child.kill('SIGKILL'); done(reject, new ProbeError('The media report was unexpectedly large.')) }
    })
    child.stderr.on('data', (d) => { if (stderr.length < 4000) stderr += d })
    child.on('error', (err) => {
      if (err.code === 'ENOENT') done(reject, new HttpError(503, 'ffprobe is not installed on the server, so videos cannot be verified. Run "npm install" in server/ or set FFPROBE_PATH.'))
      else done(reject, err)
    })
    child.on('close', (code, signal) => {
      if (code !== 0) {
        const reason = stderr.split('\n').map((l) => l.trim()).find(Boolean) || (signal ? `ffprobe was stopped by the system (${signal}) before it finished.` : `ffprobe exited with code ${code}`)
        return done(reject, new ProbeError(reason, { code: /timed out/i.test(reason) ? 'timeout' : 'unreadable' }))
      }
      try { done(resolve, JSON.parse(stdout)) } catch { done(reject, new ProbeError('ffprobe returned an unreadable report.')) }
    })
  })
}
