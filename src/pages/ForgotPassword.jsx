import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Mail, MailCheck } from 'lucide-react'
import AuthForm from '../components/ui/AuthForm'
import AuthShell from '../components/ui/AuthShell'
import EmptyState from '../components/ui/EmptyState'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { api } from '../lib/api'
import { rules } from '../lib/validation'

const fields = [{ name: 'email', label: 'Email', type: 'email', autoComplete: 'email', icon: Mail, placeholder: 'you@example.com', validate: rules.email }]

export default function ForgotPassword() {
  useDocumentTitle('Forgot password')
  const [sentTo, setSentTo] = useState('')

  if (sentTo) {
    return (
      <AuthShell>
          <EmptyState icon={MailCheck} title="Check your inbox" as="h1">
            <p>If an account exists for <strong className="text-cream">{sentTo}</strong>, a link to reset your password is on its way. It expires in 30 minutes.</p>
            <Link to="/login" className="font-bold text-amber hover:underline">Back to log in</Link>
          </EmptyState>
      </AuthShell>
    )
  }
  return (
    <AuthForm title="Forgot your password?" intro="Enter your email and we will send you a link to choose a new one."
      fields={fields} submitLabel="Send reset link" busyLabel="Sending…" alt={{ text: 'Remembered it?', to: '/login', label: 'Log in' }}
      onSubmit={async ({ email }) => { await api('/auth/forgot-password', { method: 'POST', body: { email } }); setSentTo(email.trim()) }} />
  )
}
