import { Navigate, useLocation } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import Button from '../ui/Button'
import EmptyState from '../ui/EmptyState'
import LoadingSkeleton from '../ui/LoadingSkeleton'

// Route guard. Signed-out visitors go to /login and come back afterwards; `role` additionally requires
// that role (e.g. "admin"). This only shapes the UI: the API enforces the same rules on every request.
export default function RequireAuth({ role, children }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <LoadingSkeleton />
  if (!user) return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
  if (role && user.role !== role) {
    return (
      <div className="container-page pt-28">
        <EmptyState icon={ShieldAlert} title="You do not have access to this page">
          <p>This area is only available to {role}s.</p>
          <Button to="/">Back to home</Button>
        </EmptyState>
      </div>
    )
  }
  return children
}
