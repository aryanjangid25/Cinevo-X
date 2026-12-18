import { lazy } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import Layout from './components/layout/Layout'
import RequireAuth from './components/auth/RequireAuth'
import GuestOnly from './components/auth/GuestOnly'
import { AuthProvider } from './context/AuthContext'
import { ImageConfigProvider } from './context/ImageConfigContext'
import { MyListProvider } from './context/MyListContext'
import Home from './pages/Home'

// `wrap` optionally puts a route guard (RequireAuth / GuestOnly) around the lazily loaded page.
const page = (path, load, Wrap = null) => {
  const Component = lazy(load)
  return { path, element: Wrap ? <Wrap><Component /></Wrap> : <Component /> }
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Home /> },
      page('/movies', () => import('./pages/Movies')),
      page('/categories', () => import('./pages/Categories')),
      page('/my-list', () => import('./pages/MyList')),
      page('/search', () => import('./pages/Search')),
      page('/login', () => import('./pages/Login'), GuestOnly),
      page('/signup', () => import('./pages/Signup'), GuestOnly),
      page('/forgot-password', () => import('./pages/ForgotPassword'), GuestOnly),
      page('/reset-password', () => import('./pages/ResetPassword')),
      page('/profile', () => import('./pages/Profile'), RequireAuth),
      page('/movie/:id', () => import('./pages/MovieDetails')),
      page('*', () => import('./pages/NotFound')),
    ],
  },
])

export default function App() {
  return (
    <ImageConfigProvider>
      <AuthProvider>
        <MyListProvider>
          <RouterProvider router={router} />
        </MyListProvider>
      </AuthProvider>
    </ImageConfigProvider>
  )
}
