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
export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY))

let refreshing: Promise<boolean> | null = null
async function tryRefresh(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) return false
        const d = await r.json()
        if (d.accessToken) { setToken(d.accessToken); return true }
        return false
      })
      .catch(() => false)
      .finally(() => setTimeout(() => (refreshing = null), 100))
  }
  return refreshing
}

async function request<T = any>(path: string, opts: { method?: string; body?: any; auth?: boolean; retry?: boolean } = {}): Promise<T> {
  const { method = 'GET', body, auth = true, retry = true } = opts
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth) {
    const t = getToken()
    if (t) headers.Authorization = `Bearer ${t}`
  }
  const res = await fetch('/api' + path, {
    method, headers, credentials: 'include',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401 && auth && retry) {
    const ok = await tryRefresh()
    if (ok) return request<T>(path, { ...opts, retry: false })
    setToken(null)
    if (!location.pathname.startsWith('/login')) location.href = '/login'
    throw new Error('未登录')
  }
  let data: any = null
  try { data = await res.json() } catch {}
  if (!res.ok) {
    const err: any = new Error(data?.error || `请求失败(${res.status})`)
    err.code = data?.code
    err.status = res.status
    err.costPoints = data?.costPoints
    if (data?.code === 'INSUFFICIENT_POINTS' || data?.code === 'QUOTA') {
      window.dispatchEvent(new CustomEvent('bft:quota', { detail: { message: data?.error, costPoints: data?.costPoints } }))
    }
    throw err
  }
  return data as T
}

export const api = {
  get: <T = any>(p: string) => request<T>(p),
  post: <T = any>(p: string, body?: any) => request<T>(p, { method: 'POST', body }),
  put: <T = any>(p: string, body?: any) => request<T>(p, { method: 'PUT', body }),
  auth: {
    sendCode: (email: string, purpose = 'register') => request('/auth/send-code', { method: 'POST', body: { email, purpose }, auth: false }),
    register: (b: any) => request('/auth/register', { method: 'POST', body: b, auth: false }),
    login: (b: any) => request('/auth/login', { method: 'POST', body: b, auth: false }),
    me: () => request('/auth/me'),
    logout: () => request('/auth/logout', { method: 'POST' }),
  },
}

export const EXAM_LABEL: Record<string, string> = {
  cet4: '大学英语四级', cet6: '大学英语六级', kaoyan: '考研英语', toefl: '托福', ielts: '雅思',
}
