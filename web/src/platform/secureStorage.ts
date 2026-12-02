// 移动端凭据存储抽象。
// TODO(M1): 原生端替换为 Keychain/Keystore 安全存储插件；Web 端继续使用现有 localStorage 会话。
const REFRESH_KEY = 'bft_mobile_refresh'
const CLIENT_KEY = 'bft_client_id'

export function secureGet(): string | null { try { return localStorage.getItem(REFRESH_KEY) } catch { return null } }
export function secureSet(v: string | null) { try { v ? localStorage.setItem(REFRESH_KEY, v) : localStorage.removeItem(REFRESH_KEY) } catch {} }
export function clientId(): string {
  try {
    let c = localStorage.getItem(CLIENT_KEY)
    if (!c) { c = crypto.randomUUID(); localStorage.setItem(CLIENT_KEY, c) }
    return c
  } catch { return crypto.randomUUID() }
}
