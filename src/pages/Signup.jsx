import AuthForm from '../components/ui/AuthForm'
import { useAuth } from '../context/AuthContext'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { PASSWORD_HINT, rules } from '../lib/validation'

const fields = [
  { name: 'name', label: 'Name', autoComplete: 'name', validate: rules.name },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', validate: rules.email },
  { name: 'password', label: 'Password', type: 'password', autoComplete: 'new-password', hint: PASSWORD_HINT, validate: rules.newPassword },
  { name: 'confirm', label: 'Confirm password', type: 'password', autoComplete: 'new-password', validate: rules.confirm('password') },
]

export default function Signup() {
  useDocumentTitle('Sign up')
  const { register } = useAuth()
  return (
    <AuthForm title="Create your account" fields={fields} submitLabel="Sign up" onSubmit={({ name, email, password }) => register({ name, email, password })}
      alt={{ text: 'Already have an account?', to: '/login', label: 'Log in' }} />
  )
}
