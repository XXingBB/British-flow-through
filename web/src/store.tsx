import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react'
import { api, setToken, getToken, User } from './api'

interface AuthCtx {
  user: User | null
  loading: boolean
  login: (user: User, token: string) => void
  logout: () => Promise<void>
  refresh: () => Promise<void>
  setUser: (u: User) => void
  offline: boolean
  authError: string | null
}

const Ctx = createContext<AuthCtx>(null as any)
const SESSION_KEY = 'bft_last_session'

function cachedUser(): User | null {
  if (!getToken()) return null
  try {
    const u = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')
    return u && Number.isInteger(u.id) && typeof u.email === 'string' ? u : null
  } catch { return null }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, updateUser] = useState<User | null>(cachedUser)
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(!navigator.onLine)
  const [authError, setAuthError] = useState<string | null>(null)
  const sessionVersion = useRef(0)

  const setUser = useCallback((u: User) => {
    updateUser(u)
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(u)) } catch { /* Private browsing may disallow persistence. */ }
  }, [])

  const clearUser = useCallback(() => {
    sessionVersion.current++
    updateUser(null)
    localStorage.removeItem(SESSION_KEY)
    setAuthError(null)
  }, [])

  const refresh = useCallback(async () => {
    const version = sessionVersion.current
    try {
      const d = await api.auth.me()
      if (version !== sessionVersion.current) return
      setUser(d.user)
      setAuthError(null)
    } catch (e: any) {
      if (version !== sessionVersion.current) return
      if (e.status === 401 || e.status === 403 || !getToken()) clearUser()
      else {
        // Keep the last verified identity for the offline shell. Protected data
        // still requires server authentication; no successful action is fabricated.
        setAuthError(e.message || '暂时无法验证登录状态，请重试')
      }
    }
  }, [setUser, clearUser])

  useEffect(() => {
    ;(async () => {
      if (getToken()) await refresh()
      setLoading(false)
    })()
  }, [refresh])

  useEffect(() => {
    const online = () => { setOffline(false); if (getToken()) void refresh() }
    const offlineNow = () => setOffline(true)
    const expired = () => clearUser()
    const storageChanged = (event: StorageEvent) => {
      if (event.key === 'bft_token' || event.key === SESSION_KEY) {
        sessionVersion.current++
        if (!getToken()) clearUser()
        else { updateUser(cachedUser()); void refresh() }
      }
    }
    window.addEventListener('online', online)
    window.addEventListener('offline', offlineNow)
    window.addEventListener('bft:auth-expired', expired)
    window.addEventListener('storage', storageChanged)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offlineNow)
      window.removeEventListener('bft:auth-expired', expired)
      window.removeEventListener('storage', storageChanged)
    }
  }, [refresh, clearUser])

  const login = (u: User, token: string) => { sessionVersion.current++; setToken(token); setUser(u); setAuthError(null) }
  const logout = async () => {
    // Clear immediately; a slow logout request must not overwrite a newer login.
    setToken(null); clearUser()
    try { await api.auth.logout() } catch {}
  }

  return <Ctx.Provider value={{ user, loading, login, logout, refresh, setUser, offline, authError }}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
