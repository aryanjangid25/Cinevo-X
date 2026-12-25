// A one-file, loopback-only relay: Node fetches the object from storage and ffprobe reads it from 127.0.0.1.
// ffprobe then needs no DNS or TLS of its own, which is where small statically linked builds tend to crash.
// Only the given URL can be read, only through an unguessable path, and only until close() is called.
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const PASS = ['content-type', 'content-length', 'content-range', 'accept-ranges']

export async function startRelay(targetUrl, { fetchImpl = fetch, headers } = {}) {
  const path = `/${randomBytes(24).toString('hex')}`
  const server = createServer(async (req, res) => {
    if (req.url !== path || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end()
    const abort = new AbortController()
    res.on('close', () => abort.abort()) // ffprobe seeks by dropping the connection: stop downloading too
    try {
      const upstream = await fetchImpl(targetUrl, {
        method: req.method,
        headers: { ...headers, ...(req.headers.range ? { Range: req.headers.range } : {}) },
        // fetch drops Authorization on a cross-origin redirect, so following one cannot leak it.
        redirect: headers ? 'follow' : 'error',
        signal: abort.signal,
      })
      res.writeHead(upstream.status, Object.fromEntries(PASS.filter((h) => upstream.headers.has(h)).map((h) => [h, upstream.headers.get(h)])))
      if (!upstream.body) return res.end()
      await pipeline(Readable.fromWeb(upstream.body), res)
    } catch {
      if (!res.headersSent) res.writeHead(502).end()
      else res.destroy()
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}${path}`,
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections() }),
  }
}
