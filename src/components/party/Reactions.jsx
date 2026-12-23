import { useToast } from '../../context/ToastContext'
import Avatar from '../ui/Avatar'
import { REACTIONS } from '../../lib/partyChat'

export function ReactionBar({ onReact, disabled }) {
  const { notify } = useToast()
  return (
    <div role="group" aria-label="Send a reaction" className="grid grid-cols-8 justify-items-center gap-0.5 rounded-2xl border border-line bg-surface p-1.5 sm:flex sm:justify-center sm:gap-1">
      {REACTIONS.map(([key, emoji, label]) => (
        <button key={key} type="button" disabled={disabled} aria-label={label} title={label}
          onClick={() => onReact(key).catch((err) => notify(err.message, { type: 'error' }))}
          className="grid h-10 w-full max-w-10 place-items-center rounded-full text-xl sm:w-10 transition hover:bg-white/10 active:scale-90 disabled:opacity-40">
          <span aria-hidden="true">{emoji}</span>
        </button>
      ))}
    </div>
  )
}

const EMOJI = Object.fromEntries(REACTIONS.map(([key, emoji]) => [key, emoji]))
// A stable horizontal position per reaction, along the right side of the picture.
const lane = (id) => 4 + ([...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 6) * 7

// Sits over the picture, takes no clicks, and stays clear of the player's control bar.
export function FloatingReactions({ reactions, className = '' }) {
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 z-20 overflow-hidden ${className}`}>
      {reactions.map((r) => (
        <div key={r.id} data-reaction={r.reaction} style={{ right: `${lane(r.id)}%` }} className="party-float absolute bottom-[22%] flex flex-col items-center gap-0.5">
          <span className="text-3xl drop-shadow-lg">{EMOJI[r.reaction]}</span>
          <span className="flex items-center gap-1 rounded-full bg-black/70 py-0.5 pl-0.5 pr-2 text-[11px]">
            <Avatar user={r} size="sm" className="size-4! text-[9px]!" />
            <span className="max-w-20 truncate">{r.name}</span>
          </span>
        </div>
      ))}
    </div>
  )
}
