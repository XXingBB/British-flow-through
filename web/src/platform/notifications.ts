// 本地每日提醒：Capacitor LocalNotifications 优先，Web 仅请求权限并记录偏好（无法后台定时）
const KEY = 'bft_reminder_pref'
function plugin(): any { try { return (window as any).Capacitor?.Plugins?.LocalNotifications } catch { return null } }

export function getReminder(): { enabled: boolean; hour: number; minute: number } {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v) return v } catch {}
  return { enabled: false, hour: 20, minute: 30 }
}
function save(v: any) { try { localStorage.setItem(KEY, JSON.stringify(v)) } catch {} }

export async function enableReminder(hour: number, minute: number): Promise<{ ok: boolean; reason?: string; webFallback?: boolean }> {
  const p = plugin()
  if (p) {
    try {
      const perm = await p.requestPermissions()
      if (perm?.display !== 'granted') return { ok: false, reason: 'permission' }
      await p.cancel({ notifications: [{ id: 1001 }] }).catch(() => {})
      await p.schedule({ notifications: [{ id: 1001, title: 'British Flow Through', body: '该学习啦，继续今天的英语练习', schedule: { on: { hour, minute }, allowWhileIdle: true } }] })
      save({ enabled: true, hour, minute })
      return { ok: true }
    } catch (e: any) { return { ok: false, reason: String(e.message || e) } }
  }
  if ('Notification' in window) {
    const perm = await Notification.requestPermission()
    if (perm !== 'granted') return { ok: false, reason: 'permission' }
    save({ enabled: true, hour, minute })
    return { ok: true, webFallback: true }
  }
  return { ok: false, reason: 'unsupported' }
}

export async function disableReminder(): Promise<{ ok: boolean }> {
  const p = plugin()
  if (p) { try { await p.cancel({ notifications: [{ id: 1001 }] }) } catch {} }
  save({ enabled: false, hour: 20, minute: 30 })
  return { ok: true }
}
