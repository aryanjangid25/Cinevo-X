// "Fast start" check for MP4/MOV files. A browser needs the `moov` box (the index) before it can play or seek.
// When it sits AFTER the video data (`mdat`) the browser must download most of the file first, so playback starts
// slowly. Only the first few box headers are read, via small range requests.
//
// readRange(start, endInclusive) -> Promise<Buffer>
export async function inspectMp4Layout(readRange, size, { maxBoxes = 40 } = {}) {
  let offset = 0
  let sawMdat = false
  for (let i = 0; i < maxBoxes && offset < size; i += 1) {
    const header = await readRange(offset, Math.min(offset + 15, size - 1))
    if (header.length < 8) break
    let boxSize = header.readUInt32BE(0)
    const type = header.toString('latin1', 4, 8)
    if (i === 0 && type !== 'ftyp') return { fastStart: null } // not an ISO base media file
    if (type === 'moov') return { fastStart: !sawMdat }
    if (type === 'mdat') sawMdat = true
    if (boxSize === 1) {
      if (header.length < 16) break
      boxSize = Number(header.readBigUInt64BE(8)) // 64-bit size
    } else if (boxSize === 0) {
      break // "box extends to end of file" and no moov was found before it
    }
    if (boxSize < 8) break
    offset += boxSize
  }
  return { fastStart: null }
}
