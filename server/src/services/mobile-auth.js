// 移动认证服务（B2）——适配 M0 终态 schema（0002_mobile_schema.sql）
// 独立移动 Bearer 会话：Access 15m（内存侧），Refresh 轮换 + 5 分钟 operation 恢复窗。
// 注意：本服务运行在主线程（短事务，走 db.js 同步门面）；批量同步/快照在 Worker 执行。
import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import config from '../config.js'
import { db } from '../db.js'
import { sha256 } from '../auth.js'

const ACCESS_MS = 15 * 60 * 1000
const IDLE_INTERVAL = "90 days"
const ABS_INTERVAL = "180 days"
const REPLAY_INTERVAL = "5 minutes"
const RESPONSE_KEY_VERSION = '1'

const encKey = () => crypto.createHash('sha256').update(process.env.MOBILE_RESPONSE_KEY || config.jwt.secret).digest()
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export function isValidClientId(id) { return UUID_RE.test(String(id || '')) }

export function signMobileAccess(user, sessionId, clientId) {
  return jwt.sign({ uid: user.id, email: user.email, sid: sessionId, cid: clientId, aud: 'mobile' }, config.jwt.secret, { expiresIn: '15m' })
}

export function registerClient(userId, clientId) {
  db.prepare('INSERT INTO mobile_clients (user_id, client_id) VALUES (?,?) ON CONFLICT (user_id, client_id) DO NOTHING').run(userId, clientId)
  const r = db.prepare('SELECT last_terminal_seq FROM mobile_clients WHERE user_id=? AND client_id=?').get(userId, clientId)
  const last = Number(r?.last_terminal_seq || 0)
  return { lastTerminalSeq: String(last), expectedSeq: String(last + 1) }
}

export function createSession(user, clientId, platform = 'android') {
  const sid = crypto.randomUUID()
  const refresh = crypto.randomBytes(32).toString('hex')
  const now = Date.now()
  db.prepare(`INSERT INTO mobile_sessions (id, user_id, client_id, current_refresh_hash, idle_expires_at, absolute_expires_at)
    VALUES (?,?,?,?, now() + interval '${IDLE_INTERVAL}', now() + interval '${ABS_INTERVAL}')`)
    .run(sid, user.id, clientId, sha256(refresh))
  const cl = registerClient(user.id, clientId)
  return {
    user: undefined, // 由路由填充 sanitizeUser
    sessionId: sid,
    clientId,
    platform,
    accessToken: signMobileAccess(user, sid, clientId),
    accessExpiresAt: new Date(now + ACCESS_MS).toISOString(),
    refreshToken: refresh,
    refreshExpiresAt: new Date(now + 180 * 86400000).toISOString(),
    businessTimezone: 'Asia/Shanghai',
    expectedClientSeq: cl.expectedSeq,
    protocolVersion: 1,
  }
}

export function refreshSession(refreshToken, operationId, clientId) {
  if (!operationId) return { error: 'INVALID_REQUEST', status: 400 }
  const h = sha256(String(refreshToken || ''))
  const s = db.prepare(`SELECT *, (revoked_at IS NULL) AS active, (absolute_expires_at > now()) AS abs_ok, (idle_expires_at > now()) AS idle_ok
    FROM mobile_sessions WHERE current_refresh_hash=?`).get(h)

  // 旧令牌已被同 operation 轮换：命中恢复窗则重放原结果
  if (!s) {
    const row = db.prepare(`SELECT o.*, s.revoked_at, (o.replay_until > now()) AS replay_ok
      FROM mobile_refresh_operations o JOIN mobile_sessions s ON s.id=o.session_id
      WHERE o.old_refresh_hash=? AND o.operation_id=?`).get(h, operationId)
    if (!row) {
      const consumed = db.prepare('SELECT session_id FROM mobile_refresh_operations WHERE old_refresh_hash=? LIMIT 1').get(h)
      if (consumed) return { error: 'REFRESH_ALREADY_ROTATED', status: 409 }
      return { error: 'REFRESH_INVALID', status: 401 }
    }
    const reqHash = sha256(JSON.stringify({ clientId: clientId || '', operationId, oldHash: h }))
    if (row.request_hash !== reqHash) return { error: 'IDEMPOTENCY_CONFLICT', status: 409 }
    if (!row.replay_ok) return { error: 'REFRESH_RECOVERY_EXPIRED', status: 409 }
    if (row.revoked_at) return { error: 'REFRESH_INVALID', status: 401 }
    try { return { ok: true, response: decrypt(row.encrypted_response) } } catch { return { error: 'INTERNAL_ERROR', status: 500 } }
  }
  if (!s.active) return { error: 'SESSION_REVOKED', status: 401 }
  if (clientId && String(s.client_id) !== String(clientId)) return { error: 'CLIENT_STATE_MISMATCH', status: 409 }
  if (!s.abs_ok || !s.idle_ok) return { error: 'REFRESH_INVALID', status: 401 }

  const reqHash = sha256(JSON.stringify({ clientId: clientId || s.client_id, operationId, oldHash: h }))
  const op = db.prepare('SELECT *, (replay_until > now()) AS replay_ok FROM mobile_refresh_operations WHERE session_id=? AND operation_id=?').get(s.id, operationId)
  if (op) {
    if (op.old_refresh_hash !== h || op.request_hash !== reqHash) return { error: 'IDEMPOTENCY_CONFLICT', status: 409 }
    if (!op.replay_ok) return { error: 'REFRESH_RECOVERY_EXPIRED', status: 409 }
    try { return { ok: true, response: decrypt(op.encrypted_response) } } catch { return { error: 'INTERNAL_ERROR', status: 500 } }
  }

  const user = db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id)
  if (!user) return { error: 'ACCOUNT_UNAVAILABLE', status: 403 }
  const newRefresh = crypto.randomBytes(32).toString('hex')
  const now = Date.now()
  const resp = {
    sessionId: s.id,
    clientId: s.client_id,
    accessToken: signMobileAccess(user, s.id, s.client_id),
    accessExpiresAt: new Date(now + ACCESS_MS).toISOString(),
    refreshToken: newRefresh,
    refreshExpiresAt: new Date(now + 180 * 86400000).toISOString(),
    businessTimezone: 'Asia/Shanghai',
    protocolVersion: 1,
  }
  try {
    db.transaction(() => {
      db.prepare(`UPDATE mobile_sessions SET current_refresh_hash=?, idle_expires_at=now() + interval '${IDLE_INTERVAL}', last_used_at=now() WHERE id=?`).run(sha256(newRefresh), s.id)
      db.prepare(`INSERT INTO mobile_refresh_operations (session_id, operation_id, old_refresh_hash, request_hash, encrypted_response, response_key_version, replay_until)
        VALUES (?,?,?,?,?,?, now() + interval '${REPLAY_INTERVAL}')`)
        .run(s.id, operationId, h, reqHash, encrypt(resp), RESPONSE_KEY_VERSION)
    })
  } catch (e) { return { error: 'INTERNAL_ERROR', status: 500 } }
  return { ok: true, response: resp }
}

export function logoutSession(refreshToken) {
  const h = sha256(String(refreshToken || ''))
  let s = db.prepare('SELECT id FROM mobile_sessions WHERE current_refresh_hash=?').get(h)
  if (!s) {
    const o = db.prepare('SELECT session_id FROM mobile_refresh_operations WHERE old_refresh_hash=? ORDER BY created_at DESC LIMIT 1').get(h)
    if (o) s = { id: o.session_id }
  }
  if (s) {
    db.prepare('UPDATE mobile_sessions SET revoked_at=now() WHERE id=? AND revoked_at IS NULL').run(s.id)
    db.prepare('DELETE FROM mobile_refresh_operations WHERE session_id=?').run(s.id)
  }
  return { ok: true }
}

export function capabilities() {
  let epoch = 1
  try { epoch = Number(db.prepare('SELECT epoch FROM mobile_catalog_state WHERE singleton=TRUE').get()?.epoch || 1) } catch {}
  return {
    protocolVersion: 1,
    supportedProtocolVersions: [1],
    mobileAuthEnabled: true,
    mobileSyncEnabled: true,
    minAppVersion: { android: '0.1.0', ios: '0.1.0' },
    serverTime: new Date().toISOString(),
    businessTimezoneDefault: 'Asia/Shanghai',
    catalogEpoch: String(epoch),
    packSchemaVersions: [1],
    eventSchemaVersions: [1],
    limits: { eventsPerBatch: 100, eventBytesPerBatch: 262144, changeRevisionsPerPage: 20, snapshotRowsPerPage: 500 },
    policy: { refreshRecoverySeconds: 300, snapshotTtlSeconds: 900, deltaRetentionDays: 90 },
  }
}

// 受保护移动接口中间件：校验 mobile aud + session 未撤销 + clientId 匹配
export function requireMobileAuth(req, res, next) {
  const h = req.headers.authorization || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : null
  if (!token) return res.status(401).json({ error: '未登录', code: 'ACCESS_EXPIRED' })
  let payload
  try { payload = jwt.verify(token, config.jwt.secret) } catch { return res.status(401).json({ error: '登录已过期', code: 'ACCESS_EXPIRED' }) }
  if (payload.aud !== 'mobile') return res.status(401).json({ error: '会话类型不正确', code: 'ACCESS_EXPIRED' })
  const s = db.prepare(`SELECT id, user_id, client_id, (revoked_at IS NULL) AS active, (absolute_expires_at > now()) AS alive FROM mobile_sessions WHERE id=?`).get(payload.sid)
  if (!s || !s.active || !s.alive) return res.status(401).json({ error: '会话已失效，请重新登录', code: 'SESSION_REVOKED' })
  if (String(s.client_id) !== String(payload.cid)) return res.status(409).json({ error: 'clientId 与会话不一致', code: 'CLIENT_STATE_MISMATCH' })
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.uid)
  if (!user) return res.status(401).json({ error: '用户不存在', code: 'ACCOUNT_UNAVAILABLE' })
  req.user = user
  req.mobile = { sessionId: s.id, clientId: s.client_id }
  next()
}
