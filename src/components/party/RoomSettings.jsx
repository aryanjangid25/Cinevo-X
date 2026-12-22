import { useState } from 'react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import { inputClass } from './styles'

// Only changed values are sent. Rooms are private: the code or link is the only way in.
export default function RoomSettings({ open, onClose, room, onSave }) {
  const [limit, setLimit] = useState('')
  const [hours, setHours] = useState('')
  const [password, setPassword] = useState('')
  const save = async (changes) => {
    if (await onSave(changes)) { setLimit(''); setHours(''); setPassword(''); onClose() }
  }
  const changes = { ...(limit && { participantLimit: Number(limit) }), ...(hours && { expiresInHours: Number(hours) }), ...(password && { password }) }

  return (
    <Modal open={open} onClose={onClose} title="Room settings">
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-muted">Private room: only people with the code or link can join.</p>
        <label>Participant limit (2–20)
          <input type="number" min={2} max={20} value={limit} placeholder={room.participantLimit} onChange={(e) => setLimit(e.target.value)} className={inputClass} />
        </label>
        <label>Expire this many hours from now (1–24)
          <input type="number" min={1} max={24} value={hours} placeholder="Unchanged" onChange={(e) => setHours(e.target.value)} className={inputClass} />
        </label>
        <label>{room.hasPassword ? 'New password' : 'Password (optional)'}
          <input type="password" autoComplete="new-password" minLength={4} maxLength={64} value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        </label>
        {room.hasPassword && <Button variant="ghost" size="sm" onClick={() => save({ password: '' })}>Remove password</Button>}
        <Button disabled={!Object.keys(changes).length} onClick={() => save(changes)}>Save changes</Button>
      </div>
    </Modal>
  )
}
