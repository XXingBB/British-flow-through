import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { api, setToken, getToken, User } from './api'
import { isMobileApp, isNativeApp } from './platform'

interface AuthCtx {
  user: User | null
  loading: boolean
  login: (user: User, token: string) => void
  logout: () => Promise<void>
  forgetSession: () => void
  refresh: () => Promise<void>
  continueSession: (signal: AbortSignal) => Promise<void>
  setUser: (u: User) => void
  offline: boolean
  authError: string | null
}

const Ctx = createContext<AuthCtx>(null as any)
const SESSION_KEY = 'bft_last_session'

function isUser(value: unknown): value is User {
  if (!value || typeof value !== 'object') return false
  const { id, email, onboarded } = value as Partial<User>
  return Number.isInteger(id) && typeof email === 'string' && !!email && typeof onboarded === 'boolean'
}

function cachedUser(): User | null {
  if (!getToken()) return null
  try {
    const user = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')
    return isUser(user) ? user : null
  } catch { return null }
}

async function verifiedUser(signal?: AbortSignal) {
  const data = await api.auth.me(signal)
  if (!isUser(data?.user)) throw new Error('登录服务响应异常，请稍后重试')
  return data.user
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, updateUser] = useState<User | null>(() => isMobileApp ? null : cachedUser())
  const [loading, setLoading] = useState(!isMobileApp)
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
    try { localStorage.removeItem(SESSION_KEY) } catch { /* The local session is already cleared in memory. */ }
    setAuthError(null)
  }, [])

  const forgetSession = useCallback(() => {
    setToken(null)
    clearUser()
  }, [clearUser])

  const refresh = useCallback(async () => {
    const version = sessionVersion.current
    try {
      const verified = await verifiedUser()
      if (version !== sessionVersion.current) return
      setUser(verified)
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

  const continueSession = useCallback(async (signal: AbortSignal) => {
    const version = sessionVersion.current
    const verified = await verifiedUser(signal)
    if (signal.aborted || version !== sessionVersion.current) return
    setUser(verified)
    setAuthError(null)
  }, [setUser])

  useEffect(() => {
    if (isMobileApp) return
    let active = true
    const finishLoading = () => { if (active) setLoading(false) }
    const timeout = window.setTimeout(finishLoading, 6_000)
    const initialRefresh = getToken() ? refresh() : Promise.resolve()
    void initialRefresh.finally(() => { window.clearTimeout(timeout); finishLoading() })
    return () => { active = false; window.clearTimeout(timeout) }
  }, [refresh])

  const revalidateOnReconnect = !isMobileApp || !!user
  useEffect(() => {
    const online = () => { setOffline(false); if (revalidateOnReconnect && getToken()) void refresh() }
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
    if (!isMobileApp) window.addEventListener('storage', storageChanged)
    const resumeListener = isNativeApp ? CapacitorApp.addListener('resume', () => {
      if (navigator.onLine) online()
      else offlineNow()
    }).catch(() => undefined) : undefined
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offlineNow)
      window.removeEventListener('bft:auth-expired', expired)
      if (!isMobileApp) window.removeEventListener('storage', storageChanged)
      void resumeListener?.then(listener => listener?.remove()).catch(() => {})
    }
  }, [refresh, clearUser, revalidateOnReconnect])

  const login = (u: User, token: string) => {
    if (!isUser(u) || typeof token !== 'string' || !token.trim()) throw new Error('登录服务响应异常，请稍后重试')
    sessionVersion.current++
    setToken(token)
    setUser(u)
    setAuthError(null)
  }
  const logout = async () => {
    // Clear immediately; a slow logout request must not overwrite a newer login.
    forgetSession()
    try { await api.auth.logout() } catch {}
  }

  return <Ctx.Provider value={{ user, loading, login, logout, forgetSession, refresh, continueSession, setUser, offline, authError }}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
