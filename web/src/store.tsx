import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react'
import { api, setToken, getToken, User } from './api'

interface AuthCtx {
  user: User | null
  loading: boolean
  login: (user: User, token: string) => void
  logout: () => Promise<void>
  refresh: () => Promise<void>
  setUser: (u: User) => void
}

const Ctx = createContext<AuthCtx>(null as any)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const d = await api.auth.me()
      setUser(d.user)
    } catch {
      setUser(null)
    }
  }, [])

  useEffect(() => {
    ;(async () => {
      if (getToken()) await refresh()
      setLoading(false)
    })()
  }, [refresh])

  const login = (u: User, token: string) => { setToken(token); setUser(u) }
  const logout = async () => { try { await api.auth.logout() } catch {}; setToken(null); setUser(null) }

  return <Ctx.Provider value={{ user, loading, login, logout, refresh, setUser }}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
