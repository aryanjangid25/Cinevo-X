import { useRef, useState } from 'react'
import { KeyRound, Lock, LogOut } from 'lucide-react'
import Panel from './Panel'
import Button from '../ui/Button'
import FieldsForm from '../ui/FieldsForm'
import Modal from '../ui/Modal'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { PASSWORD_REQUIREMENTS, rules } from '../../lib/validation'

const fields = [
  { name: 'currentPassword', label: 'Current password', type: 'password', autoComplete: 'current-password', icon: Lock, validate: rules.required('Current password') },
  { name: 'newPassword', label: 'New password', type: 'password', autoComplete: 'new-password', icon: KeyRound, requirements: PASSWORD_REQUIREMENTS, validate: rules.newPassword },
  { name: 'confirm', label: 'Confirm new password', type: 'password', autoComplete: 'new-password', icon: KeyRound, validate: rules.confirm('newPassword') },
]

export default function Security({ onLogout }) {
  const { changePassword } = useAuth()
  const { notify } = useToast()
  const [asking, setAsking] = useState(false)
  const answer = useRef(null)

  // Resolves once the viewer answers the dialog.
  const confirm = () => new Promise((resolve) => { answer.current = resolve; setAsking(true) })
  const reply = (yes) => { setAsking(false); answer.current?.(yes); answer.current = null }

  return (
    <>
      <Panel title="Password" description="Changing it signs you out on every other device.">
        <FieldsForm fields={fields} submitLabel="Change password" busyLabel="Changing…" resetOnSuccess
          onSubmit={async ({ currentPassword, newPassword }) => {
            if (!(await confirm())) return false
            const message = await changePassword({ currentPassword, newPassword })
            notify(message)
            return message
          }} />
      </Panel>
      <Panel title="This device" description="Log out when you are using a shared computer.">
        <Button variant="secondary" onClick={onLogout}><LogOut size={18} aria-hidden="true" /> Log out</Button>
      </Panel>
      <Modal open={asking} onClose={() => reply(false)} title="Change your password?">
        <p className="mb-5 text-muted">You will stay logged in here. Every other device will be signed out.</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => reply(true)}>Yes, change it</Button>
          <Button variant="ghost" onClick={() => reply(false)}>Cancel</Button>
        </div>
      </Modal>
    </>
  )
}
