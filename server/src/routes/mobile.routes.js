// 移动端路由（B2 认证 + B4 同步入口），挂载于 /api/mobile/v1
import crypto from 'node:crypto'
import express from 'express'
import bcrypt from 'bcryptjs'
import { db } from '../db.js'
import { sanitizeUser } from '../auth.js'
import * as RW from '../rewards.js'
import {
  capabilities, createSession, refreshSession, logoutSession, registerClient,
  requireMobileAuth, isValidClientId,
} from '../services/mobile-auth.js'
import { getSyncRpc } from '../mobile/sync-client.mjs'

const router = express.Router()
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

const rpc = getSyncRpc()

function bearer(req) {
  const h = req.headers.authorization || ''
  return h.startsWith('Bearer ') ? h.slice(7) : ''
}
function sessionResponse(user, s) {
  return {
    user: sanitizeUser(user),
    sessionId: s.sessionId,
    clientId: s.clientId,
    accessToken: s.accessToken,
    accessExpiresAt: s.accessExpiresAt,
    refreshToken: s.refreshToken,
    refreshExpiresAt: s.refreshExpiresAt,
    businessTimezone: s.businessTimezone,
    expectedClientSeq: s.expectedClientSeq,
    protocolVersion: s.protocolVersion,
  }
}
function sendSyncError(res, e) {
  const status = e.status || 500
  res.status(status).json({ error: e.message || '同步失败', code: e.code || 'INTERNAL_ERROR', retryable: status >= 500, details: e.details })
}

router.get('/capabilities', (req, res) => res.json(capabilities()))

router.post('/auth/login', (req, res) => {
  const { email, password, clientId, platform = 'android' } = req.body || {}
  if (!EMAIL_RE.test(email || '') || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: '请输入邮箱和密码', code: 'INVALID_REQUEST' })
  }
  if (clientId && !isValidClientId(clientId)) return res.status(400).json({ error: 'clientId 必须是 UUID', code: 'INVALID_REQUEST' })
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email)
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: '邮箱或密码错误', code: 'REFRESH_INVALID' })
  }
  const cid = clientId || crypto.randomUUID()
  try { res.json(sessionResponse(user, createSession(user, cid, platform))) }
  catch (e) { res.status(500).json({ error: '会话创建失败', code: 'INTERNAL_ERROR' }) }
})

router.post('/auth/register', (req, res) => {
  const { email, code, password, nickname = '', clientId, platform = 'android' } = req.body || {}
  if (!EMAIL_RE.test(email || '')) return res.status(400).json({ error: '邮箱格式不正确', code: 'INVALID_REQUEST' })
  if (!code) return res.status(400).json({ error: '请输入验证码', code: 'INVALID_REQUEST' })
  if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: '密码至少 6 位', code: 'INVALID_REQUEST' })
  if (clientId && !isValidClientId(clientId)) return res.status(400).json({ error: 'clientId 必须是 UUID', code: 'INVALID_REQUEST' })

  const rec = db.prepare("SELECT * FROM email_codes WHERE email=? AND purpose='register' AND used=0 ORDER BY created_at DESC LIMIT 1").get(email)
  if (!rec || Number(rec.expires_at) < Date.now()) return res.status(400).json({ error: '验证码已过期或未获取', code: 'INVALID_REQUEST' })
  if (rec.code !== String(code)) return res.status(400).json({ error: '验证码不正确', code: 'INVALID_REQUEST' })
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) return res.status(409).json({ error: '该邮箱已注册', code: 'INVALID_REQUEST' })

  const hash = bcrypt.hashSync(password, 10)
  const info = db.prepare('INSERT INTO users (email, password_hash, nickname, email_verified) VALUES (?,?,?,1)').run(email, hash, nickname || email.split('@')[0])
  db.prepare('UPDATE email_codes SET used=1 WHERE id=?').run(rec.id)
  try { RW.addPoints(info.lastInsertRowid, { action: 'welcome', points: 100, note: '新用户注册赠送' }) } catch {}
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid)
  const cid = clientId || crypto.randomUUID()
  try { res.json(sessionResponse(user, createSession(user, cid, platform))) }
  catch (e) { res.status(500).json({ error: '会话创建失败', code: 'INTERNAL_ERROR' }) }
})

router.post('/auth/refresh', (req, res) => {
  const token = bearer(req)
  const { operationId, clientId = '' } = req.body || {}
  if (!token || !operationId) return res.status(400).json({ error: '缺少刷新参数', code: 'INVALID_REQUEST' })
  const r = refreshSession(token, operationId, clientId)
  if (r.error) return res.status(r.status || 400).json({ error: r.error, code: r.error })
  res.json(r.response)
})

router.post('/auth/logout', (req, res) => {
  logoutSession(bearer(req))
  res.json({ ok: true })
})

router.post('/clients', requireMobileAuth, (req, res) => {
  const { clientId } = req.body || {}
  if (!clientId) return res.status(400).json({ error: '缺少 clientId', code: 'INVALID_REQUEST' })
  if (String(clientId) !== String(req.mobile.clientId)) return res.status(409).json({ error: 'clientId 与会话不一致', code: 'CLIENT_STATE_MISMATCH' })
  res.json({ clientId, ...registerClient(req.user.id, clientId) })
})

// ---- B4 同步 ----
router.post('/sync/events', requireMobileAuth, async (req, res) => {
  const { clientId, events, protocolVersion } = req.body || {}
  if (clientId && String(clientId) !== String(req.mobile.clientId)) {
    return res.status(409).json({ error: 'clientId 与会话不一致', code: 'CLIENT_STATE_MISMATCH' })
  }
  try {
    const r = await rpc.call('applyBatch', { userId: req.user.id, clientId: req.mobile.clientId, events }, { timeoutMs: 20000 })
    res.json(r)
  } catch (e) { sendSyncError(res, e) }
})

router.get('/sync/state', requireMobileAuth, async (req, res) => {
  try {
    const r = await rpc.call('getState', { userId: req.user.id, clientId: req.mobile.clientId }, { timeoutMs: 20000 })
    res.json(r)
  } catch (e) { sendSyncError(res, e) }
})

router.post('/sync/snapshots', requireMobileAuth, async (req, res) => {
  try {
    const r = await rpc.call('makeSnapshot', { userId: req.user.id }, { timeoutMs: 30000 })
    res.json(r)
  } catch (e) { sendSyncError(res, e) }
})

router.get('/sync/snapshots/:snapshotId', requireMobileAuth, async (req, res) => {
  try {
    const r = await rpc.call('getSnapshotPage', { userId: req.user.id, snapshotId: req.params.snapshotId, cursor: req.query.cursor || null }, { timeoutMs: 30000 })
    res.json(r)
  } catch (e) { sendSyncError(res, e) }
})

router.get('/sync/changes', requireMobileAuth, async (req, res) => {
  try {
    const r = await rpc.call('getChanges', { userId: req.user.id, cursor: req.query.cursor || null }, { timeoutMs: 30000 })
    res.json(r)
  } catch (e) { sendSyncError(res, e) }
})

// ---- FR-005 词包 ----
router.get('/packs', requireMobileAuth, async (req, res) => {
  try {
    const r = await rpc.call('listPacks', { exam: req.query.exam || null, kind: req.query.kind || 'word' }, { timeoutMs: 30000 })
    res.json(r)
  } catch (e) { sendSyncError(res, e) }
})

router.get('/packs/:packId/manifest', requireMobileAuth, async (req, res) => {
  const version = req.query.version
  if (!version) return res.status(400).json({ error: '缺少 version 参数', code: 'INVALID_REQUEST' })
  try {
    const r = await rpc.call('packManifest', { packId: req.params.packId, version, kind: req.query.kind || 'word' }, { timeoutMs: 60000 })
    res.json(r)
  } catch (e) { sendSyncError(res, e) }
})

router.get('/packs/:packId/chunks/:chunkId', requireMobileAuth, async (req, res) => {
  const version = req.query.version
  if (!version) return res.status(400).json({ error: '缺少 version 参数', code: 'INVALID_REQUEST' })
  try {
    const r = await rpc.call('packChunk', { packId: req.params.packId, chunkId: req.params.chunkId, version, kind: req.query.kind || 'word' }, { timeoutMs: 60000 })
    res.set('Content-Type', 'application/json;charset=utf-8')
    res.set('ETag', r.etag)
    if (req.headers['if-none-match'] && req.headers['if-none-match'] === r.etag) return res.status(304).end()
    res.send(r.json)
  } catch (e) { sendSyncError(res, e) }
})

export default router
