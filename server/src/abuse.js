// 基础反作弊：提交频控（单次间隔 + 每分钟上限）
import { db } from './db.js'

export function antiSpam(userId, kind) {
  const now = Date.now()
  const last = db.prepare('SELECT created_at FROM submit_events WHERE user_id=? AND kind=? ORDER BY id DESC LIMIT 1').get(userId, kind)
  if (last && now - Number(last.created_at) < 5000) {
    return { ok: false, code: 'RATE_LIMIT', reason: '操作过于频繁，请 5 秒后再试' }
  }
  const cnt = db.prepare('SELECT COUNT(*) c FROM submit_events WHERE user_id=? AND created_at > ?').get(userId, now - 60000).c
  if (Number(cnt) >= 12) {
    return { ok: false, code: 'RATE_LIMIT', reason: '每分钟提交次数过多，请稍后再试' }
  }
  db.prepare('INSERT INTO submit_events (user_id, kind, created_at) VALUES (?,?,?)').run(userId, kind, now)
  return { ok: true }
}
