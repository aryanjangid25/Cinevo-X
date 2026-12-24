// Verification rules (pure) + real ffprobe runs on real ffmpeg-generated files + range / token / subtitle helpers.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { displaySize, evaluateMedia, qualityFor, qualityRank } from '../src/media/evaluate.js'
import { maskUrls, resolveFfprobePath, runFfprobe } from '../src/media/ffprobe.js'
import { inspectMp4Layout } from '../src/media/mp4Layout.js'
import { parseRange, signStreamToken, verifyStreamToken } from '../src/services/playback.js'
import { toWebVtt } from '../src/services/subtitles.js'
import { loadStorageConfig } from '../src/storage/config.js'
import { createStorage } from '../src/storage/index.js'
import { ENV_ACCOUNT1 } from './fakeS3.js'
import { hasFfmpeg, makeFixtures } from './fixtures.js'
import { startRangeServer } from './rangeServer.js'

const probeJson = ({ v = { codec_name: 'h264', width: 1920, height: 1080, pix_fmt: 'yuv420p' }, a = { codec_name: 'aac' }, duration = 7200 } = {}) => ({
  format: { duration: String(duration), bit_rate: '5000000' },
  streams: [v && { codec_type: 'video', ...v }, a && { codec_type: 'audio', ...a }].filter(Boolean),
})
const evalMp4 = (probe, extra = {}) => evaluateMedia({ probe, contentType: 'video/mp4', ...extra })

describe('quality labels', () => {
  it('maps resolutions to tiers, using width for widescreen films', () => {
    const q = (width, height) => qualityFor({ width, height })
    assert.equal(q(3840, 2160), '2160p')
    assert.equal(q(3840, 1600), '2160p') // 4K scope
    assert.equal(q(2560, 1440), '1440p')
    assert.equal(q(1920, 1080), '1080p')
    assert.equal(q(1920, 800), '1080p') // 2.39:1 film: height alone would say 720p
    assert.equal(q(1280, 720), '720p')
    assert.equal(q(1280, 536), '720p')
    assert.equal(q(854, 480), '480p')
    assert.equal(q(720, 480), '480p')
    assert.equal(q(640, 360), '360p')
    assert.equal(q(320, 180), null)
  })
  it('honours non-square pixels and sideways phone video', () => {
    assert.deepEqual(displaySize({ width: 1440, height: 1080, sample_aspect_ratio: '4:3' }), { width: 1920, height: 1080 })
    assert.deepEqual(displaySize({ width: 1080, height: 1920, side_data_list: [{ rotation: -90 }] }), { width: 1920, height: 1080 })
    assert.equal(qualityFor(displaySize({ width: 1080, height: 1920, tags: { rotate: '90' } })), '1080p')
  })
  it('ranks qualities so the best video is chosen', () => {
    assert.ok(qualityRank('1080p') > qualityRank('720p'))
    assert.ok(qualityRank('720p') > qualityRank('unknown'))
  })
})

describe('evaluation rules', () => {
  it('accepts H.264 + AAC in MP4 and reports every fact', () => {
    const r = evalMp4(probeJson())
    assert.equal(r.passed, true)
    assert.equal(r.quality, '1080p')
    assert.equal(r.durationSeconds, 7200)
    assert.equal(r.hasAudio, true)
    assert.deepEqual(r.media, { container: 'MP4', videoCodec: 'h264', audioCodec: 'aac', bitRate: 5000000, fastStart: null })
    for (const c of ['format', 'duration', 'resolution', 'audio', 'playback']) assert.equal(r.checks[c].ok, true, c)
  })
  it('accepts VP9 + Opus in WebM, rejects H.264 in WebM', () => {
    const webm = (v, a) => evaluateMedia({ probe: probeJson({ v: { width: 1280, height: 720, ...v }, a }), contentType: 'video/webm' })
    assert.equal(webm({ codec_name: 'vp9' }, { codec_name: 'opus' }).passed, true)
    assert.equal(webm({ codec_name: 'h264', pix_fmt: 'yuv420p' }, { codec_name: 'opus' }).passed, false)
  })
  it('rejects codecs browsers cannot play, with a fix', () => {
    const hevc = evalMp4(probeJson({ v: { codec_name: 'hevc', width: 1920, height: 1080 } }))
    assert.equal(hevc.passed, false)
    assert.match(hevc.failures[0], /HEVC \(H\.265\).*Convert it to MP4/)
    assert.match(evalMp4(probeJson({ a: { codec_name: 'ac3' } })).failures[0], /AC-3/)
    assert.match(evalMp4(probeJson({ v: { codec_name: 'h264', width: 1920, height: 1080, pix_fmt: 'yuv420p10le' } })).failures[0], /yuv420p10le/)
  })
  it('accepts MKV with browser codecs (with a warning) and rejects others, files with no video, and unreadable durations', () => {
    const mkv = evaluateMedia({ probe: probeJson(), contentType: 'video/x-matroska' })
    assert.equal(mkv.passed, true)
    assert.match(mkv.warnings.join(' '), /Safari/)
    assert.match(evaluateMedia({ probe: probeJson({ a: { codec_name: 'ac3' } }), contentType: 'video/x-matroska' }).failures[0], /AC-3/)
    assert.match(evalMp4(probeJson({ v: null })).failures[0], /no video stream/)
    assert.match(evalMp4(probeJson({ duration: 'N/A' })).failures.join(' '), /no readable duration/)
    assert.match(evalMp4(probeJson({ duration: 90_000 })).failures.join(' '), /longer than 24 hours/)
  })
  it('ignores cover art when looking for the video stream', () => {
    const probe = probeJson()
    probe.streams.unshift({ codec_type: 'video', codec_name: 'mjpeg', width: 600, height: 600, disposition: { attached_pic: 1 } })
    const r = evalMp4(probe)
    assert.equal(r.passed, true)
    assert.equal(r.quality, '1080p')
  })
  it('requires audio unless explicitly allowed', () => {
    const silent = probeJson({ a: null })
    assert.equal(evalMp4(silent).passed, false)
    assert.match(evalMp4(silent).failures[0], /allow no audio/)
    const ok = evalMp4(silent, { allowNoAudio: true })
    assert.equal(ok.passed, true)
    assert.equal(ok.hasAudio, false)
    assert.match(ok.warnings[0], /no audio track/)
  })
  it('fails pictures below 360p, and when range requests or CloudFront delivery do not work', () => {
    assert.match(evalMp4(probeJson({ v: { codec_name: 'h264', width: 320, height: 180, pix_fmt: 'yuv420p' } })).failures[0], /smaller than 360p/)
    assert.match(evalMp4(probeJson(), { rangeRequests: false }).failures[0], /range requests/)
    const cf = evalMp4(probeJson(), { delivery: { ok: false, message: 'CloudFront could not deliver this file (HTTP 403).' } })
    assert.equal(cf.passed, false)
    assert.equal(cf.checks.delivery.ok, false)
  })
  it('warns (but still passes) for slow-start MP4s, MOV files and a runtime mismatch', () => {
    const slow = evalMp4(probeJson(), { layout: { fastStart: false }, movieRuntimeMinutes: 60 })
    assert.equal(slow.passed, true)
    assert.equal(slow.warnings.length, 2)
    assert.match(slow.warnings.join(' '), /faststart/)
    assert.match(slow.warnings.join(' '), /listed as 60 min/)
    const mov = evaluateMedia({ probe: probeJson(), contentType: 'video/quicktime' })
    assert.equal(mov.passed, true)
    assert.match(mov.warnings[0], /MOV/)
  })
})

describe('streaming helpers', () => {
  it('parses HTTP Range headers (RFC 9110)', () => {
    assert.equal(parseRange(undefined, 1000), null)
    assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 })
    assert.deepEqual(parseRange('bytes=500-', 1000), { start: 500, end: 999 })
    assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 })
    assert.deepEqual(parseRange('bytes=-5000', 1000), { start: 0, end: 999 }) // suffix longer than the file
    assert.deepEqual(parseRange('bytes=900-5000', 1000), { start: 900, end: 999 }) // end is clamped
    assert.equal(parseRange('bytes=1000-', 1000), 'unsatisfiable')
    assert.equal(parseRange('bytes=50-10', 1000), 'unsatisfiable')
    assert.equal(parseRange('bytes=-0', 1000), 'unsatisfiable')
    assert.equal(parseRange('bytes=0-1,5-6', 1000), null) // multi-range: ignored, whole file sent
    assert.equal(parseRange('items=0-5', 1000), null)
    assert.equal(parseRange('bytes=abc', 1000), null)
    assert.equal(parseRange('bytes=99999999999999999999-', 1000), 'unsatisfiable')
  })

  it('stream tokens are bound to one video and one person, expire, and are not session tokens', async () => {
    const { default: jwt } = await import('jsonwebtoken')
    const config = { auth: { jwtSecret: 'x'.repeat(40) } }
    const token = signStreamToken({ assetId: 'abc', userId: 'u1' }, config, 60)
    const payload = verifyStreamToken(token, config)
    assert.equal(payload.aid, 'abc')
    assert.equal(payload.sub, 'u1')
    assert.throws(() => verifyStreamToken(token, { auth: { jwtSecret: 'y'.repeat(40) } }), /invalid signature/)
    assert.throws(() => verifyStreamToken(signStreamToken({ assetId: 'a', userId: 'u' }, config, -5), config), (e) => e.name === 'TokenExpiredError')
    // A session token (different audience) must not stream; a stream token must not look like a session.
    const session = jwt.sign({ tv: 0 }, config.auth.jwtSecret, { algorithm: 'HS256', issuer: 'cineverse', subject: 'u1' })
    assert.throws(() => verifyStreamToken(session, config), /audience/)
  })

  it('converts SRT to WebVTT and validates subtitle files', () => {
    const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\nHello there.\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nBye.\r\n'
    const vtt = toWebVtt(srt, 'srt')
    assert.ok(vtt.startsWith('WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500\nHello there.'))
    assert.ok(!vtt.includes(','))
    assert.equal(toWebVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nHi', 'vtt').startsWith('WEBVTT'), true)
    assert.throws(() => toWebVtt('just words', 'srt'), /No subtitle cues/)
    assert.throws(() => toWebVtt('1\n00:00:01,000 --> 00:00:02,000\nx', 'vtt'), /WEBVTT/)
    assert.throws(() => toWebVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nHi', 'srt'), /WebVTT file/)
    assert.throws(() => toWebVtt('', 'srt'), /empty/)
    assert.throws(() => toWebVtt(`WEBVTT\n\n00:01.000 --> 00:02.000\n${'x'.repeat(400_000)}`, 'vtt'), /at most 300 KB/)
  })

  it('masks URLs (signed links are credentials) in error text', () => {
    assert.equal(maskUrls('Server returned 403: https://b.s3.amazonaws.com/k?X-Amz-Signature=abc123 failed'), 'Server returned 403: [url] failed')
    assert.equal(maskUrls('http://127.0.0.1:9/x?y=1: Connection refused'), '[url] Connection refused')
  })
})

describe('signed playback links (storage layer)', () => {
  const account = { ...ENV_ACCOUNT1, S3_PLAYBACK_NOTE: 'x' }
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
  const withCf = { ...account, S3_ACCOUNT1_CLOUDFRONT_DOMAIN: 'd111111abcdef8.cloudfront.net', S3_ACCOUNT1_CLOUDFRONT_KEY_PAIR_ID: 'KTESTKEY', S3_ACCOUNT1_CLOUDFRONT_PRIVATE_KEY: privateKey.replaceAll('\n', '\\n') }

  it('presigns a temporary S3 GET (no secret in the link, expiry set, inline, not cached)', async () => {
    const storage = createStorage(loadStorageConfig({ ...account, PLAYBACK_URL_TTL_SECONDS: '600' }))
    const { url, expiresAt } = await storage.presignGet('account1', { key: 'movies/603/id/My Movie.mp4', contentType: 'video/mp4' })
    const u = new URL(url)
    assert.equal(u.hostname, 'cineverse-videos-one.s3.ap-south-1.amazonaws.com')
    assert.equal(decodeURIComponent(u.pathname), '/movies/603/id/My Movie.mp4')
    assert.equal(u.searchParams.get('X-Amz-Expires'), '600')
    assert.ok(u.searchParams.get('X-Amz-Signature'))
    assert.equal(u.searchParams.get('response-content-type'), 'video/mp4')
    assert.equal(u.searchParams.get('response-content-disposition'), 'inline')
    assert.ok(!url.includes('secret-one-DO-NOT-LEAK'))
    assert.ok(Math.abs(new Date(expiresAt) - (Date.now() + 600_000)) < 5000)
  })

  it('signs CloudFront URLs that verify against the public key, and only for configured accounts', () => {
    const storage = createStorage(loadStorageConfig(withCf))
    assert.equal(storage.hasCloudFront('account1'), true)
    const { url, expiresAt } = storage.signCloudFront('account1', { key: 'movies/603/id/a b.mp4', ttlSeconds: 300 })
    const u = new URL(url)
    assert.equal(u.hostname, 'd111111abcdef8.cloudfront.net')
    assert.equal(u.pathname, '/movies/603/id/a%20b.mp4')
    assert.equal(u.searchParams.get('Key-Pair-Id'), 'KTESTKEY')
    const expires = Number(u.searchParams.get('Expires'))
    assert.ok(Math.abs(expires - new Date(expiresAt).getTime() / 1000) <= 1) // the signer rounds to whole seconds
    // Re-create the canned policy CloudFront checks and verify the RSA-SHA1 signature with the public key.
    const policy = JSON.stringify({ Statement: [{ Resource: `https://d111111abcdef8.cloudfront.net/movies/603/id/a%20b.mp4`, Condition: { DateLessThan: { 'AWS:EpochTime': expires } } }] })
    const sig = Buffer.from(u.searchParams.get('Signature').replaceAll('-', '+').replaceAll('_', '=').replaceAll('~', '/'), 'base64')
    return import('node:crypto').then(({ createVerify }) => assert.equal(createVerify('RSA-SHA1').update(policy).verify(publicKey, sig), true))
  })

  it('refuses CloudFront signing when it is not configured, and ignores a half-configured CloudFront', () => {
    const none = createStorage(loadStorageConfig(account))
    assert.equal(none.hasCloudFront('account1'), false)
    assert.throws(() => none.signCloudFront('account1', { key: 'k' }), /not configured/)
    const half = loadStorageConfig({ ...account, S3_ACCOUNT1_CLOUDFRONT_DOMAIN: 'd1.cloudfront.net' })
    assert.equal(half.accounts[0].status, 'ready', 'uploads keep working')
    assert.equal(half.accounts[0].cloudfront.status, 'misconfigured')
    assert.equal(createStorage(half).hasCloudFront('account1'), false)
    assert.throws(() => loadStorageConfig({ ...account, PLAYBACK_DELIVERY: 'p2p' }), /PLAYBACK_DELIVERY/)
  })

  it('never exposes the CloudFront private key through the public account view', () => {
    const storage = createStorage(loadStorageConfig(withCf))
    assert.ok(!JSON.stringify(storage.publicAccounts()).includes('PRIVATE KEY'))
    assert.equal(storage.publicAccounts()[0].cloudfront.status, 'ready')
  })
})

describe('real ffprobe on real media', { skip: hasFfmpeg ? false : 'ffmpeg is not installed' }, () => {
  let fixtures, server, ffprobePath
  const CT = (name) => (name.endsWith('.webm') ? 'video/webm' : name.endsWith('.mkv') ? 'video/x-matroska' : 'video/mp4')
  const run = async (name, extra = {}) => {
    const probe = await runFfprobe(server.url(name), { contentType: CT(name), ffprobePath, ...extra })
    return evaluateMedia({ probe, contentType: CT(name), ...extra })
  }
  const need = (name) => { if (!fixtures.files[name]) throw new Error(`fixture ${name} could not be generated`) }

  before(async () => {
    fixtures = makeFixtures()
    server = await startRangeServer(fixtures.files)
    ffprobePath = await resolveFfprobePath()
  })
  after(() => server?.close())

  it('verifies an H.264/AAC MP4 and reads the true properties', async () => {
    need('h264-aac-faststart.mp4')
    const r = await run('h264-aac-faststart.mp4')
    assert.equal(r.passed, true, r.failures.join('; '))
    assert.equal(r.quality, '360p')
    assert.deepEqual(r.resolution, { width: 640, height: 360 })
    assert.ok(Math.abs(r.durationSeconds - 3) < 0.3)
    assert.equal(r.hasAudio, true)
    assert.equal(r.media.videoCodec, 'h264')
    assert.equal(r.media.audioCodec, 'aac')
  })
  it('verifies VP9/Opus WebM', async () => {
    need('vp9-opus.webm')
    const r = await run('vp9-opus.webm')
    assert.equal(r.passed, true, r.failures.join('; '))
    assert.equal(r.media.container, 'WebM')
  })
  it('labels 1920x800 widescreen as 1080p and 1280x720 as 720p', async () => {
    need('widescreen-1080.mp4'); need('hd-720.mp4')
    assert.equal((await run('widescreen-1080.mp4')).quality, '1080p')
    assert.equal((await run('hd-720.mp4')).quality, '720p')
  })
  it('fails files with no audio, unsupported audio, unsupported video, 10-bit video and too-small pictures', async () => {
    for (const [name, pattern] of [
      ['no-audio.mp4', /No audio track/],
      ['ac3-audio.mp4', /AC-3/],
      ['mpeg4-video.mp4', /MPEG-4 Part 2/],
      ['h264-10bit.mp4', /yuv420p10le/],
      ['tiny.mp4', /smaller than 360p/],
    ]) {
      if (!fixtures.files[name]) continue
      const r = await run(name)
      assert.equal(r.passed, false, name)
      assert.match(r.failures.join(' '), pattern, name)
    }
    assert.equal((await run('no-audio.mp4', { allowNoAudio: true })).passed, true)
    if (fixtures.files['h264-aac.mkv']) assert.equal((await run('h264-aac.mkv')).passed, true)
  })
  it('fails files that are not really videos, with a readable message and no URL in it', async () => {
    await assert.rejects(run('not-a-video.mp4'), (err) => err.name === 'ProbeError' && !/http/.test(err.message))
  })
  it('does not follow a fake playlist to a local file, nor open file: inputs', async () => {
    await assert.rejects(run('playlist.mp4'), /ProbeError|Invalid data|unreadable|moov|not found/i)
    await assert.rejects(runFfprobe('file:///etc/hostname', { contentType: 'video/mp4', ffprobePath }), (e) => e.name === 'ProbeError')
  })
  it('detects fast-start vs slow-start MP4 layout through range requests', async () => {
    need('h264-aac-faststart.mp4'); need('h264-aac-slowstart.mp4')
    const layout = async (name) => {
      const { statSync } = await import('node:fs')
      const size = statSync(fixtures.files[name]).size
      const read = async (a, b) => Buffer.from(await (await fetch(server.url(name), { headers: { Range: `bytes=${a}-${b}` } })).arrayBuffer())
      return inspectMp4Layout(read, size)
    }
    assert.deepEqual(await layout('h264-aac-faststart.mp4'), { fastStart: true })
    assert.deepEqual(await layout('h264-aac-slowstart.mp4'), { fastStart: false })
    assert.deepEqual(await layout('not-a-video.mp4'), { fastStart: null })
  })
  it('times out instead of hanging on a stalled source', async () => {
    const net = await import('node:net')
    const stall = net.createServer(() => {}) // accepts the connection, never answers
    await new Promise((r) => stall.listen(0, '127.0.0.1', r))
    await assert.rejects(runFfprobe(`http://127.0.0.1:${stall.address().port}/x.mp4`, { contentType: 'video/mp4', ffprobePath, timeoutMs: 1500 }), (e) => e.name === 'ProbeError' && e.code === 'timeout')
    stall.close()
  })
})
