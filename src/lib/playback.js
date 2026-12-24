// Video-player rules, kept free of React and the DOM so they can be unit tested (`npm run test:client`).
// components/player/VideoPlayer.jsx wires them to a real <video> element.

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
export const SEEK_SMALL = 5 // arrow keys
export const SEEK_BIG = 10 // J / L and the on-screen buttons
export const MAX_RENEWALS = 2 // quiet link renewals in a row before an error is shown
export const STALL_MS = 12_000 // waiting this long for data counts as a failed connection
export const RESUME_TAIL_SECONDS = 8 // do not resume into the credits' last seconds

export const clamp = (n, min, max) => Math.min(max, Math.max(min, n))

// Where a seek of `delta` seconds lands.
export const seekTarget = (current, delta, duration) =>
  clamp((Number.isFinite(current) ? current : 0) + delta, 0, Number.isFinite(duration) && duration > 0 ? duration : Infinity)

// Never start in the last few seconds: that would just show the end screen.
export const startPosition = (resume, duration) =>
  !(resume > 0) ? 0 : Number.isFinite(duration) && duration > 0 && resume > duration - RESUME_TAIL_SECONDS ? 0 : resume

export function nextSpeed(current, direction) {
  const i = SPEEDS.indexOf(current)
  const from = i === -1 ? SPEEDS.indexOf(1) : i
  return SPEEDS[clamp(from + direction, 0, SPEEDS.length - 1)]
}

// A playback link is renewed when it is expired (or within `marginMs` of expiring).
export const linkExpired = (expiresAt, now = Date.now(), marginMs = 0) => !expiresAt || Date.parse(expiresAt) - now <= marginMs

// Should the player fetch a fresh link NOW, before it asks storage for more video?
// Browsers do not reliably report a failed range request after the link has expired (Chromium just stops, silently),
// so waiting for an error is not enough. A renewal is only worth the brief reload when the link is (about to be)
// invalid AND little video is left downloaded, i.e. the next request will really need a valid link.
//   expiresAtLocal  when the link expires, in THIS device's clock (see linkLifetimeMs)
export function shouldRenewLink({ expiresAtLocal, now = Date.now(), current, bufferedEnd: haveUntil, duration, marginMs = 10_000, minAheadSeconds = 15 }) {
  if (!(expiresAtLocal > 0) || now < expiresAtLocal - marginMs) return false // still comfortably valid
  if (Number.isFinite(duration) && haveUntil >= duration - 1) return false // everything is already downloaded
  return haveUntil - current < minAheadSeconds
}

// How long a link lives, from the server's own issued/expires pair, so a device with a wrong clock cannot
// make every fresh link look expired. Falls back to "expires at its stated time" when issuedAt is missing.
export function linkLifetimeMs({ issuedAt, expiresAt }, now = Date.now()) {
  const life = Date.parse(expiresAt) - Date.parse(issuedAt)
  if (Number.isFinite(life) && life > 0) return life
  const left = Date.parse(expiresAt) - now
  return Number.isFinite(left) ? Math.max(0, left) : 0
}

// How much video (seconds) is already downloaded after `time`, and where the downloaded stretch ends.
// `ranges` is a TimeRanges-like object ({ length, start(i), end(i) }).
export function bufferedEnd(ranges, time) {
  for (let i = 0; ranges && i < ranges.length; i += 1) {
    if (ranges.start(i) <= time + 0.25 && ranges.end(i) >= time) return ranges.end(i)
  }
  return time
}

// What to do when the <video> reports an error. A signed link that expired shows up as a network / "not supported"
// error in the middle of playback, indistinguishable from other failures, so the first thing to try is a fresh link.
// MediaError codes: 1 aborted, 2 network, 3 decode, 4 source not supported.
export function decideOnError({ code, renewals = 0, mimeType }) {
  if (code === 1) return { action: 'ignore' } // the viewer or the page stopped the load on purpose
  if (code === 3) return { action: 'fail', kind: 'decode', message: 'This video could not be decoded by your browser. Try another browser or update it.' }
  if (renewals < MAX_RENEWALS) return { action: 'renew' }
  if (code === 4 && mimeType === 'video/x-matroska') return { action: 'fail', kind: 'unsupported', message: 'Your browser could not play this MKV video. Try the latest Chrome, Edge or Firefox.' }
  if (code === 4) return { action: 'fail', kind: 'unsupported', message: 'Your browser could not play this video. Check your connection and try again.' }
  return { action: 'fail', kind: 'network', message: 'The connection to the video was lost. Check your connection and try again.' }
}

// Keyboard shortcuts (YouTube-style). Returns a command or null. Keys pressed with Ctrl/Cmd/Alt are left to the browser,
// and Space/Enter on a focused button are left to that button so nothing fires twice.
export function keyboardCommand({ key, ctrlKey = false, metaKey = false, altKey = false, targetTag = '' }) {
  if (ctrlKey || metaKey || altKey) return null
  const tag = String(targetTag).toUpperCase()
  if (tag === 'INPUT' && key !== 'Escape') return key === 'ArrowLeft' || key === 'ArrowRight' ? null : null
  const onControl = tag === 'BUTTON' || tag === 'A'
  switch (key) {
    case ' ': return onControl ? null : { type: 'toggle' }
    case 'k': case 'K': return { type: 'toggle' }
    case 'ArrowLeft': return { type: 'seek', value: -SEEK_SMALL }
    case 'ArrowRight': return { type: 'seek', value: SEEK_SMALL }
    case 'j': case 'J': return { type: 'seek', value: -SEEK_BIG }
    case 'l': case 'L': return { type: 'seek', value: SEEK_BIG }
    case 'ArrowUp': return { type: 'volume', value: 0.05 }
    case 'ArrowDown': return { type: 'volume', value: -0.05 }
    case 'm': case 'M': return { type: 'mute' }
    case 'f': case 'F': return { type: 'fullscreen' }
    case 'c': case 'C': return { type: 'captions' }
    case '>': case '.': return { type: 'speed', value: 1 }
    case '<': case ',': return { type: 'speed', value: -1 }
    case 'Home': return { type: 'jump', value: 0 }
    case 'End': return { type: 'jump', value: 1 }
    default: return /^[0-9]$/.test(key) ? { type: 'jump', value: Number(key) / 10 } : null // 0-9 = jump to 0-90 %
  }
}

// Which subtitle track to switch on at the start: the one the viewer used last time, if this video has it.
export const chooseSubtitle = (tracks, preferredLanguage) =>
  (preferredLanguage && tracks.find((t) => t.language === preferredLanguage)?.id) || null

// Friendly text for the one-line "resumed from" notice.
export const resumeNotice = (seconds, format) => (seconds > 0 ? `Resumed from ${format(seconds)}` : '')

// Viewer preferences kept in this browser (never anything sensitive). Failures (private mode) are ignored.
const PREFS_KEY = 'cineverse.player'
export function loadPrefs(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage.getItem(PREFS_KEY) ?? '{}')
    return {
      volume: Number.isFinite(raw.volume) ? clamp(raw.volume, 0, 1) : 1,
      muted: raw.muted === true,
      subtitle: typeof raw.subtitle === 'string' ? raw.subtitle.slice(0, 12) : null,
    }
  } catch { return { volume: 1, muted: false, subtitle: null } }
}
export function savePrefs(prefs, storage = globalThis.localStorage) {
  try { storage.setItem(PREFS_KEY, JSON.stringify({ volume: prefs.volume, muted: prefs.muted, subtitle: prefs.subtitle ?? null })) } catch { /* ignore */ }
}
