import { Lock, Mail, UserRound } from 'lucide-react'
import AuthForm from '../components/ui/AuthForm'
import { useAuth } from '../context/AuthContext'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { PASSWORD_REQUIREMENTS, rules } from '../lib/validation'

const fields = [
  { name: 'name', label: 'Full name', autoComplete: 'name', icon: UserRound, validate: rules.name },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', icon: Mail, placeholder: 'you@example.com', validate: rules.email },
  { name: 'password', label: 'Password', type: 'password', autoComplete: 'new-password', icon: Lock, requirements: PASSWORD_REQUIREMENTS, validate: rules.newPassword },
  { name: 'confirm', label: 'Confirm password', type: 'password', autoComplete: 'new-password', icon: Lock, validate: rules.confirm('password') },
]

export default function Signup() {
  useDocumentTitle('Sign up')
  const { register } = useAuth()
  return (
    <AuthForm title="Create your account" fields={fields} submitLabel="Sign up" busyLabel="Creating account…" onSubmit={({ name, email, password }) => register({ name, email, password })}
      alt={{ text: 'Already have an account?', to: '/login', label: 'Log in' }} />
  )
}
