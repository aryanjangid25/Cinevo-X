// A tiny S3-compatible HTTP server (path-style) for tests. The REAL AWS SDK talks to it, so presigned URLs, HEAD,
// ranged GET and DELETE are exercised for real. It enforces link expiry and a "revoke everything signed before now"
// switch (to test expired playback links). It does NOT verify the SigV4 signature maths - S3 itself does that.
import http from 'node:http'

// `bytesPerSecond` (optional) slows object downloads, so a browser cannot pre-buffer a whole movie in a moment.
export function startMiniS3({ bytesPerSecond = 0 } = {}) {
  const objects = new Map() // `${bucket}/${key}` -> { body: Buffer, contentType }
  const log = []
  let revokedBefore = 0

  const expired = (q) => {
    const date = q.get('X-Amz-Date')
    const ttl = Number(q.get('X-Amz-Expires'))
    if (!date || !Number.isFinite(ttl)) return false
    const issued = Date.parse(date.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'))
    return Date.now() > issued + ttl * 1000 || issued < revokedBefore
  }
  const send = async (res, buf) => {
    if (!bytesPerSecond) return res.end(buf)
    const chunk = Math.max(1024, Math.floor(bytesPerSecond / 20))
    for (let o = 0; o < buf.length && !res.destroyed; o += chunk) {
      if (!res.write(buf.subarray(o, o + chunk))) await new Promise((r) => res.once('drain', r))
      await new Promise((r) => setTimeout(r, 50))
    }
    res.end()
  }
  const xml = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/xml' }); res.end(body) }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const q = url.searchParams
    const [, bucket, ...rest] = url.pathname.split('/')
    const key = decodeURIComponent(rest.join('/'))
    log.push({ method: req.method, bucket, key, range: req.headers.range ?? null, signed: q.has('X-Amz-Signature') })

    if (q.has('X-Amz-Signature') && expired(q)) return xml(res, 403, '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>')
    if (!q.has('X-Amz-Signature') && !req.headers.authorization) return xml(res, 403, '<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>')

    const id = `${bucket}/${key}`
    if (req.method === 'PUT') {
      const chunks = []
      req.on('data', (c) => chunks.push(c))
      req.on('end', () => { objects.set(id, { body: Buffer.concat(chunks), contentType: req.headers['content-type'] }); res.writeHead(200, { ETag: '"mini"' }).end() })
      return
    }
    if (req.method === 'DELETE') { objects.delete(id); return res.writeHead(204).end() }

    if (req.method === 'GET' && q.get('list-type') === '2') {
      const prefix = q.get('prefix') ?? ''
      const items = [...objects].filter(([k]) => k.startsWith(`${bucket}/${prefix}`)).map(([k, o]) => `<Contents><Key>${k.slice(bucket.length + 1)}</Key><Size>${o.body.length}</Size></Contents>`)
      return xml(res, 200, `<ListBucketResult><IsTruncated>false</IsTruncated>${items.join('')}</ListBucketResult>`)
    }

    const obj = objects.get(id)
    if (!obj) return xml(res, 404, '<Error><Code>NoSuchKey</Code></Error>')
    const size = obj.body.length
    const base = { 'Content-Type': q.get('response-content-type') || obj.contentType || 'binary/octet-stream', 'Accept-Ranges': 'bytes', ETag: '"mini"' }
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    if (!m) { res.writeHead(200, { ...base, 'Content-Length': size }); return req.method === 'HEAD' ? res.end() : send(res, obj.body) }
    let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1])
    const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
    if (start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end() }
    start = Math.min(start, end)
    res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 })
    if (req.method === 'HEAD') return res.end()
    send(res, obj.body.subarray(start, end + 1))
  })

  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    endpoint: `http://127.0.0.1:${server.address().port}`,
    objects, log,
    put: (bucket, key, body, contentType) => objects.set(`${bucket}/${key}`, { body, contentType }),
    // Every link issued so far stops working. S3 dates have one-second resolution, so this returns once the next
    // second has begun: links issued after it resolves are valid again.
    revokeSignedLinks: async () => {
      revokedBefore = Math.ceil((Date.now() + 1) / 1000) * 1000
      await new Promise((r) => setTimeout(r, revokedBefore - Date.now() + 30))
    },
    close: () => server.close(),
  })))
}
