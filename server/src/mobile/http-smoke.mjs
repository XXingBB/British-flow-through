// 端到端 HTTP 冒烟：路由挂载 + 移动登录 + Bearer 鉴权 + push 事件经 Worker
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { createApp } from '../app.js'
import { db } from '../db.js'

const app = createApp()
const server = app.listen(0, async () => {
  const port = server.address().port
  const base = `http://127.0.0.1:${port}/api/mobile/v1`
  let pass = 0, fail = 0
  const ok = (n, c, x) => { if (c) { pass++; console.log('PASS ' + n) } else { fail++; console.log('FAIL ' + n + (x ? ' :: ' + JSON.stringify(x) : '')) } }
  const email = 'm0http+' + Date.now() + '@example.com'
  const info = db.prepare('INSERT INTO users (email,password_hash,nickname,email_verified) VALUES (?,?,?,1)').run(email, bcrypt.hashSync('secret123', 8), 'm0http')
  const userId = info.lastInsertRowid
  const clientId = crypto.randomUUID()
  const word = db.prepare("SELECT id FROM words WHERE exam='cet4' AND kind='word' ORDER BY id LIMIT 1").get()
  try {
    const cap = await fetch(base + '/capabilities'); const capJ = await cap.json()
    ok('capabilities 200 + protocol 1 + sync enabled', cap.status === 200 && capJ.protocolVersion === 1 && capJ.mobileSyncEnabled === true, { status: cap.status, p: capJ.protocolVersion })

    const noauth = await fetch(base + '/sync/state')
    ok('sync/state without token => 401', noauth.status === 401, noauth.status)

    const login = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', clientId, platform: 'android' }) })
    const lj = await login.json()
    ok('login 200 + refreshToken + clientId', login.status === 200 && !!lj.refreshToken && lj.clientId === clientId, { status: login.status, hasRt: !!lj.refreshToken })
    const auth = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + lj.accessToken }

    const st = await fetch(base + '/sync/state', { headers: auth }); const stJ = await st.json()
    ok('sync/state with Bearer 200 expectedSeq', st.status === 200 && stJ.expectedSeq === '1', { status: st.status, exp: stJ.expectedSeq })

    const ev = { eventId: crypto.randomUUID(), clientSeq: '1', type: 'vocab.review', wordId: word.id, rating: 2, packId: 'cet4-core', packVersion: 'sha256:x', baseProgressVersion: '0', dependsOnEventId: null, occurredAtClaimed: new Date().toISOString() }
    const push = await fetch(base + '/sync/events', { method: 'POST', headers: auth, body: JSON.stringify({ protocolVersion: 1, clientId, batchId: crypto.randomUUID(), events: [ev] }) })
    const pj = await push.json()
    ok('push 200 APPLIED (HTTP->Worker)', push.status === 200 && pj.results?.[0]?.outcome === 'APPLIED', { status: push.status, outcome: pj.results?.[0]?.outcome })

    const refresh = await fetch(base + '/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + lj.refreshToken }, body: JSON.stringify({ operationId: crypto.randomUUID(), clientId }) })
    const rj = await refresh.json()
    ok('refresh 200 rotated', refresh.status === 200 && !!rj.refreshToken && rj.refreshToken !== lj.refreshToken, refresh.status)
  } catch (e) {
    fail++; console.log('EXCEPTION ' + (e && (e.stack || e.message)))
  } finally {
    try {
      db.prepare('DELETE FROM mobile_review_events WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM mobile_vocab_changes WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM mobile_sync_heads WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM mobile_clients WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM user_word_progress WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM review_logs WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM wrong_questions WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM point_logs WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM user_points WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM daily_stats WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM mobile_refresh_operations WHERE session_id IN (SELECT id FROM mobile_sessions WHERE user_id=?)').run(userId)
      db.prepare('DELETE FROM mobile_sessions WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM users WHERE id=?').run(userId)
    } catch (e) { console.log('cleanup warn: ' + e.message) }
    console.log('\nHTTP RESULT pass=' + pass + ' fail=' + fail)
    server.close(() => process.exit(fail ? 1 : 0))
    setTimeout(() => process.exit(fail ? 1 : 0), 1500)
  }
})
