import { Play } from 'lucide-react'

// Small "Available" marker shown on posters of movies that can be streamed right now.
export default function AvailableBadge({ className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-black shadow ${className}`}>
      <Play size={10} fill="currentColor" aria-hidden="true" /> Available
    </span>
  )
}
