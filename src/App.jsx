import { lazy } from 'react'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'
import Layout from './components/layout/Layout'
import AdminLayout from './components/admin/AdminLayout'
import RequireAuth from './components/auth/RequireAuth'
import PartyRouteError from './components/party/PartyRouteError'
import GuestOnly from './components/auth/GuestOnly'
import { AuthProvider } from './context/AuthContext'
import { AvailabilityProvider } from './context/AvailabilityContext'
import { ImageConfigProvider } from './context/ImageConfigContext'
import { MyListProvider } from './context/MyListContext'
import { ToastProvider } from './context/ToastContext'
import Home from './pages/Home'

// `wrap` optionally puts a route guard (RequireAuth / GuestOnly) around the lazily loaded page.
const page = (path, load, Wrap = null) => {
  const Component = lazy(load)
  return { path, element: Wrap ? <Wrap><Component /></Wrap> : <Component /> }
}

// Admin-only pages: sign-in required AND the admin role. The API enforces the same rule on every request.
const AdminOnly = ({ children }) => <RequireAuth role="admin">{children}</RequireAuth>

// A lazily loaded child route of the admin area (the guard and layout are on the parent route).
const adminPage = (path, load) => {
  const Component = lazy(load)
  return path === '' ? { index: true, element: <Component /> } : { path, element: <Component /> }
}

const router = createBrowserRouter([
  {
    path: '/admin',
    element: <AdminOnly><AdminLayout /></AdminOnly>,
    children: [
      adminPage('', () => import('./pages/admin/Overview')),
      adminPage('movies', () => import('./pages/admin/Movies')),
      adminPage('videos', () => import('./pages/admin/Videos')),
      adminPage('users', () => import('./pages/admin/Users')),
      adminPage('storage', () => import('./pages/admin/Storage')),
      adminPage('analytics', () => import('./pages/admin/Analytics')),
      { path: '*', element: <Navigate to="/admin" replace /> },
    ],
  },
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Home /> },
      page('/available', () => import('./pages/Available')),
      page('/watch/:id', () => import('./pages/Watch'), RequireAuth),
      { ...page('/watch-party', () => import('./pages/WatchParty')), errorElement: <PartyRouteError /> },
      { ...page('/watch-party/join/:code', () => import('./pages/WatchParty')), errorElement: <PartyRouteError /> },
      { ...page('/watch-party/room/:id', () => import('./pages/WatchPartyRoom'), RequireAuth), errorElement: <PartyRouteError /> },
      page('/moods', () => import('./pages/Moods')),
      page('/movies', () => import('./pages/Movies')),
      page('/categories', () => import('./pages/Categories')),
      page('/my-list', () => import('./pages/MyList'), RequireAuth),
      page('/history', () => import('./pages/History'), RequireAuth),
      page('/search', () => import('./pages/Search')),
      page('/login', () => import('./pages/Login'), GuestOnly),
      page('/signup', () => import('./pages/Signup'), GuestOnly),
      page('/forgot-password', () => import('./pages/ForgotPassword'), GuestOnly),
      page('/reset-password', () => import('./pages/ResetPassword')),
      page('/profile', () => import('./pages/Profile'), RequireAuth),
      { path: '/admin/uploads', element: <Navigate to="/admin/videos" replace /> }, // the Phase 6/7 address
      page('/movie/:id', () => import('./pages/MovieDetails')),
      page('*', () => import('./pages/NotFound')),
    ],
  },
])

export default function App() {
  return (
    <ImageConfigProvider>
      <ToastProvider>
        <AuthProvider>
          <MyListProvider>
            <AvailabilityProvider>
              <RouterProvider router={router} />
            </AvailabilityProvider>
          </MyListProvider>
        </AuthProvider>
      </ToastProvider>
    </ImageConfigProvider>
  )
}
