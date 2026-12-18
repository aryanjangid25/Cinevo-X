import { Link } from 'react-router-dom'
import AuthForm from '../components/ui/AuthForm'
import { useAuth } from '../context/AuthContext'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { rules } from '../lib/validation'

const fields = [
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', validate: rules.email },
  { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password', validate: rules.required('Password') },
]

export default function Login() {
  useDocumentTitle('Log in')
  const { login } = useAuth()
  // On success the context holds the user and <GuestOnly> redirects to the page they came from.
  return (
    <AuthForm title="Welcome back" fields={fields} submitLabel="Log in" onSubmit={({ email, password }) => login({ email, password })}
      alt={{ text: 'New to CineVerse?', to: '/signup', label: 'Sign up' }}>
      <p className="text-right text-sm"><Link to="/forgot-password" className="font-bold text-amber hover:underline">Forgot password?</Link></p>
    </AuthForm>
  )
}
