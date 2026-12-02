// 移动认证：独立 session + refresh 轮换 + operation 恢复窗（A 层）
import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import config from './config.js'
import { db } from './db.js'
import { sha256 } from './auth.js'

const IDLE_MS = 90 * 86400000
const ABS_MS = 180 * 86400000
const REPLAY_MS = 5 * 60000

const encKey = () => crypto.createHash('sha256').update(config.jwt.secret).digest()
function encrypt(obj) {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv)
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()])
  return [iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join('.')
}
function decrypt(s) {
  const [i, t, d] = String(s).split('.')
  const dc = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(i, 'base64'))
  dc.setAuthTag(Buffer.from(t, 'base64'))
  return JSON.parse(Buffer.concat([dc.update(Buffer.from(d, 'base64')), dc.final()]).toString('utf8'))
}

export function signMobileAccess(user, sessionId, clientId) {
  return jwt.sign({ uid: user.id, email: user.email, sid: sessionId, cid: clientId, aud: 'mobile' }, config.jwt.secret, { expiresIn: '15m' })
}

export function registerClient(userId, clientId) {
  db.prepare('INSERT INTO mobile_clients (user_id, client_id) VALUES (?,?) ON CONFLICT (user_id, client_id) DO NOTHING').run(userId, clientId)
  const r = db.prepare('SELECT last_terminal_seq, expected_seq FROM mobile_clients WHERE user_id=? AND client_id=?').get(userId, clientId)
  return { lastTerminalSeq: String(r.last_terminal_seq), expectedSeq: String(r.expected_seq) }
}

export function createSession(user, clientId, platform = 'android') {
  const sid = crypto.randomUUID()
  const refresh = crypto.randomBytes(32).toString('hex')
  const now = Date.now()
  db.prepare(`INSERT INTO mobile_sessions (id, user_id, client_id, refresh_hash, idle_expires, absolute_expires, revoked) VALUES (?,?,?,?,?,?,0)`)
    .run(sid, user.id, clientId || '', sha256(refresh), now + IDLE_MS, now + ABS_MS)
  const cl = registerClient(user.id, clientId || '')
  return {
    sessionId: sid, clientId: clientId || '', platform,
    accessToken: signMobileAccess(user, sid, clientId || ''),
    accessExpiresAt: new Date(now + 15 * 60000).toISOString(),
    refreshToken: refresh,
    refreshExpiresAt: new Date(now + ABS_MS).toISOString(),
    expectedClientSeq: cl.expectedSeq,
  }
}

export function refreshSession(refreshToken, operationId, clientId) {
  const h = sha256(String(refreshToken || ''))
  const now = Date.now()
  let s = db.prepare('SELECT * FROM mobile_sessions WHERE refresh_hash=?').get(h)
  if (!s) {
    // 旧令牌已被同一 operation 轮换：命中恢复窗则重放原结果
    const row = db.prepare(`SELECT o.*, s.revoked FROM mobile_refresh_ops o JOIN mobile_sessions s ON s.id=o.session_id
      WHERE o.old_hash=? AND o.operation_id=?`).get(h, operationId)
    if (!row) return { error: 'REFRESH_INVALID', status: 401 }
    const reqHash = sha256(JSON.stringify({ clientId: clientId || '', operationId, oldHash: h }))
    if (row.request_hash !== reqHash) return { error: 'IDEMPOTENCY_CONFLICT', status: 409 }
    if (Number(row.replay_until) < now) return { error: 'REFRESH_RECOVERY_EXPIRED', status: 409 }
    if (row.revoked) return { error: 'REFRESH_INVALID', status: 401 }
    return { ok: true, response: decrypt(row.response_enc) }
  }
  if (!s || s.revoked) return { error: 'REFRESH_INVALID', status: 401 }
  if (clientId && s.client_id && s.client_id !== clientId) return { error: 'CLIENT_STATE_MISMATCH', status: 409 }
  if (Number(s.absolute_expires) < now || Number(s.idle_expires) < now) return { error: 'REFRESH_INVALID', status: 401 }

  const reqHash = sha256(JSON.stringify({ clientId: clientId || s.client_id, operationId, oldHash: h }))
  const op = db.prepare('SELECT * FROM mobile_refresh_ops WHERE session_id=? AND operation_id=?').get(s.id, operationId)
  if (op) {
    if (op.old_hash !== h || op.request_hash !== reqHash) return { error: 'IDEMPOTENCY_CONFLICT', status: 409 }
    if (Number(op.replay_until) < now) return { error: 'REFRESH_RECOVERY_EXPIRED', status: 409 }
    return { ok: true, response: decrypt(op.response_enc) }
  }

  const user = db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id)
  if (!user) return { error: 'ACCOUNT_UNAVAILABLE', status: 403 }
  const newRefresh = crypto.randomBytes(32).toString('hex')
  const resp = {
    sessionId: s.id, clientId: s.client_id,
    accessToken: signMobileAccess(user, s.id, s.client_id),
    accessExpiresAt: new Date(now + 15 * 60000).toISOString(),
    refreshToken: newRefresh,
    refreshExpiresAt: new Date(now + ABS_MS).toISOString(),
  }
  db.exec('BEGIN')
  try {
    db.prepare("UPDATE mobile_sessions SET refresh_hash=?, idle_expires=?, last_used_at=to_char(now(),'YYYY-MM-DD HH24:MI:SS') WHERE id=?").run(sha256(newRefresh), now + IDLE_MS, s.id)
    db.prepare('INSERT INTO mobile_refresh_ops (session_id, operation_id, old_hash, request_hash, response_enc, replay_until) VALUES (?,?,?,?,?,?)')
      .run(s.id, operationId, h, reqHash, encrypt(resp), now + REPLAY_MS)
    db.exec('COMMIT')
  } catch (e) { db.exec('ROLLBACK'); return { error: 'INTERNAL_ERROR', status: 500 } }
  return { ok: true, response: resp }
}

export function logoutSession(refreshToken) {
  const h = sha256(String(refreshToken || ''))
  const s = db.prepare('SELECT id FROM mobile_sessions WHERE refresh_hash=?').get(h)
  if (s) {
    db.prepare('UPDATE mobile_sessions SET revoked=1 WHERE id=?').run(s.id)
    db.prepare('DELETE FROM mobile_refresh_ops WHERE session_id=?').run(s.id)
  }
  return { ok: true }
}

export function capabilities() {
  return {
    protocolVersion: 1, minAppVersion: '0.1.0', serverTime: new Date().toISOString(),
    timezone: 'Asia/Shanghai', mobileSync: false,
    limits: { maxEvents: 100, maxBytes: 262144, pageMaxRevisions: 20, snapshotPage: 500 },
    providers: { wechat: false, alipay: false },
  }
}
