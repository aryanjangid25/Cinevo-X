import { HttpError } from '../utils/httpError.js'
import { MAX_SUBTITLE_BYTES } from '../models/Subtitle.js'

// Accepts WebVTT or SRT text and returns WebVTT (what browsers' <track> understands).
// Browsers render cue text with a tiny whitelist of tags, so subtitle text cannot run scripts.
export function toWebVtt(text, format) {
  const raw = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (Buffer.byteLength(raw) > MAX_SUBTITLE_BYTES) throw new HttpError(413, `Subtitles can be at most ${MAX_SUBTITLE_BYTES / 1024} KB.`)
  if (!raw) throw new HttpError(400, 'The subtitle file is empty.')

  const isVtt = /^WEBVTT(\s|$)/.test(raw)
  if (format === 'vtt' && !isVtt) throw new HttpError(400, 'This does not look like a WebVTT file (it must start with "WEBVTT").')
  let vtt = raw
  if (format === 'srt') {
    if (isVtt) throw new HttpError(400, 'This is a WebVTT file; choose the WebVTT format.')
    // SRT uses a comma for milliseconds, VTT a dot.
    vtt = `WEBVTT\n\n${raw.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')}`
  }
  const cues = (vtt.match(/\d{1,2}:\d{2}[:.]\d{2,3}[.\d]*\s+-->\s+\d{1,2}:\d{2}[:.]\d{2,3}/g) ?? []).length
  if (!cues) throw new HttpError(400, 'No subtitle cues were found in this file.')
  return `${vtt}\n`
}
