import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { resolveFfprobePath, runFfprobe } from '../src/media/ffprobe.js'
import { startRelay } from '../src/media/relay.js'

let hasFfmpeg = true
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }) } catch { hasFfmpeg = false }

describe('ffprobe loopback relay', () => {
  let origin
  let url
  before(async () => {
    const data = Buffer.from('0123456789')
    origin = createServer((req, res) => {
      const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '')
      if (!m) return res.writeHead(200, { 'content-length': data.length }).end(data)
      const [a, b] = [Number(m[1]), Number(m[2])]
      res.writeHead(206, { 'content-range': `bytes ${a}-${b}/${data.length}`, 'content-length': b - a + 1 }).end(data.subarray(a, b + 1))
    })
    await new Promise((r) => origin.listen(0, '127.0.0.1', r))
    url = `http://127.0.0.1:${origin.address().port}/file?signature=secret`
  })
  after(() => origin.close())

  it('passes through whole and ranged reads, and nothing else', async () => {
    const relay = await startRelay(url)
    try {
      assert.equal(await (await fetch(relay.url)).text(), '0123456789')
      const part = await fetch(relay.url, { headers: { Range: 'bytes=2-4' } })
      assert.equal(part.status, 206)
      assert.equal(part.headers.get('content-range'), 'bytes 2-4/10')
      assert.equal(await part.text(), '234')
      assert.equal((await fetch(new URL('/other', relay.url))).status, 404)
      assert.equal((await fetch(relay.url, { method: 'DELETE' })).status, 404)
      assert.ok(!relay.url.includes('secret'))
    } finally {
      await relay.close()
    }
    await assert.rejects(fetch(relay.url))
  })

  it('answers 502 when storage cannot be reached', async () => {
    const relay = await startRelay(url, { fetchImpl: async () => { throw new Error('offline') } })
    try {
      assert.equal((await fetch(relay.url)).status, 502)
    } finally {
      await relay.close()
    }
  })
})

describe('real ffprobe through the relay', { skip: hasFfmpeg ? false : 'ffmpeg is not installed' }, () => {
  it('reads a real WebM, seeking with range requests', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'relay-'))
    const file = join(dir, 'a.webm')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10', '-f', 'lavfi', '-i', 'sine', '-t', '2', '-c:v', 'libvpx', '-c:a', 'libopus', file])
    const data = readFileSync(file)
    const origin = createServer((req, res) => {
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
      const a = m ? Number(m[1]) : 0
      const b = m?.[2] ? Number(m[2]) : data.length - 1
      res.writeHead(m ? 206 : 200, { 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(m ? { 'content-range': `bytes ${a}-${b}/${data.length}` } : {}) }).end(data.subarray(a, b + 1))
    })
    await new Promise((r) => origin.listen(0, '127.0.0.1', r))
    const relay = await startRelay(`http://127.0.0.1:${origin.address().port}/a.webm`)
    try {
      const report = await runFfprobe(relay.url, { contentType: 'video/webm', ffprobePath: await resolveFfprobePath(), protocols: 'http,tcp' })
      assert.deepEqual(report.streams.map((s) => s.codec_name), ['vp8', 'opus'])
    } finally {
      await relay.close()
      origin.closeAllConnections()
      origin.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
