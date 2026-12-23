import { useState } from 'react'
import { Crown, UserCog, UserMinus } from 'lucide-react'
import Avatar from '../ui/Avatar'
import Button from '../ui/Button'
import Modal from '../ui/Modal'

const STATUS = { connected: ['Connected', 'bg-emerald-400'], reconnecting: ['Reconnecting', 'bg-amber'], disconnected: ['Disconnected', 'bg-zinc-600'] }
const iconButton = 'grid size-11 place-items-center rounded-lg sm:size-9 text-muted hover:bg-white/10 disabled:opacity-40'

export default function ParticipantList({ participants, presence, connected, isHost, closed, busy, onRemove, onTransfer, className = '' }) {
  const [confirm, setConfirm] = useState(null) // { action: 'remove' | 'transfer', person }
  // Someone who has since left cannot be acted on.
  const target = confirm && participants.find((p) => p.id === confirm.id)
  const remove = confirm?.action === 'remove'

  const run = async () => {
    await (remove ? onRemove : onTransfer)(target.id)
    setConfirm(null)
  }

  return (
    <>
      <ul aria-label="Participants" className={`grid gap-2 ${className}`}>
        {participants.map((p) => {
          const [label, dot] = STATUS[p.isYou ? (connected ? 'connected' : 'reconnecting') : presence[p.id] ?? 'disconnected']
          return (
            <li key={p.id} className="flex items-center gap-3 rounded-xl bg-raised p-3">
              <span className="relative">
                <Avatar user={p} />
                <span aria-hidden="true" className={`absolute -bottom-0.5 -right-0.5 size-3 rounded-full ring-2 ring-raised ${dot}`} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{p.name}{p.isYou && ' (you)'}</p>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                  {p.isHost && <span className="flex items-center gap-1 text-amber"><Crown size={12} aria-hidden="true" /> Host</span>}
                  <span>{label}</span>
                  <span className={p.ready ? 'text-emerald-400' : ''}>{p.ready ? 'Ready' : 'Not ready'}</span>
                </p>
              </div>
              {isHost && !p.isYou && !closed && (
                <span className="flex shrink-0">
                  <button type="button" disabled={busy} aria-label={`Make ${p.name} the host`} title="Make host" onClick={() => setConfirm({ action: 'transfer', id: p.id })} className={`${iconButton} hover:text-amber`}><UserCog size={16} /></button>
                  <button type="button" disabled={busy} aria-label={`Remove ${p.name}`} title="Remove" onClick={() => setConfirm({ action: 'remove', id: p.id })} className={`${iconButton} hover:text-ember`}><UserMinus size={16} /></button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <Modal open={Boolean(target && isHost)} onClose={() => setConfirm(null)} title={remove ? 'Remove participant?' : 'Transfer host?'}>
        {target && (
          <>
            <p className="text-sm text-muted">
              {remove ? `${target.name} will be removed and cannot rejoin this room.` : `${target.name} will control playback and the room. You will stay as a participant.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
              <Button variant={remove ? 'danger' : 'primary'} disabled={busy} onClick={run}>{remove ? 'Remove' : 'Make host'}</Button>
            </div>
          </>
        )}
      </Modal>
    </>
  )
}
