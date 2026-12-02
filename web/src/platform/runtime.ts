// 平台运行时判定：Capacitor 原生或 Web
export function isNative(): boolean {
  try { const c = (window as any).Capacitor; return !!(c && typeof c.isNativePlatform === 'function' && c.isNativePlatform()) } catch { return false }
}
export function platform(): 'web' | 'android' | 'ios' {
  try { const c = (window as any).Capacitor; const p = c && typeof c.getPlatform === 'function' ? c.getPlatform() : 'web'; return p === 'android' || p === 'ios' ? p : 'web' } catch { return 'web' }
}
// API 根：原生使用 VITE_API_ORIGIN（不含 /api），Web 使用同源 /api
export function apiBase(): string {
  const origin = String((import.meta as any).env?.VITE_API_ORIGIN || '').replace(/\/$/, '')
  return isNative() && origin ? origin + '/api' : '/api'
}
// 网站 canonical origin：邀请链接、外部管理入口
export function webOrigin(): string {
  return String((import.meta as any).env?.VITE_WEB_ORIGIN || '') || location.origin
}
