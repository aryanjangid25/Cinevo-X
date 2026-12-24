import { VIDEO_QUALITIES } from '../models/VideoAsset.js'

// Turns an ffprobe report into a verdict. Pure (no I/O), so every rule is unit tested.
//
// Playable in mainstream browsers means: a container browsers open natively, with codecs they decode, in a
// pixel format they support. Anything else is reported with a concrete fix instead of being published and
// failing on viewers' screens.

const CONTAINERS = {
  'video/mp4': { name: 'MP4', video: ['h264', 'vp9', 'av1'], audio: ['aac', 'mp3', 'opus'] },
  'video/quicktime': { name: 'QuickTime (MOV)', video: ['h264'], audio: ['aac', 'mp3'], warning: 'MOV files usually play, but MP4 is the safest container for browsers.' },
  'video/webm': { name: 'WebM', video: ['vp8', 'vp9', 'av1'], audio: ['opus', 'vorbis'] },
  'video/x-matroska': { name: 'MKV', video: ['h264', 'vp8', 'vp9', 'av1'], audio: ['aac', 'mp3', 'opus', 'vorbis'], warning: 'MKV does not play in every browser (for example Safari and iPhone). Use MP4 if all viewers must be able to watch.' },
}
const CODEC_NAMES = { h264: 'H.264', hevc: 'HEVC (H.265)', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', mpeg4: 'MPEG-4 Part 2', mpeg2video: 'MPEG-2', aac: 'AAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', ac3: 'AC-3 (Dolby Digital)', eac3: 'E-AC-3', dts: 'DTS', truehd: 'TrueHD', flac: 'FLAC' }
const codecName = (c) => CODEC_NAMES[c] ?? String(c || 'unknown').toUpperCase()
const FIX = 'Convert it to MP4 (H.264 video + AAC audio) and upload it again.'

export const MAX_DURATION_SECONDS = 86_400 // the watch-progress API rejects anything longer

// Resolution tiers. The label follows the picture's width as well as its height, so a 1920x800 widescreen
// film is correctly "1080p" (its width is 1080p-class) rather than "720p".
const TIERS = [[2160, '2160p'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']]

export function displaySize(stream) {
  let width = Number(stream.width) || 0
  let height = Number(stream.height) || 0
  const [sarW, sarH] = String(stream.sample_aspect_ratio ?? '1:1').split(':').map(Number)
  if (sarW > 0 && sarH > 0 && sarW !== sarH) width = Math.round((width * sarW) / sarH) // non-square pixels
  const rotation = Math.abs(Number(stream.side_data_list?.find((d) => 'rotation' in d)?.rotation ?? stream.tags?.rotate ?? 0)) % 360
  if (rotation === 90 || rotation === 270) [width, height] = [height, width] // phone video recorded sideways
  return { width, height }
}

export function qualityFor({ width, height }) {
  const effective = Math.max(height, Math.round((width * 9) / 16))
  for (const [limit, label] of TIERS) if (effective >= limit * 0.95) return label
  return null
}

export const qualityRank = (quality) => Math.max(0, VIDEO_QUALITIES.indexOf(quality))

const check = (ok, extra = {}) => ({ ok, ...extra })

// `probe` = parsed ffprobe JSON. `layout` = { fastStart } or null. `delivery` = { ok, message } for the viewer-facing link.
export function evaluateMedia({ probe, contentType, movieRuntimeMinutes, allowNoAudio = false, rangeRequests = true, layout = null, delivery = null }) {
  const failures = []
  const warnings = []
  const streams = probe?.streams ?? []
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic) // cover art is not video
  const audio = streams.find((s) => s.codec_type === 'audio')
  const rule = CONTAINERS[contentType]
  const checks = {}

  // 1. Supported format -------------------------------------------------------------------------------------------
  if (!rule) {
    checks.format = check(false, { message: 'This container is not supported by browsers.' })
    failures.push(`This file type is not playable in most browsers. ${FIX}`)
  } else if (!video) {
    checks.format = check(false, { message: 'No video stream found.' })
    failures.push('The file contains no video stream.')
  } else {
    const vOk = rule.video.includes(video.codec_name)
    const aOk = !audio || rule.audio.includes(audio.codec_name)
    const bitDepthOk = video.codec_name !== 'h264' || ['yuv420p', 'yuvj420p'].includes(video.pix_fmt)
    checks.format = check(vOk && aOk && bitDepthOk, {
      container: rule.name,
      videoCodec: video.codec_name,
      audioCodec: audio?.codec_name ?? null,
      pixelFormat: video.pix_fmt ?? null,
    })
    if (!vOk) failures.push(`${codecName(video.codec_name)} video is not supported in ${rule.name} for browser playback (supported: ${rule.video.map(codecName).join(', ')}). ${FIX}`)
    else if (!bitDepthOk) failures.push(`This H.264 video uses ${video.pix_fmt}, which most browsers cannot decode (8-bit 4:2:0 is required). ${FIX}`)
    if (audio && !aOk) failures.push(`${codecName(audio.codec_name)} audio is not supported in ${rule.name} for browser playback (supported: ${rule.audio.map(codecName).join(', ')}). ${FIX}`)
    if (rule.warning) warnings.push(rule.warning)
  }

  // 2. Duration -----------------------------------------------------------------------------------------------------
  const duration = Number(probe?.format?.duration ?? video?.duration)
  const durationOk = Number.isFinite(duration) && duration > 0 && duration <= MAX_DURATION_SECONDS
  checks.duration = check(durationOk, { seconds: Number.isFinite(duration) ? Math.round(duration * 10) / 10 : null })
  if (!durationOk) failures.push(Number.isFinite(duration) && duration > MAX_DURATION_SECONDS ? 'The video is longer than 24 hours.' : 'The video has no readable duration.')
  else if (movieRuntimeMinutes && Math.abs(duration / 60 - movieRuntimeMinutes) / movieRuntimeMinutes > 0.25) {
    warnings.push(`The video is ${Math.round(duration / 60)} min but the movie is listed as ${movieRuntimeMinutes} min. Check that it is the right cut.`)
  }

  // 3. Resolution -> quality label ----------------------------------------------------------------------------------------
  const size = video ? displaySize(video) : { width: 0, height: 0 }
  const quality = video ? qualityFor(size) : null
  checks.resolution = check(Boolean(quality), { width: size.width || null, height: size.height || null, quality })
  if (video && !quality) failures.push(`The picture (${size.width}x${size.height}) is smaller than 360p, so it cannot be given a quality label.`)

  // 4. Audio ------------------------------------------------------------------------------------------------------------
  const hasAudio = Boolean(audio)
  checks.audio = check(hasAudio || allowNoAudio, { present: hasAudio, codec: audio?.codec_name ?? null })
  if (!hasAudio) {
    if (allowNoAudio) warnings.push('This video has no audio track (accepted because "allow no audio" was chosen).')
    else failures.push('No audio track was found. If the film is intentionally silent, verify it again with "allow no audio".')
  }

  // 5. Playback availability: reachable through a temporary link, and range requests (seeking) work ------------------------------
  checks.playback = check(rangeRequests, { rangeRequests })
  if (!rangeRequests) failures.push('Storage did not honour range requests, so viewers could not seek. Check the bucket / CDN setup.')
  if (delivery) {
    checks.delivery = check(delivery.ok, { message: delivery.message })
    if (!delivery.ok) failures.push(delivery.message)
  }

  // Hints that do not block publishing ------------------------------------------------------------------------------------
  if (layout?.fastStart === false) {
    checks.fastStart = check(true, { fastStart: false })
    warnings.push('The MP4 index is at the end of the file, so playback will start slowly. Re-encode with "-movflags +faststart".')
  } else if (layout?.fastStart === true) checks.fastStart = check(true, { fastStart: true })

  return {
    passed: failures.length === 0,
    failures,
    warnings,
    checks,
    quality,
    resolution: size.width && size.height ? size : null,
    durationSeconds: durationOk ? Math.round(duration * 10) / 10 : null,
    hasAudio,
    media: {
      container: rule?.name ?? null,
      videoCodec: video?.codec_name ?? null,
      audioCodec: audio?.codec_name ?? null,
      bitRate: Number(probe?.format?.bit_rate) || null,
      fastStart: layout?.fastStart ?? null,
    },
  }
}
