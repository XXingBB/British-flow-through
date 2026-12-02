import { apiBase, isNative, platform } from './platform/runtime'
import { secureGet, secureSet, clientId } from './platform/secureStorage'

export interface User {
  id: number
  email: string
  nickname: string | null
  emailVerified: boolean
  examGoal: string | null
  targetScore: string | null
  examDate: string | null
  accent: string
  onboarded: boolean
  role?: string
}

export interface Word {
  id: string
  word: string
  phonetic: string
  pos: string
  meaning: string
  exam: string
  kind: string
  difficulty: string
  freq: number | null
  sets: number | null
  examHits: number
  type: string
  related: string
  tags: string[]
  isReview?: boolean
  status?: string
}

export interface WritingResult {
  score: number
  level: string
  overall: string
  dimensions: Record<string, number>
  sentences: { text: string; type: string; issue: string; suggestion: string }[]
  strengths: string[]
  improvements: string[]
  source: string
  band?: string
  upgradeTips?: string[]
}

const TOKEN_KEY = 'bft_token'
const SESSION_VERSION_KEY = 'bft_session_version'
export const getToken = () => localStorage.getItem(TOKEN_KEY)
const sessionVersion = () => localStorage.getItem(SESSION_VERSION_KEY) || ''
const writeToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY))
export const setToken = (t: string | null) => {
  // Login/logout changes identity; an access-token rotation does not.
  localStorage.setItem(SESSION_VERSION_KEY, crypto.randomUUID())
  writeToken(t)
}

function requestError(message: string, status?: number, code?: string) {
  return Object.assign(new Error(message), { status, code })
}

async function mobileRefresh(): Promise<Response> {
  const t = secureGet()
  if (!t) return new Response(null, { status: 401 })
  return fetch(apiBase() + '/mobile/v1/auth/refresh', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
    body: JSON.stringify({ operationId: crypto.randomUUID(), clientId: clientId() }),
  })
}

let refreshing: Promise<boolean> | null = null
let refreshingSession = ''
async function tryRefresh(originalSession: string): Promise<boolean> {
  if (!refreshing || refreshingSession !== originalSession) {
    refreshingSession = originalSession
    const pending = (isNative() ? mobileRefresh() : fetch(apiBase() + '/auth/refresh', { method: 'POST', credentials: 'include' }))
      .then(async (r) => {
        // A transport/server failure does not mean that the session expired.
        if (sessionVersion() !== originalSession) throw requestError('登录状态已更改，请重试', undefined, 'SESSION_CHANGED')
        if (r.status === 401 || r.status === 403) return false
        if (!r.ok) throw requestError('暂时无法验证登录状态，请稍后重试', r.status)
        const d = await r.json()
        if (sessionVersion() !== originalSession) throw requestError('登录状态已更改，请重试', undefined, 'SESSION_CHANGED')
        if (d.accessToken) { writeToken(d.accessToken); if (isNative() && d.refreshToken) secureSet(d.refreshToken); return true }
        throw requestError('登录服务响应异常，请重试')
      })
      .finally(() => { if (refreshing === pending) refreshing = null })
    refreshing = pending
  }
  return refreshing
}

async function request<T = any>(path: string, opts: { method?: string; body?: any; auth?: boolean; retry?: boolean } = {}): Promise<T> {
  const { method = 'GET', body, auth = true, retry = true } = opts
  const headers: Record<string, string> = {}
  const sessionToken = auth ? getToken() : null
  const originalSession = sessionVersion()
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth) {
    const t = sessionToken
    if (t) headers.Authorization = `Bearer ${t}`
  }
  let res: Response
  try {
    res = await fetch(apiBase() + path, {
      method, headers, credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw requestError(navigator.onLine ? '网络连接失败，请检查网络后重试' : '当前处于离线状态，请联网后重试', undefined, 'NETWORK_ERROR')
  }
  if (res.status === 401 && auth && retry) {
    if (sessionVersion() !== originalSession) throw requestError('登录状态已更改，请重试', undefined, 'SESSION_CHANGED')
    // Another parallel request may already have rotated this session's token.
    if (getToken() && getToken() !== sessionToken) return request<T>(path, { ...opts, retry: false })
    const ok = await tryRefresh(originalSession)
    if (ok) return request<T>(path, { ...opts, retry: false })
    setToken(null)
    window.dispatchEvent(new Event('bft:auth-expired'))
    throw requestError('登录已过期，请重新登录', 401, 'AUTH_EXPIRED')
  }
  let data: any = null
  try { data = await res.json() } catch {}
  if (auth && sessionVersion() !== originalSession) throw requestError('登录状态已更改，请重试', undefined, 'SESSION_CHANGED')
  if (!res.ok) {
    if (res.status === 401 && auth) {
      if (sessionVersion() === originalSession) {
        setToken(null)
        window.dispatchEvent(new Event('bft:auth-expired'))
      }
    }
    const err: any = new Error(data?.error || `请求失败(${res.status})`)
    err.code = data?.code
    err.status = res.status
    err.costPoints = data?.costPoints
    if (data?.code === 'INSUFFICIENT_POINTS' || data?.code === 'QUOTA') {
      window.dispatchEvent(new CustomEvent('bft:quota', { detail: { message: data?.error, costPoints: data?.costPoints } }))
    }
    throw err
  }
  if (auth && method !== 'GET') {
    // Learning rewards and purchases may change the balance on the current page.
    window.dispatchEvent(new CustomEvent('bft:points-changed', { detail: { balance: data?.balance } }))
  }
  return data as T
}

export const api = {
  get: <T = any>(p: string) => request<T>(p),
  post: <T = any>(p: string, body?: any) => request<T>(p, { method: 'POST', body }),
  put: <T = any>(p: string, body?: any) => request<T>(p, { method: 'PUT', body }),
  delete: <T = any>(p: string) => request<T>(p, { method: 'DELETE' }),
  auth: {
    sendCode: (email: string, purpose = 'register') => request('/auth/send-code', { method: 'POST', body: { email, purpose }, auth: false }),
    register: async (b: any) => {
      if (!isNative()) return request('/auth/register', { method: 'POST', body: b, auth: false })
      const r = await fetch(apiBase() + '/mobile/v1/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...b, clientId: clientId(), platform: platform() }) })
      const d: any = await r.json().catch(() => ({}))
      if (!r.ok) throw requestError(d.error || '注册失败', r.status, d.code)
      setToken(d.accessToken); secureSet(d.refreshToken); return d
    },
    login: async (b: any) => {
      if (!isNative()) return request('/auth/login', { method: 'POST', body: b, auth: false })
      const r = await fetch(apiBase() + '/mobile/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...b, clientId: clientId(), platform: platform() }) })
      const d: any = await r.json().catch(() => ({}))
      if (!r.ok) throw requestError(d.error || '登录失败', r.status, d.code)
      setToken(d.accessToken); secureSet(d.refreshToken); return d
    },
    me: () => request('/auth/me'),
    logout: async () => {
      if (isNative()) {
        const t = secureGet()
        try { if (t) await fetch(apiBase() + '/mobile/v1/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + t } }) } catch {}
        secureSet(null); setToken(null); return { ok: true }
      }
      return request('/auth/logout', { method: 'POST' })
    },
  },
}

export const EXAM_LABEL: Record<string, string> = {
  cet4: '大学英语四级', cet6: '大学英语六级', kaoyan: '考研英语', toefl: '托福', ielts: '雅思',
}
