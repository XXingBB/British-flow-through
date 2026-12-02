// B 客户端离线存储抽象（Web 回退 localStorage；原生后续替换 SQLite 插件）
export function load<T = any>(key: string, def: T): T {
  try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : def } catch { return def }
}
export function save(key: string, val: any) {
  localStorage.setItem(key, JSON.stringify(val))
}
export function remove(key: string) { localStorage.removeItem(key) }
