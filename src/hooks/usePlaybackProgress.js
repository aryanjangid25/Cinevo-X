import { useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/api'
import { createProgressSaver } from '../lib/progress'

// Keeps "Continue Watching" up to date while a video plays. The video player (Phase 7) calls this with the
// ref of its <video> element; this phase ships and tests the logic (lib/progress.js) so the player only has to plug in:
//
//   const videoRef = useRef(null)
//   const { entry } = useSavedProgress(movie.id)          // resume: set video.currentTime = resumePosition(entry)
//   usePlaybackProgress(movie.id, videoRef)
//
// Saves every ~15 s while playing, immediately on pause / seek / end, and when the tab is hidden or closed.
export default function usePlaybackProgress(tmdbId, videoRef, { enabled = true } = {}) {
  const { user } = useAuth()
  const active = enabled && Boolean(user)

  useEffect(() => {
    const video = videoRef.current
    if (!active || !video) return undefined

    const saver = createProgressSaver({
      save: (body, { keepalive = false } = {}) => api(`/history/${tmdbId}`, { method: 'PUT', body, keepalive }),
    })
    const tick = () => saver.tick(video)
    const flush = () => saver.flush(video)
    const flushOnExit = () => { if (document.visibilityState === 'hidden') saver.flush(video, { keepalive: true }) }
    const exit = () => saver.flush(video, { keepalive: true })

    video.addEventListener('timeupdate', tick)
    video.addEventListener('pause', flush)
    video.addEventListener('seeked', flush)
    video.addEventListener('ended', flush)
    document.addEventListener('visibilitychange', flushOnExit)
    window.addEventListener('pagehide', exit)
    return () => {
      video.removeEventListener('timeupdate', tick)
      video.removeEventListener('pause', flush)
      video.removeEventListener('seeked', flush)
      video.removeEventListener('ended', flush)
      document.removeEventListener('visibilitychange', flushOnExit)
      window.removeEventListener('pagehide', exit)
      exit() // leaving the player route
    }
  }, [active, tmdbId, videoRef])
}
