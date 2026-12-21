// Real media files for the verification and playback tests, generated with ffmpeg (skipped when it is not installed).
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0

const src = (size, secs) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=24:duration=${secs}`]
const tone = (secs) => ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${secs}`]

// name -> ffmpeg args. Everything is a few seconds long so the suite stays fast.
const RECIPES = {
  'h264-aac-faststart.mp4': [...src('640x360', 3), ...tone(3), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', '-shortest'],
  'vp9-opus.webm': [...src('640x360', 3), ...tone(3), '-c:v', 'libvpx-vp9', '-b:v', '200k', '-c:a', 'libopus', '-shortest'],
  'no-audio.mp4': [...src('640x360', 3), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'],
  'ac3-audio.mp4': [...src('640x360', 3), ...tone(3), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', '-movflags', '+faststart', '-shortest'],
  'mpeg4-video.mp4': [...src('640x360', 3), ...tone(3), '-c:v', 'mpeg4', '-c:a', 'aac', '-movflags', '+faststart', '-shortest'],
  'tiny.mp4': [...src('160x90', 2), ...tone(2), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', '-shortest'],
  'widescreen-1080.mp4': [...src('1920x800', 1), ...tone(1), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-c:a', 'aac', '-movflags', '+faststart', '-shortest'],
  'hd-720.mp4': [...src('1280x720', 1), ...tone(1), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-c:a', 'aac', '-movflags', '+faststart', '-shortest'],
  'h264-aac.mkv': [...src('640x360', 2), ...tone(2), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest'],
  'h264-10bit.mp4': [...src('640x360', 2), ...tone(2), '-c:v', 'libx264', '-pix_fmt', 'yuv420p10le', '-c:a', 'aac', '-movflags', '+faststart', '-shortest'],
}

export function makeFixtures() {
  const dir = mkdtempSync(path.join(tmpdir(), 'cineverse-media-'))
  const files = {}
  for (const [name, args] of Object.entries(RECIPES)) {
    const out = path.join(dir, name)
    try {
      execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, out], { stdio: 'pipe' })
      files[name] = out
    } catch { /* this ffmpeg build lacks an encoder: tests that need the file are skipped */ }
  }
  // A "slow start" MP4: the index (moov) after the media data (mdat). Made by reordering the boxes of a good file, because
  // ffmpeg builds differ in where they put it. Only used for the layout check (its sample offsets are no longer valid).
  if (files['h264-aac-faststart.mp4']) {
    const buf = readFileSync(files['h264-aac-faststart.mp4'])
    const boxes = []
    for (let o = 0; o < buf.length;) { const size = buf.readUInt32BE(o); boxes.push({ type: buf.toString('latin1', o + 4, o + 8), data: buf.subarray(o, o + size) }); o += size }
    const pick = (t) => boxes.filter((b) => b.type === t).map((b) => b.data)
    files['h264-aac-slowstart.mp4'] = path.join(dir, 'h264-aac-slowstart.mp4')
    writeFileSync(files['h264-aac-slowstart.mp4'], Buffer.concat([...pick('ftyp'), ...pick('mdat'), ...pick('moov')]))
  }
  writeFileSync(path.join(dir, 'not-a-video.mp4'), 'This is just text pretending to be a movie.\n')
  files['not-a-video.mp4'] = path.join(dir, 'not-a-video.mp4')
  // A file that claims to be a playlist pointing at a local file: the classic ffmpeg read-local-files trick.
  writeFileSync(path.join(dir, 'playlist.mp4'), '#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:1,\nfile:///etc/hostname\n#EXT-X-ENDLIST\n')
  files['playlist.mp4'] = path.join(dir, 'playlist.mp4')
  return { dir, files }
}
export { mkdirSync }
