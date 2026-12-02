import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import config from './config.js'
import { db } from './db.js'

export function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex')
}

export function signAccess(user) {
  return jwt.sign({ uid: user.id, email: user.email }, config.jwt.secret, { expiresIn: config.jwt.expiresIn })
}

export function issueRefresh(userId) {
  const raw = crypto.randomBytes(48).toString('hex')
  const exp = Date.now() + config.jwt.refreshDays * 24 * 60 * 60 * 1000
  db.prepare('INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_at) VALUES (?,?,?,?)')
    .run(userId, sha256(raw), exp, Date.now())
  return raw
}

export function rotateRefresh(raw) {
  if (typeof raw !== 'string' || !raw) return null
  return db.transaction(() => {
    const row = db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ? AND revoked = 0 FOR UPDATE').get(sha256(raw))
    if (!row || row.expires_at < Date.now()) return null
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE id = ?').run(row.id)
    const newRaw = issueRefresh(row.user_id)
    return { userId: row.user_id, raw: newRaw }
  })
}

export function revokeRefresh(raw) {
  if (typeof raw !== 'string' || !raw) return
  db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?').run(sha256(raw))
}

export function setRefreshCookie(res, raw) {
  res.cookie('bft_rt', raw, {
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    maxAge: config.jwt.refreshDays * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  })
}

export function sanitizeUser(u) {
  if (!u) return null
  return {
    id: u.id, email: u.email, nickname: u.nickname,
    emailVerified: !!u.email_verified,
    examGoal: u.exam_goal, targetScore: u.target_score, examDate: u.exam_date,
    accent: u.accent, onboarded: !!u.onboarded, createdAt: u.created_at,
    role: u.role || 'user',
  }
}

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : null
  if (!token) return res.status(401).json({ error: '未登录' })
  try {
    const payload = jwt.verify(token, config.jwt.secret)
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.uid)
    if (!user) return res.status(401).json({ error: '用户不存在' })
    req.user = user
    next()
  } catch {
    return res.status(401).json({ error: '登录已过期，请重新登录' })
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: '无管理员权限' })
  next()
}
