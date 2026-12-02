import express from 'express'
import bcrypt from 'bcryptjs'
import { db } from '../db.js'
import config from '../config.js'
import { sendCodeEmail, smtpConfigured } from '../mailer.js'
import * as RW from '../rewards.js'
import { ipOf } from '../geo.js'
import {
  signAccess, issueRefresh, rotateRefresh, revokeRefresh, setRefreshCookie,
  sanitizeUser, requireAuth,
} from '../auth.js'

const router = express.Router()
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function genCode() {
  return String(Math.floor(100000 + Math.random() * 900000))
}

// 发送验证码
router.post('/send-code', async (req, res) => {
  const { email, purpose = 'register' } = req.body || {}
  if (typeof email !== 'string' || !EMAIL_RE.test(email)) return res.status(400).json({ error: '邮箱格式不正确' })
  if (!['register', 'reset'].includes(purpose)) return res.status(400).json({ error: '验证码用途不正确' })

  const last = db.prepare('SELECT * FROM email_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1').get(email)
  if (last && Date.now() - last.created_at < 60 * 1000) {
    return res.status(429).json({ error: '发送太频繁，请 60 秒后再试' })
  }
  if (purpose === 'register') {
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email)
    if (exists) return res.status(409).json({ error: '该邮箱已注册，请直接登录' })
  }

  const code = genCode()
  const now = Date.now()
  db.prepare('INSERT INTO email_codes (email, code, purpose, expires_at, used, created_at) VALUES (?,?,?,?,0,?)')
    .run(email, code, purpose, now + 10 * 60 * 1000, now)

  let sent = false
  let devCode
  try {
    if (!smtpConfigured()) throw new Error('SMTP_NOT_CONFIGURED')
    await sendCodeEmail(email, code, purpose)
    sent = true
  } catch (e) {
    console.warn('[mail] send failed:', e.message)
    if (config.devShowCode) devCode = code
  }
  res.json({ ok: true, sent, devCode, message: sent ? '验证码已发送到邮箱，请查收' : '邮件发送失败，已返回测试验证码（开发模式）' })
})

// 注册
router.post('/register', (req, res) => {
  const { email, code, password, nickname, inviteCode } = req.body || {}
  if (typeof email !== 'string' || !EMAIL_RE.test(email)) return res.status(400).json({ error: '邮箱格式不正确' })
  if (!code) return res.status(400).json({ error: '请输入验证码' })
  if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: '密码至少 6 位' })
  if (nickname != null && typeof nickname !== 'string') return res.status(400).json({ error: '昵称必须为文本' })

  const rec = db.prepare('SELECT * FROM email_codes WHERE email = ? AND purpose = ? AND used = 0 ORDER BY created_at DESC LIMIT 1')
    .get(email, 'register')
  if (!rec) return res.status(400).json({ error: '请先获取验证码' })
  if (rec.expires_at < Date.now()) return res.status(400).json({ error: '验证码已过期，请重新获取' })
  if (rec.code !== String(code)) return res.status(400).json({ error: '验证码不正确' })

  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email)
  if (exists) return res.status(409).json({ error: '该邮箱已注册' })

  const hash = bcrypt.hashSync(password, 10)
  const info = db.prepare('INSERT INTO users (email, password_hash, nickname, email_verified) VALUES (?,?,?,1)')
    .run(email, hash, nickname || email.split('@')[0])
  db.prepare('UPDATE email_codes SET used = 1 WHERE id = ?').run(rec.id)
  try { const ip = ipOf(req); db.prepare("UPDATE users SET register_ip=?, last_ip=?, last_login_at=to_char(now(),'YYYY-MM-DD HH24:MI:SS') WHERE id=?").run(ip, ip, info.lastInsertRowid) } catch {}

  // 邀请码：绑定邀请人并发放奖励
  if (inviteCode) {
    const inv = db.prepare('SELECT id FROM users WHERE invite_code=?').get(String(inviteCode).trim())
    if (inv && inv.id !== info.lastInsertRowid) {
      db.prepare('UPDATE users SET invited_by=? WHERE id=?').run(inv.id, info.lastInsertRowid)
      RW.awardInvite(inv.id, info.lastInsertRowid, String(inviteCode).trim())
    }
  }

  // 新用户注册赠送 100 积分（纯积分制，无会员）
  try { RW.addPoints(info.lastInsertRowid, { action: 'welcome', points: 100, note: '新用户注册赠送' }) } catch {}

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)
  const accessToken = signAccess(user)
  setRefreshCookie(res, issueRefresh(user.id))
  res.json({ user: sanitizeUser(user), accessToken })
})

// 登录
router.post('/login', (req, res) => {
  const { email, password } = req.body || {}
  if (typeof email !== 'string' || !EMAIL_RE.test(email) || typeof password !== 'string' || !password) return res.status(400).json({ error: '请输入邮箱和密码' })
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: '邮箱或密码错误' })
  }
  const accessToken = signAccess(user)
  setRefreshCookie(res, issueRefresh(user.id))
  try { const ip = ipOf(req); db.prepare("UPDATE users SET last_ip=?, last_login_at=to_char(now(),'YYYY-MM-DD HH24:MI:SS') WHERE id=?").run(ip, user.id) } catch {}
  res.json({ user: sanitizeUser(user), accessToken })
})

// 刷新令牌
router.post('/refresh', (req, res) => {
  const raw = req.cookies?.bft_rt
  const r = rotateRefresh(raw)
  if (!r) return res.status(401).json({ error: '登录状态失效，请重新登录' })
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.userId)
  if (!user) return res.status(401).json({ error: '用户不存在' })
  setRefreshCookie(res, r.raw)
  res.json({ user: sanitizeUser(user), accessToken: signAccess(user) })
})

router.post('/logout', (req, res) => {
  revokeRefresh(req.cookies?.bft_rt)
  res.clearCookie('bft_rt', { path: '/api/auth' })
  res.json({ ok: true })
})

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) })
})

export default router
