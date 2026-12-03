// B3 验证：V1 网页评分与 App push 并发同词；重复推送并发幂等；V3 同步期间普通请求延迟；HTTP 旧响应兼容
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { createApp } from '../app.js'
import { db } from '../db.js'
import { createSyncRpc } from './sync-client.mjs'

let pass = 0, fail = 0
const ok = (n, c, x) => { if (c) { pass++; console.log('PASS ' + n) } else { fail++; console.log('FAIL ' + n + (x ? ' :: ' + JSON.stringify(x) : '')) } }
const words = db.prepare("SELECT id FROM words WHERE exam='cet4' AND kind='word' ORDER BY id LIMIT 5").all().map(r => r.id)

function makeUser(tag) {
  const email = `m0cc_${tag}+${Date.now()}_${Math.floor(Math.random() * 1e6)}@example.com`
  const info = db.prepare('INSERT INTO users (email,password_hash,nickname,email_verified) VALUES (?,?,?,1)').run(email, bcrypt.hashSync('secret123', 8), tag)
  return { id: info.lastInsertRowid, email }
}
function mkEvent(seq, rating, base, wordId) {
  return { eventId: crypto.randomUUID(), clientSeq: String(seq), type: 'vocab.review', wordId, rating, packId: 'cet4-core', packVersion: 'sha256:x', baseProgressVersion: String(base), dependsOnEventId: null, occurredAtClaimed: new Date().toISOString() }
}
function cleanup(userId) {
  for (const sql of [
    'DELETE FROM mobile_review_events WHERE user_id=?', 'DELETE FROM mobile_vocab_changes WHERE user_id=?',
    'DELETE FROM mobile_sync_heads WHERE user_id=?', 'DELETE FROM mobile_clients WHERE user_id=?',
    'DELETE FROM mobile_snapshots WHERE user_id=?', 'DELETE FROM user_word_progress WHERE user_id=?',
    'DELETE FROM review_logs WHERE user_id=?', 'DELETE FROM wrong_questions WHERE user_id=?',
    'DELETE FROM point_logs WHERE user_id=?', 'DELETE FROM user_points WHERE user_id=?', 'DELETE FROM daily_stats WHERE user_id=?',
    'DELETE FROM mobile_refresh_operations WHERE session_id IN (SELECT id FROM mobile_sessions WHERE user_id=?)',
    'DELETE FROM mobile_sessions WHERE user_id=?', 'DELETE FROM refresh_tokens WHERE user_id=?', 'DELETE FROM users WHERE id=?',
  ]) { try { db.prepare(sql).run(userId) } catch {} }
}

const rpc = createSyncRpc()
const app = createApp()
const server = app.listen(0, async () => {
  const port = server.address().port
  const base = `http://127.0.0.1:${port}`
  const users = []
  try {
    // ---- 0) HTTP 旧响应兼容 ----
    const u0 = makeUser('compat'); users.push(u0.id)
    const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u0.email, password: 'secret123' }) })
    const lj = await login.json()
    ok('web login 200', login.status === 200 && !!lj.accessToken, login.status)
    const review = await fetch(base + '/api/vocab/' + words[2] + '/review', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + lj.accessToken }, body: JSON.stringify({ rating: 2 }) })
    const rj = await review.json()
    ok('web /review 200 + {ok,next,awardedPoints}', review.status === 200 && rj.ok === true && rj.next && typeof rj.next.due_at === 'string' && typeof rj.awardedPoints === 'number', { status: review.status, keys: Object.keys(rj) })

    // ---- V1) 网页评分 与 App push 并发同词 ----
    const u1 = makeUser('v1'); users.push(u1.id)
    const c1 = crypto.randomUUID()
    const w1 = words[3]
    const pWeb = rpc.call('applyWebReview', { userId: u1.id, wordId: w1, rating: 2 }, { timeoutMs: 20000 })
    const pPush = rpc.call('applyBatch', { userId: u1.id, clientId: c1, events: [mkEvent(1, 3, 0, w1)] }, { timeoutMs: 20000 })
    const settled = await Promise.allSettled([pWeb, pPush])
    const fulfilled = settled.filter(s => s.status === 'fulfilled').length
    ok('V1 both requests fulfilled (no 500)', fulfilled === 2, settled.map(s => s.status))
    const row = db.prepare('SELECT progress_version FROM user_word_progress WHERE user_id=? AND word_id=?').get(u1.id, w1)
    const version = Number(row?.progress_version || 0)
    const logCount = Number(db.prepare('SELECT COUNT(*) c FROM review_logs WHERE user_id=? AND word_id=?').get(u1.id, w1).c)
    const pts = Number(db.prepare("SELECT COALESCE(SUM(points),0) s FROM point_logs WHERE user_id=? AND action='vocab'").get(u1.id).s)
    const rev = Number(db.prepare('SELECT revision FROM mobile_sync_heads WHERE user_id=?').get(u1.id)?.revision || 0)
    ok('V1 no lost update: version==review_logs', version === logCount && (logCount === 1 || logCount === 2), { version, logCount })
    ok('V1 points == 2 * applied reviews (no dup)', pts === 2 * logCount, { pts, logCount })
    ok('V1 revision == 2 (both write txns advanced)', rev === 2, { rev })

    // ---- V1b) 重复推送并发幂等 ----
    const u2 = makeUser('v1b'); users.push(u2.id)
    const c2 = crypto.randomUUID()
    const w2 = words[4]
    const e = mkEvent(1, 2, 0, w2)
    const [rA, rB] = await Promise.allSettled([
      rpc.call('applyBatch', { userId: u2.id, clientId: c2, events: [e] }, { timeoutMs: 20000 }),
      rpc.call('applyBatch', { userId: u2.id, clientId: c2, events: [e] }, { timeoutMs: 20000 }),
    ])
    ok('V1b both dup pushes fulfilled', rA.status === 'fulfilled' && rB.status === 'fulfilled', [rA.status, rB.status])
    const v2 = Number(db.prepare('SELECT progress_version FROM user_word_progress WHERE user_id=? AND word_id=?').get(u2.id, w2)?.progress_version || 0)
    const lc2 = Number(db.prepare('SELECT COUNT(*) c FROM review_logs WHERE user_id=? AND word_id=?').get(u2.id, w2).c)
    const rev2 = Number(db.prepare('SELECT revision FROM mobile_sync_heads WHERE user_id=?').get(u2.id)?.revision || 0)
    ok('V1b applied exactly once (version=1, logs=1, revision=1)', v2 === 1 && lc2 === 1 && rev2 === 1, { v2, lc2, rev2 })

    // ---- V3) 同步期间普通请求延迟 ----
    let maxMs = 0
    const sleepP = rpc.call('sleep', { ms: 1500 }, { timeoutMs: 20000 })
    for (let i = 0; i < 5; i++) {
      const t = Date.now()
      const hr = await fetch(base + '/api/health')
      const ms = Date.now() - t
      if (ms > maxMs) maxMs = ms
      await new Promise(r => setTimeout(r, 120))
    }
    const sr = await sleepP
    ok('V3 /api/health stays fast during worker sync', maxMs < 500 && sr.sleptMs === 1500, { maxMs, slept: sr.sleptMs })
  } catch (e) {
    fail++; console.log('EXCEPTION ' + (e && (e.stack || e.message)))
  } finally {
    users.forEach(cleanup)
    console.log('\nB3 RESULT pass=' + pass + ' fail=' + fail)
    server.close(() => process.exit(fail ? 1 : 0))
    setTimeout(() => process.exit(fail ? 1 : 0), 1500)
  }
})
