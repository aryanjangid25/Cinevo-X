import { Film, Loader2, RotateCw, TimerOff, TriangleAlert, WifiOff } from 'lucide-react'

// Overlays for the moments when there is no picture to show: loading, buffering, offline and errors.
export function PlayerBusy({ ready, reconnecting }) {
  const label = reconnecting && ready ? 'Refreshing your stream…' : ready ? 'Buffering…' : 'Loading your movie…'
  return (
    <div role="status" aria-live="polite" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2">
      <Loader2 size={48} className="animate-spin text-amber drop-shadow-lg" aria-hidden="true" />
      <span className="rounded-full bg-black/65 px-3 py-1 text-xs font-bold sm:text-sm">{label}</span>
    </div>
  )
}

export function OfflineNotice() {
  return (
    <p role="status" className="pointer-events-none absolute left-1/2 top-2 z-20 flex w-max max-w-[95%] -translate-x-1/2 items-center gap-2 rounded-full border border-ember/50 bg-black/85 px-3 py-1.5 text-xs font-bold sm:top-4 sm:text-sm">
      <WifiOff size={15} className="shrink-0 text-ember" aria-hidden="true" /> You are offline. Playback may stop.
    </p>
  )
}

const ERRORS = {
  unavailable: { icon: Film, title: 'Video unavailable' },
  expired: { icon: TimerOff, title: 'Playback link expired' },
  network: { icon: WifiOff, title: 'Connection problem' },
}
const FALLBACK = { icon: TriangleAlert, title: 'Playback error' }

export function PlayerError({ error, online, onRetry, onBack }) {
  const { icon: Icon, title } = ERRORS[error.kind] ?? FALLBACK
  return (
    <div role="alert" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 overflow-y-auto bg-black/90 px-4 py-3 text-center sm:gap-3">
      <Icon size={36} className="shrink-0 text-ember max-sm:hidden" aria-hidden="true" />
      <p className="font-display text-base font-extrabold sm:text-xl">{title}</p>
      <p className="max-w-md text-xs text-cream/80 sm:text-sm">{online ? error.message : 'You are offline. Reconnect, then try again.'}</p>
      <div className="mt-1 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={onRetry} className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber px-5 text-sm font-bold text-ink hover:brightness-110 sm:h-11">
          <RotateCw size={16} aria-hidden="true" /> Try again
        </button>
        {onBack && <button type="button" onClick={onBack} className="inline-flex h-10 items-center rounded-lg bg-white/10 px-5 text-sm font-bold hover:bg-white/20 sm:h-11">Back</button>}
      </div>
    </div>
  )
}
