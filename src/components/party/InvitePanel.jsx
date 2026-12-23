import { Copy, Share2 } from 'lucide-react'
import Button from '../ui/Button'
import { panelClass } from './styles'
import { useToast } from '../../context/ToastContext'

// The link holds only the room code. A room password is never part of it.
export default function InvitePanel({ room, status, children }) {
  const { notify } = useToast()
  const link = `${window.location.origin}/watch-party/join/${room.code}`
  const copy = (text, what) => Promise.resolve().then(() => navigator.clipboard.writeText(text))
    .then(() => notify(`${what} copied`), () => notify(`Could not copy. ${text}`, { type: 'error' }))
  const share = async () => {
    if (!navigator.share) return copy(link, 'Invitation link')
    try { await navigator.share({ title: 'Cinevo-X Watch Party', url: link }) } catch (err) { if (err.name !== 'AbortError') copy(link, 'Invitation link') }
    return undefined
  }

  return (
    <section aria-label="Invite friends" className={`${panelClass} flex flex-col gap-3`}>
      <p className="text-sm text-muted">{status} · {room.participants.length} of {room.participantLimit} people</p>
      <p className="font-mono text-3xl font-bold tracking-widest text-amber">{room.code}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => copy(room.code, 'Room code')}><Copy size={16} /> Code</Button>
        <Button variant="secondary" size="sm" onClick={() => copy(link, 'Invitation link')}><Copy size={16} /> Link</Button>
        <Button size="sm" onClick={share}><Share2 size={16} /> Invite friends</Button>
      </div>
      {room.hasPassword && <p className="text-xs text-muted">The link does not include the password. Send it to your friends separately.</p>}
      {children}
    </section>
  )
}
