import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CircleCheck, LinkIcon, Lock } from 'lucide-react'
import AuthForm from '../components/ui/AuthForm'
import AuthShell from '../components/ui/AuthShell'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { api } from '../lib/api'
import { PASSWORD_REQUIREMENTS, rules } from '../lib/validation'

const fields = [
  { name: 'password', label: 'New password', type: 'password', autoComplete: 'new-password', icon: Lock, requirements: PASSWORD_REQUIREMENTS, validate: rules.newPassword },
  { name: 'confirm', label: 'Confirm new password', type: 'password', autoComplete: 'new-password', icon: Lock, validate: rules.confirm('password') },
]

export default function ResetPassword() {
  useDocumentTitle('Reset password')
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [done, setDone] = useState(false)

  const shell = (children) => <AuthShell>{children}</AuthShell>

  if (done) {
    return shell(
      <EmptyState icon={CircleCheck} title="Password updated" as="h1">
        <p>Your password has been reset. Log in with your new password.</p>
        <Button to="/login">Log in</Button>
      </EmptyState>,
    )
  }
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return shell(
      <EmptyState icon={LinkIcon} title="This reset link is not valid" as="h1">
        <p>The link is incomplete or has expired.</p>
        <Link to="/forgot-password" className="font-bold text-amber hover:underline">Request a new link</Link>
      </EmptyState>,
    )
  }
  return (
    <AuthForm title="Choose a new password" fields={fields} submitLabel="Reset password" busyLabel="Saving…"
      onSubmit={async ({ password }) => { await api('/auth/reset-password', { method: 'POST', body: { token, password } }); setDone(true) }} />
  )
}
