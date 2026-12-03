// B5 验证：500 事件同步耗时（NFR-003 P95<=15s）+ 快照隔离与增量补齐（DATA-013）
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { db } from '../db.js'
import { createSyncRpc } from './sync-client.mjs'

let pass = 0, fail = 0
const ok = (n, c, x) => { if (c) { pass++; console.log('PASS ' + n) } else { fail++; console.log('FAIL ' + n + (x ? ' :: ' + JSON.stringify(x) : '')) } }
const rpc = createSyncRpc()
const allWords = db.prepare("SELECT id FROM words WHERE exam='cet4' AND kind='word' ORDER BY id LIMIT 600").all().map(r => r.id)

function makeUser(tag) {
  const email = `m0perf_${tag}+${Date.now()}_${Math.floor(Math.random() * 1e6)}@example.com`
  const info = db.prepare('INSERT INTO users (email,password_hash,nickname,email_verified) VALUES (?,?,?,1)').run(email, bcrypt.hashSync('secret123', 8), tag)
  return info.lastInsertRowid
}
function cleanup(userId) {
  for (const sql of [
    'DELETE FROM mobile_review_events WHERE user_id=?', 'DELETE FROM mobile_vocab_changes WHERE user_id=?',
    'DELETE FROM mobile_sync_heads WHERE user_id=?', 'DELETE FROM mobile_clients WHERE user_id=?',
    'DELETE FROM mobile_snapshots WHERE user_id=?', 'DELETE FROM user_word_progress WHERE user_id=?',
    'DELETE FROM review_logs WHERE user_id=?', 'DELETE FROM wrong_questions WHERE user_id=?',
    'DELETE FROM point_logs WHERE user_id=?', 'DELETE FROM user_points WHERE user_id=?', 'DELETE FROM daily_stats WHERE user_id=?',
    'DELETE FROM refresh_tokens WHERE user_id=?', 'DELETE FROM users WHERE id=?',
  ]) { try { db.prepare(sql).run(userId) } catch {} }
}
function mkEvent(seq, wordId, rating) {
  return { eventId: crypto.randomUUID(), clientSeq: String(seq), type: 'vocab.review', wordId, rating, packId: 'cet4-core', packVersion: 'sha256:x', baseProgressVersion: '0', dependsOnEventId: null, occurredAtClaimed: new Date().toISOString() }
}

async function run500(round) {
  const userId = makeUser('p500r' + round)
  const clientId = crypto.randomUUID()
  const words = allWords.slice(0, 500)
  const events = words.map((w, i) => mkEvent(i + 1, w, i % 4))
  const t0 = Date.now()
  let last
  for (let i = 0; i < events.length; i += 100) {
    last = await rpc.call('applyBatch', { userId, clientId, events: events.slice(i, i + 100) }, { timeoutMs: 60000 })
  }
  const dt = Date.now() - t0
  const okSeq = last && last.lastTerminalSeq === '500'
  console.log(`  round ${round}: 500 events in ${dt}ms (lastTerminalSeq=${last?.lastTerminalSeq})`)
  cleanup(userId)
  return { dt, okSeq }
}

try {
  const rounds = []
  for (let r = 1; r <= 3; r++) rounds.push(await run500(r))
  const times = rounds.map(x => x.dt).sort((a, b) => a - b)
  const max = times[times.length - 1]
  ok('500-event sync: all rounds lastTerminalSeq=500', rounds.every(x => x.okSeq), rounds)
  ok('500-event sync: max <= 15000ms (NFR-003)', max <= 15000, { times, max })

  // ---- V2: 快照隔离 + 增量补齐 ----
  const u = makeUser('snap')
  const cid = crypto.randomUUID()
  const w = allWords.slice(500, 504)
  for (let i = 0; i < 3; i++) await rpc.call('applyBatch', { userId: u, clientId: cid, events: [mkEvent(i + 1, w[i], 2)] }, { timeoutMs: 20000 })
  const snap = await rpc.call('makeSnapshot', { userId: u })
  ok('snapshot created with 3 rows', snap.rowCount === 3, snap.rowCount)
  await rpc.call('applyBatch', { userId: u, clientId: cid, events: [mkEvent(4, w[3], 2)] }, { timeoutMs: 20000 })
  const page = await rpc.call('getSnapshotPage', { userId: u, snapshotId: snap.snapshotId, cursor: null })
  ok('snapshot still isolated at 3 rows (new write not leaked)', page.items.length === 3 && page.complete === true, page.items.length)
  const ch = await rpc.call('getChanges', { userId: u, cursor: page.checkpointCursor })
  const has4th = ch.changes.some(x => (x.upserts || []).some(up => up.wordId === w[3]))
  ok('changes after snapshot checkpoint picks up 4th write', has4th, ch.changes.length)
  cleanup(u)
} catch (e) {
  fail++; console.log('EXCEPTION ' + (e && (e.stack || e.message)))
} finally {
  console.log('\nB5 RESULT pass=' + pass + ' fail=' + fail)
  await rpc.close()
  process.exit(fail ? 1 : 0)
}
