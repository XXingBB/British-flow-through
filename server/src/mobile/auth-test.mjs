// B2 移动认证验证：login 会话 / refresh 轮换 / 恢复窗重放 / 不同 op 拒绝 / 客户端不匹配 / 注销
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { db } from '../db.js'
import { createSession, refreshSession, logoutSession, registerClient, isValidClientId } from '../services/mobile-auth.js'

let pass = 0, fail = 0
function ok(name, cond, extra) { if (cond) { pass++; console.log('PASS ' + name) } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')) } }

const email = 'm0auth+' + Date.now() + '@example.com'
const info = db.prepare('INSERT INTO users (email, password_hash, nickname, email_verified) VALUES (?,?,?,1)').run(email, bcrypt.hashSync('secret123', 8), 'm0auth')
const userId = info.lastInsertRowid
const clientId = crypto.randomUUID()
console.log('test user=' + userId + ' clientId=' + clientId + ' validUUID=' + isValidClientId(clientId))
const user = db.prepare('SELECT * FROM users WHERE id=?').get(userId)

try {
  const s = createSession(user, clientId, 'android')
  ok('createSession returns tokens', !!s.accessToken && !!s.refreshToken && s.clientId === clientId)
  ok('expectedClientSeq=1', s.expectedClientSeq === '1', s.expectedClientSeq)
  ok('access token is mobile aud', (() => { try { const p = JSON.parse(Buffer.from(s.accessToken.split('.')[1], 'base64url').toString()); return p.aud === 'mobile' && p.cid === clientId && !!p.sid } catch { return false } })())

  const op1 = crypto.randomUUID()
  const r1 = refreshSession(s.refreshToken, op1, clientId)
  ok('refresh ok', r1.ok === true, r1)
  const newRefresh = r1.response.refreshToken
  ok('refresh rotated token', !!newRefresh && newRefresh !== s.refreshToken)

  const r2 = refreshSession(s.refreshToken, op1, clientId)
  ok('same op replays same result (recovery window)', r2.ok === true && r2.response.refreshToken === newRefresh, r2)

  const op2 = crypto.randomUUID()
  const r3 = refreshSession(s.refreshToken, op2, clientId)
  ok('old token + different op => REFRESH_ALREADY_ROTATED', r3.error === 'REFRESH_ALREADY_ROTATED', r3)

  const r4 = refreshSession(newRefresh, crypto.randomUUID(), crypto.randomUUID())
  ok('wrong clientId => CLIENT_STATE_MISMATCH', r4.error === 'CLIENT_STATE_MISMATCH', r4)

  const r5 = refreshSession('not-a-real-token', crypto.randomUUID(), clientId)
  ok('bogus token => REFRESH_INVALID', r5.error === 'REFRESH_INVALID', r5)

  const rc = registerClient(userId, clientId)
  ok('registerClient idempotent expectedSeq', rc.expectedSeq === '1', rc)

  const lo = logoutSession(newRefresh)
  ok('logout ok', lo.ok === true)
  const r6 = refreshSession(newRefresh, crypto.randomUUID(), clientId)
  ok('refresh after logout => SESSION_REVOKED', r6.error === 'SESSION_REVOKED', r6)
} catch (e) {
  fail++; console.log('EXCEPTION ' + e.message)
} finally {
  try {
    db.prepare('DELETE FROM mobile_refresh_operations WHERE session_id IN (SELECT id FROM mobile_sessions WHERE user_id=?)').run(userId)
    db.prepare('DELETE FROM mobile_sessions WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM mobile_clients WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM user_points WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM point_logs WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM users WHERE id=?').run(userId)
  } catch (e) { console.log('cleanup warn: ' + e.message) }
  console.log('\nAUTH RESULT pass=' + pass + ' fail=' + fail)
  process.exitCode = fail ? 1 : 0
}
