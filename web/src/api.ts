import { sendApi } from './apiTransport'
import { isNativeApp } from './platform'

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
  references?: Reference[]
}

export interface Reference {
  sourceFile: string
  snippet: string
  score?: number
}

const TOKEN_KEY = 'bft_token'
const SESSION_VERSION_KEY = 'bft_session_version'
let memoryToken: string | null = null
let memorySessionVersion = ''
let storageUnavailable = false
let fallbackVersion = 0

function readAuthStorage(key: string, fallback: string | null) {
  if (!storageUnavailable) {
    try { return localStorage.getItem(key) } catch { storageUnavailable = true }
  }
  return fallback
}

function writeAuthStorage(key: string, value: string | null) {
  if (storageUnavailable) return
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch { storageUnavailable = true }
}

export function getToken() {
  memoryToken = readAuthStorage(TOKEN_KEY, memoryToken)
  return memoryToken
}

function sessionVersion() {
  memorySessionVersion = readAuthStorage(SESSION_VERSION_KEY, memorySessionVersion) || ''
  return memorySessionVersion
}

function writeToken(token: string | null) {
  memoryToken = token
  writeAuthStorage(TOKEN_KEY, token)
}

export const setToken = (t: string | null) => {
  // Login/logout changes identity; an access-token rotation does not.
  memorySessionVersion = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}-${++fallbackVersion}`
  writeAuthStorage(SESSION_VERSION_KEY, memorySessionVersion)
  writeToken(t)
}

function requestError(message: string, status?: number, code?: string) {
  return Object.assign(new Error(message), { status, code })
}

function networkError() {
  return requestError(navigator.onLine ? '网络连接失败，请检查网络后重试' : '当前处于离线状态，请联网后重试', undefined, 'NETWORK_ERROR')
}

function checkCancelled(signal?: AbortSignal) {
  if (signal?.aborted) throw requestError('登录验证已取消', undefined, 'SESSION_CANCELLED')
}

function checkSession(original: string) {
  if (sessionVersion() !== original) throw requestError('登录状态已更改，请重试', undefined, 'SESSION_CHANGED')
}

let refreshing: Promise<boolean> | null = null
let refreshingSession = ''

// Order native cookie mutations so a late refresh or logout cannot replace a newer login.
let nativeSessionRequest: Promise<unknown> = Promise.resolve()
function sendSession(path: string, options: Parameters<typeof sendApi>[1], originalSession?: string) {
  if (!isNativeApp) return sendApi(path, options)
  const pending = nativeSessionRequest.then(() => {
    checkCancelled(options.signal)
    if (originalSession !== undefined) checkSession(originalSession)
    return sendApi(path, options)
  })
  nativeSessionRequest = pending.catch(() => {})
  return pending
}

async function tryRefresh(originalSession: string): Promise<boolean> {
  if (!refreshing || refreshingSession !== originalSession) {
    refreshingSession = originalSession
    const pending = sendSession('/auth/refresh', { method: 'POST' }, originalSession)
      .catch(() => { checkSession(originalSession); throw networkError() })
      .then(async (r) => {
        // A transport/server failure does not mean that the session expired.
        checkSession(originalSession)
        if (r.status === 401 || r.status === 403) return false
        if (!r.ok) throw requestError('暂时无法验证登录状态，请稍后重试', r.status)
        const d = await r.json()
        checkSession(originalSession)
        if (typeof d?.accessToken === 'string' && d.accessToken) { writeToken(d.accessToken); return true }
        throw requestError('登录服务响应异常，请重试')
      })
      .finally(() => { if (refreshing === pending) refreshing = null })
    refreshing = pending
  }
  return refreshing
}

async function request<T = any>(path: string, opts: { method?: string; body?: any; auth?: boolean; retry?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const { method = 'GET', body, auth = true, retry = true, signal } = opts
  checkCancelled(signal)
  const headers: Record<string, string> = {}
  const sessionToken = auth ? getToken() : null
  const originalSession = sessionVersion()
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth) {
    const t = sessionToken
    if (t) headers.Authorization = `Bearer ${t}`
  }
  let res: Awaited<ReturnType<typeof sendApi>>
  try {
    const send = path === '/auth/login' || path === '/auth/register' || path === '/auth/logout' ? sendSession : sendApi
    res = await send(path, { method, headers, body, signal })
  } catch {
    checkCancelled(signal)
    throw networkError()
  }
  checkCancelled(signal)
  if (res.status === 401 && auth && retry) {
    checkSession(originalSession)
    // Another parallel request may already have rotated this session's token.
    if (getToken() && getToken() !== sessionToken) return request<T>(path, { ...opts, retry: false })
    const ok = await tryRefresh(originalSession)
    checkCancelled(signal)
    checkSession(originalSession)
    if (ok) return request<T>(path, { ...opts, retry: false })
    setToken(null)
    window.dispatchEvent(new Event('bft:auth-expired'))
    throw requestError('登录已过期，请重新登录', 401, 'AUTH_EXPIRED')
  }
  let data: any = null
  try { data = await res.json() } catch {}
  checkCancelled(signal)
  if (auth) checkSession(originalSession)
  if (!res.ok) {
    if (res.status === 401 && auth) {
      if (sessionVersion() === originalSession) {
        setToken(null)
        window.dispatchEvent(new Event('bft:auth-expired'))
      }
    }
    const quota = data?.code === 'INSUFFICIENT_POINTS' || data?.code === 'QUOTA'
    const message = isNativeApp && quota ? '积分不足，可在积分中心查看余额和获取方式。' : data?.error
    const err: any = new Error(message || `请求失败(${res.status})`)
    err.code = data?.code
    err.status = res.status
    err.costPoints = data?.costPoints
    if (quota) {
      window.dispatchEvent(new CustomEvent('bft:quota', { detail: { message, costPoints: data?.costPoints } }))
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
    register: (b: any, signal?: AbortSignal) => request('/auth/register', { method: 'POST', body: b, auth: false, signal }),
    login: (b: any, signal?: AbortSignal) => request('/auth/login', { method: 'POST', body: b, auth: false, signal }),
    me: (signal?: AbortSignal) => request('/auth/me', { signal }),
    logout: () => request('/auth/logout', { method: 'POST', auth: !isNativeApp }),
  },
}

export const EXAM_LABEL: Record<string, string> = {
  cet4: '大学英语四级', cet6: '大学英语六级', kaoyan: '考研英语', toefl: '托福', ielts: '雅思',
}
