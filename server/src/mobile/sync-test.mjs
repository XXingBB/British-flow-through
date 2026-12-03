// B4 同步验证：push 应用 / 幂等重放 / 序号缺口 / 状态 / 快照 / 增量（全部经 Worker 事务）
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { db } from '../db.js'
import { createSyncRpc } from './sync-client.mjs'

let pass = 0, fail = 0
function ok(name, cond, extra) { if (cond) { pass++; console.log('PASS ' + name) } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')) } }

const rpc = createSyncRpc()
const email = 'm0sync+' + Date.now() + '@example.com'
const info = db.prepare('INSERT INTO users (email, password_hash, nickname, email_verified) VALUES (?,?,?,1)').run(email, bcrypt.hashSync('secret123', 8), 'm0sync')
const userId = info.lastInsertRowid
const clientId = crypto.randomUUID()
const word = db.prepare("SELECT id FROM words WHERE exam='cet4' AND kind='word' ORDER BY id LIMIT 1").get()
console.log('test user=' + userId + ' clientId=' + clientId + ' wordId=' + word.id)

function mkEvent(seq, rating, baseVersion) {
  return { eventId: crypto.randomUUID(), clientSeq: String(seq), type: 'vocab.review', wordId: word.id, rating, packId: 'cet4-core', packVersion: 'sha256:x', baseProgressVersion: String(baseVersion), dependsOnEventId: null, occurredAtClaimed: new Date().toISOString() }
}

try {
  // 1) 首次推送 -> APPLIED
  const e1 = mkEvent(1, 2, 0)
  const r1 = await rpc.call('applyBatch', { userId, clientId, events: [e1] })
  ok('push -> APPLIED', r1.results?.[0]?.outcome === 'APPLIED', r1)
  ok('progressVersionAfter=1', r1.results?.[0]?.progressVersionAfter === '1', r1.results?.[0])
  ok('serverRevision=1', r1.serverRevision === '1', r1.serverRevision)
  const pts1 = r1.results?.[0]?.awardedPoints

  // 2) 幂等重放同一事件
  const r2 = await rpc.call('applyBatch', { userId, clientId, events: [e1] })
  ok('replay idempotent outcome APPLIED', r2.results?.[0]?.outcome === 'APPLIED', r2)
  ok('replay no new revision', r2.serverRevision === '1', r2.serverRevision)
  ok('replay awardedPoints same', r2.results?.[0]?.awardedPoints === pts1, { a: pts1, b: r2.results?.[0]?.awardedPoints })

  // 3) 序号缺口（期望 2，却发 3）
  let gapErr = null
  try { await rpc.call('applyBatch', { userId, clientId, events: [mkEvent(3, 2, 1)] }) } catch (e) { gapErr = e }
  ok('seq gap => SEQUENCE_GAP(409)', gapErr && gapErr.code === 'SEQUENCE_GAP' && gapErr.status === 409, gapErr && { code: gapErr.code, status: gapErr.status })

  // 4) 正确 seq=2 -> APPLIED（version 1 -> 2）
  const r3 = await rpc.call('applyBatch', { userId, clientId, events: [mkEvent(2, 3, 1)] })
  ok('seq2 APPLIED -> version 2', r3.results?.[0]?.outcome === 'APPLIED' && r3.results?.[0]?.progressVersionAfter === '2', r3.results?.[0])

  // 5) state
  const st = await rpc.call('getState', { userId, clientId })
  ok('state lastTerminalSeq=2 / expectedSeq=3', st.lastTerminalSeq === '2' && st.expectedSeq === '3', st)
  ok('state serverRevision=2', st.serverRevision === '2', st.serverRevision)

  // 6) snapshot
  const snap = await rpc.call('makeSnapshot', { userId })
  ok('snapshot created rowCount>=1', snap.snapshotId && snap.rowCount >= 1, snap)
  const page = await rpc.call('getSnapshotPage', { userId, snapshotId: snap.snapshotId, cursor: null })
  ok('snapshot page complete with checkpoint', page.complete === true && !!page.checkpointCursor && page.items.length >= 1, { n: page.items.length, complete: page.complete, ck: !!page.checkpointCursor })

  // 7) changes（空 cursor 拉全量）
  const ch = await rpc.call('getChanges', { userId, cursor: null })
  ok('changes returns revisions & checkpoint', Array.isArray(ch.changes) && ch.changes.length >= 1 && !!ch.checkpointCursor, { n: ch.changes.length, ck: !!ch.checkpointCursor })
  const ch2 = await rpc.call('getChanges', { userId, cursor: ch.checkpointCursor })
  ok('changes after checkpoint empty', Array.isArray(ch2.changes) && ch2.changes.length === 0, { n: ch2.changes.length })
} catch (e) {
  fail++; console.log('EXCEPTION ' + (e && (e.stack || e.message)))
} finally {
  try {
    db.prepare('DELETE FROM mobile_review_events WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM mobile_vocab_changes WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM mobile_sync_heads WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM mobile_clients WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM mobile_snapshots WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM user_word_progress WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM review_logs WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM wrong_questions WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM point_logs WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM user_points WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM daily_stats WHERE user_id=?').run(userId)
    db.prepare('DELETE FROM users WHERE id=?').run(userId)
  } catch (e) { console.log('cleanup warn: ' + e.message) }
  await rpc.close()
  console.log('\nSYNC RESULT pass=' + pass + ' fail=' + fail)
  process.exitCode = fail ? 1 : 0
}
