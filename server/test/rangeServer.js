// Serves files over HTTP with Range support, the way S3 does, so ffprobe can be pointed at a real URL.
import http from 'node:http'
import { createReadStream, statSync } from 'node:fs'

export function startRangeServer(files) {
  const hits = []
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.slice(1).split('?')[0])
    const file = files[name]
    if (!file) { res.writeHead(404).end(); return }
    const size = statSync(file).size
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
    hits.push({ name, range: req.headers.range ?? null })
    if (!m) { res.writeHead(200, { 'Content-Length': size, 'Accept-Ranges': 'bytes' }); createReadStream(file).pipe(res); return }
    const start = Number(m[1])
    const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' })
    createReadStream(file, { start, end }).pipe(res)
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: (name) => `http://127.0.0.1:${server.address().port}/${encodeURIComponent(name)}`,
    hits,
    close: () => server.close(),
  })))
}
