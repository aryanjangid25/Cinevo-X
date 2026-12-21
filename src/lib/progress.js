// Playback-progress rules, kept free of React and the DOM so they can be unit tested
// (`npm run test:client`). The video player (Phase 7) wires them to a real <video> element through
// hooks/usePlaybackProgress.js.
export const SAVE_INTERVAL_MS = 15_000 // while playing, save at most this often
export const MIN_SAVE_SECONDS = 5 // nothing is saved for the first few seconds (accidental clicks)
export const MAX_DURATION_SECONDS = 86_400 // the server rejects longer "videos"
const COMPLETED_AT = 0.95 // the server counts 95% as finished
const REWIND_SECONDS = 3 // resume a few seconds early so the scene has context
const RESUME_MIN_SECONDS = 10 // not worth resuming a movie that was barely started

export const progressFraction = ({ positionSeconds = 0, durationSeconds = 0 }) =>
  durationSeconds > 0 ? Math.min(1, Math.max(0, positionSeconds / durationSeconds)) : 0

// Where playback should start for a saved entry (0 = from the beginning).
export function resumePosition(entry) {
  if (!entry || entry.completed) return 0
  const { positionSeconds = 0 } = entry
  if (positionSeconds < RESUME_MIN_SECONDS || progressFraction(entry) >= COMPLETED_AT) return 0
  return Math.max(0, Math.floor(positionSeconds - REWIND_SECONDS))
}

// What to send to the server for a media element ({currentTime, duration}), or null when there is nothing worth saving
// (metadata not loaded, live stream with infinite duration, or the first moments of playback).
export function progressPayload({ currentTime, duration }) {
  if (!Number.isFinite(duration) || duration < 1 || duration > MAX_DURATION_SECONDS) return null
  if (!Number.isFinite(currentTime) || currentTime < MIN_SAVE_SECONDS) return null
  const round = (n) => Math.round(n * 10) / 10
  return { positionSeconds: round(Math.min(currentTime, duration)), durationSeconds: round(duration) }
}

// Decides *when* to save. `save(payload, { keepalive })` does the network call. Failures are swallowed:
// losing a progress update must never interrupt playback.
export function createProgressSaver({ save, now = Date.now, intervalMs = SAVE_INTERVAL_MS }) {
  let lastAt = -Infinity
  let lastPosition = -Infinity

  const send = (payload, options) => {
    lastAt = now()
    lastPosition = payload.positionSeconds
    return Promise.resolve(save(payload, options)).catch(() => {})
  }
  const changed = (payload) => Math.abs(payload.positionSeconds - lastPosition) >= 1

  return {
    // Called often (timeupdate): saves at most once per interval, and only if the position moved.
    tick(media) {
      const payload = progressPayload(media)
      if (!payload || now() - lastAt < intervalMs || !changed(payload)) return Promise.resolve()
      return send(payload)
    },
    // Called on pause, seek end, leaving the page: saves right away unless nothing changed since the last save.
    flush(media, options = {}) {
      const payload = progressPayload(media)
      if (!payload || !changed(payload)) return Promise.resolve()
      return send(payload, options)
    },
  }
}
