import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, isAbort, setUnauthorizedHandler } from '../lib/api'

const AuthContext = createContext(null)

// Holds the signed-in user. The session itself is an httpOnly cookie managed by the server; this only
// mirrors "who am I" for the UI and asks the server on load whether a valid session exists.
export function AuthProvider({ children }) {
  const [state, setState] = useState({ user: null, loading: true })
  const setUser = useCallback((user) => setState({ user, loading: false }), [])

  useEffect(() => {
    const controller = new AbortController()
    api('/auth/me', { signal: controller.signal }).then(
      ({ user }) => setUser(user),
      (err) => { if (!isAbort(err)) setUser(null) }, // server unreachable: show the signed-out UI
    )
    return () => controller.abort()
  }, [setUser])

  // A request was refused as signed out (expired session, password changed, suspended). Ask the server once
  // before signing the UI out; if it cannot be reached, leave things as they are.
  useEffect(() => {
    let checking = false
    setUnauthorizedHandler(async () => {
      if (checking) return
      checking = true
      try {
        const { user } = await api('/auth/me')
        if (!user) setUser(null)
      } catch { /* offline or server error */ }
      checking = false
    })
    return () => setUnauthorizedHandler(null)
  }, [setUser])

  const value = useMemo(() => ({
    ...state,
    async register(values) { setUser((await api('/auth/register', { method: 'POST', body: values })).user) },
    async login(values) { setUser((await api('/auth/login', { method: 'POST', body: values })).user) },
    async logout() {
      try { await api('/auth/logout', { method: 'POST' }) } finally { setUser(null) } // sign out locally even if the request failed
    },
    async updateProfile(changes) { setUser((await api('/users/me', { method: 'PATCH', body: changes })).user) },
    async changePassword(values) {
      const result = await api('/users/me/password', { method: 'POST', body: values })
      setUser(result.user)
      return result.message
    },
  }), [state, setUser])

  return <AuthContext value={value}>{children}</AuthContext>
}

// oxlint-disable-next-line react/only-export-components
export const useAuth = () => useContext(AuthContext)
