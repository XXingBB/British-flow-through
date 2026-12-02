import express from 'express'
import bcrypt from 'bcryptjs'
import { db } from '../db.js'
import { sanitizeUser, requireAuth } from '../auth.js'
import * as RW from '../rewards.js'
import { capabilities, createSession, refreshSession, logoutSession, registerClient } from '../mobile-auth.js'
import { packList, packManifest, packChunk, pushEvents, syncState, changes, createSnapshot, snapshotPage } from '../mobile-sync.js'

const router = express.Router()
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

router.get('/capabilities', (req, res) => res.json(capabilities()))

router.post('/auth/login', (req, res) => {
  const { email, password, clientId = '', platform = 'android' } = req.body || {}
  if (!EMAIL_RE.test(email || '') || !password) return res.status(400).json({ error: '请输入邮箱和密码', code: 'INVALID_REQUEST' })
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email)
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: '邮箱或密码错误', code: 'REFRESH_INVALID' })
  try {
    const s = createSession(user, clientId, platform)
    res.json({ user: sanitizeUser(user), ...s })
  } catch (e) { res.status(500).json({ error: '会话创建失败', code: 'INTERNAL_ERROR' }) }
})

router.post('/auth/register', (req, res) => {
  const { email, code, password, nickname = '', clientId = '', platform = 'android' } = req.body || {}
  if (!EMAIL_RE.test(email || '')) return res.status(400).json({ error: '邮箱格式不正确', code: 'INVALID_REQUEST' })
  if (!code) return res.status(400).json({ error: '请输入验证码', code: 'INVALID_REQUEST' })
  if (!password || String(password).length < 6) return res.status(400).json({ error: '密码至少 6 位', code: 'INVALID_REQUEST' })
  const rec = db.prepare("SELECT * FROM email_codes WHERE email=? AND purpose='register' AND used=0 ORDER BY created_at DESC LIMIT 1").get(email)
  if (!rec) return res.status(400).json({ error: '请先获取验证码', code: 'INVALID_REQUEST' })
  if (Number(rec.expires_at) < Date.now()) return res.status(400).json({ error: '验证码已过期', code: 'INVALID_REQUEST' })
  if (rec.code !== String(code)) return res.status(400).json({ error: '验证码不正确', code: 'INVALID_REQUEST' })
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) return res.status(409).json({ error: '该邮箱已注册', code: 'INVALID_REQUEST' })
  const hash = bcrypt.hashSync(password, 10)
  const info = db.prepare('INSERT INTO users (email,password_hash,nickname,email_verified) VALUES (?,?,?,1)').run(email, hash, nickname || email.split('@')[0])
  db.prepare('UPDATE email_codes SET used=1 WHERE id=?').run(rec.id)
  try { RW.addPoints(info.lastInsertRowid, { action: 'welcome', points: 100, note: '新用户注册赠送' }) } catch {}
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid)
  const s = createSession(user, clientId, platform)
  res.json({ user: sanitizeUser(user), ...s })
})

router.post('/auth/refresh', (req, res) => {
  const auth = req.headers.authorization || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  const { operationId, clientId = '' } = req.body || {}
  if (!token || !operationId) return res.status(400).json({ error: '缺少刷新参数', code: 'INVALID_REQUEST' })
  const r = refreshSession(token, operationId, clientId)
  if (r.error) return res.status(r.status || 400).json({ error: r.error, code: r.error })
  res.json(r.response)
})

router.post('/auth/logout', (req, res) => {
  const auth = req.headers.authorization || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  logoutSession(token)
  res.json({ ok: true })
})

router.post('/clients', requireAuth, (req, res) => {
  const { clientId } = req.body || {}
  if (!clientId) return res.status(400).json({ error: '缺少 clientId', code: 'INVALID_REQUEST' })
  res.json({ clientId, ...registerClient(req.user.id, clientId) })
})

// ---------- 词包（B 层离线内容） ----------
router.get('/packs', requireAuth, (req, res) => res.json(packList()))
router.get('/packs/:packId/manifest', requireAuth, (req, res) => {
  const r = packManifest(req.params.packId, req.query.version)
  if (r.error) return res.status(r.status).json({ error: r.error, code: r.error })
  res.json(r)
})
router.get('/packs/:packId/chunks/:chunkId', requireAuth, (req, res) => res.json(packChunk(req.params.packId, req.params.chunkId)))

// ---------- 同步（B 层） ----------
router.get('/sync/state', requireAuth, (req, res) => res.json(syncState(req.user.id, req.query.clientId || '')))
router.post('/sync/events', requireAuth, (req, res) => {
  const { clientId, events } = req.body || {}
  if (!clientId || !Array.isArray(events)) return res.status(400).json({ error: '缺少 clientId/events', code: 'INVALID_REQUEST' })
  const r = pushEvents(req.user.id, clientId, events)
  if (r.error) return res.status(r.status || 400).json(r)
  res.json(r)
})
router.get('/sync/changes', requireAuth, (req, res) => {
  const r = changes(req.user.id, req.query.cursor)
  if (r.error) return res.status(r.status || 400).json(r)
  res.json(r)
})
router.post('/sync/snapshots', requireAuth, (req, res) => res.json(createSnapshot(req.user.id)))
router.get('/sync/snapshots/:id', requireAuth, (req, res) => {
  const r = snapshotPage(req.user.id, req.params.id, req.query.cursor)
  if (r.error) return res.status(r.status || 400).json(r)
  res.json(r)
})

export default router
