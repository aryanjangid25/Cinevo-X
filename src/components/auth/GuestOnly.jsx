import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import LoadingSkeleton from '../ui/LoadingSkeleton'

// For login/signup: signed-in users are sent on to where they were headed (or home).
export default function GuestOnly({ children }) {
  const { user, loading } = useAuth()
  const { state } = useLocation()
  if (loading) return <LoadingSkeleton />
  if (user) return <Navigate to={typeof state?.from === 'string' && state.from.startsWith('/') ? state.from : '/'} replace />
  return children
}
