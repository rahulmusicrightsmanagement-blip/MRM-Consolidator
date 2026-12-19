import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { api, ApiError, SIGNED_OUT_EVENT } from './api'
import { SERVER_STATE_EVENT, serverTrouble } from './server'
import type { User } from '../types'

interface Auth {
  user: User | null
  /** false until the first /api/auth/me/ answer, so pages don't flash the login screen. */
  ready: boolean
  signIn: (email: string, password: string) => Promise<User>
  signOut: () => Promise<void>
  setUser: (u: User | null) => void
}

const AuthContext = createContext<Auth>(null!)

/** v2.6.0: what a page remembers of the last user's clients goes when they sign out – the next one may not see them. */
const forget: (() => void)[] = []
export const onSignOut = (f: () => void) => { forget.push(f) }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [away, setAway] = useState('')   // v2.7.0: the server cannot say who is signed in: why

  useEffect(() => {
    // no answer is not "signed out": the sign-in page would not work either. Asked again until there is one.
    let timer = 0, left = false
    const who = () => void api.me().then((u) => { setUser(u); setAway(''); setReady(true) }).catch((e) => {
      if (left) return
      if (e instanceof ApiError && e.status && e.status < 500) { setUser(null); setReady(true); return }
      setAway((e as Error).message)
      timer = window.setTimeout(who, 5000)
    })
    // said at the first try that fails, not after the last one
    const onState = () => { if (serverTrouble()) setAway(serverTrouble()) }
    window.addEventListener(SERVER_STATE_EVENT, onState)
    who()
    const onSignedOut = () => { forget.forEach((f) => f()); setUser(null) }
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut)
    return () => { left = true; window.clearTimeout(timer); window.removeEventListener(SERVER_STATE_EVENT, onState); window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut) }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const u = await api.login(email, password)
    await api.me() // Django rotates the CSRF token on login; fetch the new cookie.
    setUser(u)
    return u
  }, [])

  const signOut = useCallback(async () => {
    try { await api.logout() } finally { forget.forEach((f) => f()); setUser(null); await api.me().catch(() => null) }
  }, [])

  if (!ready && away) return (
    <div className="auth-loading"><div className="away" role="status"><span className="spinner" /><h1>Waiting for the server</h1><p>{away}</p>
      <small>This page opens by itself as soon as it answers.</small></div></div>
  )
  return <AuthContext.Provider value={{ user, ready, signIn, signOut, setUser }}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)

function Loading() {
  return <div className="auth-loading"><span className="spinner" /></div>
}

/** Route wrapper: signed-in users see the page, everyone else goes to /login (and comes back after). */
export function RequireAuth() {
  const { user, ready } = useAuth()
  const location = useLocation()
  if (!ready) return <Loading />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <Outlet />
}

/** v3.1.3: Stage 2 (LNV vs IPRS) open to this user – the admins only while it is being built (a server from before
 *  says nothing: open). */
export const useStage2 = () => useAuth().user?.stage2 !== false
/** v3.1.3: Stage 2 shown to this admin while the members do not see it – marked "Admins" where it opens. */
export const useStage2AdminsOnly = () => { const u = useAuth().user; return u?.stage2 !== false && !!u?.stage2_admins_only }

/** v3.1.3: route wrapper for the Stage 2 pages. */
export function RequireStage2() {
  if (!useStage2()) return <Navigate to="/" replace />
  return <Outlet />
}

/** Route wrapper for pages only admins (and the super admin) may open. */
export function RequireAdmin() {
  const { user } = useAuth()
  if (!user?.is_admin) return <Navigate to="/" replace />
  return <Outlet />
}
