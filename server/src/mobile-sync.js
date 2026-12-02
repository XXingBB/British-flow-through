// B 层服务端同步基线：词包、事件推送（幂等/seq/冲突）、增量 changes
import crypto from 'node:crypto'
import { db } from './db.js'
import { schedule, todayStr } from './srs.js'
import { addPoints } from './rewards.js'
import { sha256 } from './auth.js'
import { registerClient } from './mobile-auth.js'

const CHUNK = 500
const CURSOR_TTL = 2 * 3600 * 1000

function epoch() { return Number(db.prepare('SELECT epoch FROM mobile_catalog_state WHERE singleton=TRUE').get().epoch) }
function packId(exam) { return exam + '-core' }
function packVersion(exam) {
  const c = Number(db.prepare("SELECT COUNT(*) c FROM words WHERE exam=? AND kind='word'").get(exam).c)
  return 'sha256:' + sha256(`${exam}:${c}:${epoch()}`).slice(0, 16)
}
function examOfPack(id) { return String(id || '').replace(/-core$/, '') }

export function packList() {
  const rows = db.prepare("SELECT exam, COUNT(*) c FROM words WHERE kind='word' AND exam IN ('cet4','cet6','kaoyan') GROUP BY exam").all()
  return {
    catalogEpoch: String(epoch()),
    packs: rows.map((r) => ({ packId: packId(r.exam), exam: r.exam, wordCount: Number(r.c), packVersion: packVersion(r.exam), schemaVersion: 1, kind: 'word' })),
  }
}

export function packManifest(id, version) {
  const exam = examOfPack(id)
  const rows = db.prepare("SELECT id FROM words WHERE exam=? AND kind='word' ORDER BY id").all(exam)
  if (!rows.length) return { error: 'PACK_NOT_FOUND', status: 404 }
  const chunks = []
  for (let i = 0; i < rows.length; i += CHUNK) {
    const ids = rows.slice(i, i + CHUNK).map((r) => r.id)
    const items = db.prepare(`SELECT id, word, phonetic, pos, meaning, exam, kind, difficulty, tags FROM words WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(...ids)
    const bytes = Buffer.byteLength(JSON.stringify(items))
    chunks.push({ chunkId: String(i / CHUNK), bytes, wordCount: items.length, sha256: sha256(JSON.stringify(items)).slice(0, 32) })
  }
  return {
    packId: id, exam, packVersion: version || packVersion(exam), catalogEpoch: String(epoch()), schemaVersion: 1, kind: 'word',
    wordCount: rows.length, totalBytes: chunks.reduce((a, c) => a + c.bytes, 0), licenseNotice: '平台自有/授权词表', audio: { mode: 'native-tts', bundled: false }, chunks,
  }
}

export function packChunk(id, chunkId) {
  const exam = examOfPack(id)
  const offset = Number(chunkId) * CHUNK
  const rows = db.prepare("SELECT id, word, phonetic, pos, meaning, exam, kind, difficulty, tags FROM words WHERE exam=? AND kind='word' ORDER BY id LIMIT ? OFFSET ?").all(exam, CHUNK, offset)
  return { packId: id, chunkId: String(chunkId), items: rows.map((w) => ({ id: w.id, word: w.word, phonetic: w.phonetic, pos: w.pos, meaning: w.meaning, exam: w.exam, kind: w.kind, difficulty: w.difficulty, tags: (() => { try { return JSON.parse(w.tags || '[]') } catch { return [] } })() })) }
}

function canonicalHash(userId, clientId, ev) {
  const arr = [1, userId, clientId, ev.eventId, String(ev.clientSeq), ev.type || 'vocab.review', ev.wordId, Number(ev.rating), ev.packId || '', ev.packVersion || '', String(ev.baseProgressVersion ?? 0), ev.dependsOnEventId || null, ev.occurredAtClaimed || '']
  return sha256(JSON.stringify(arr))
}
function progressDTO(row) {
  return { wordId: row.word_id, progressVersion: String(row.progress_version || 0), lastAppliedEventId: row.last_applied_event_id || null, ease: Number(row.ease), intervalDays: Number(row.interval_days), repetitions: Number(row.repetitions), dueAt: row.due_at || null, status: row.status, lastReviewedAt: row.last_reviewed_at || null, correctCount: Number(row.correct_count), wrongCount: Number(row.wrong_count) }
}
function dedupeByWord(list) { const m = new Map(); for (const x of list) m.set(x.wordId, x); return [...m.values()] }
function bumpWords(uid, date) {
  const ds = db.prepare('SELECT id FROM daily_stats WHERE user_id=? AND date=?').get(uid, date)
  if (ds) db.prepare('UPDATE daily_stats SET words_learned = words_learned + 1 WHERE id=?').run(ds.id)
  else db.prepare('INSERT INTO daily_stats (user_id, date, words_learned) VALUES (?,?,1)').run(uid, date)
}
function applyWrong(uid, w, rating, eventId) {
  if (rating <= 1) {
    const stem = `${w.word}${w.pos ? ' ' + w.pos : ''} —— ${w.meaning || ''}`
    db.prepare(`INSERT INTO wrong_questions (user_id, source, ref_id, section, knowledge_point, stem, options_json, answer_idx, chosen_idx, analysis)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT (user_id, source, ref_id) DO UPDATE SET chosen_idx=EXCLUDED.chosen_idx, resolved=0, retry_correct=0`)
      .run(uid, 'vocab', w.id, 'vocab', '词汇辨析', stem, '[]', null, rating, `音标：${w.phonetic || ''}；释义：${w.meaning || ''}`)
  } else {
    db.prepare("UPDATE wrong_questions SET resolved=1 WHERE user_id=? AND source='vocab' AND ref_id=?").run(uid, w.id)
  }
}

export function pushEvents(userId, clientId, events) {
  if (!Array.isArray(events) || !events.length) return { error: 'INVALID_REQUEST', status: 400, message: 'events 为空' }
  if (events.length > 100) return { error: 'PAYLOAD_TOO_LARGE', status: 413, message: '单批最多 100 事件' }
  registerClient(userId, clientId)
  const c0 = db.prepare('SELECT last_terminal_seq FROM mobile_clients WHERE user_id=? AND client_id=?').get(userId, clientId)
  let lastTerminal = Number(c0.last_terminal_seq)
  const receivedAt = new Date().toISOString(); const businessDate = todayStr()
  const results = []; const changed = []; let newCount = 0
  db.exec('BEGIN')
  try {
    db.prepare('INSERT INTO mobile_sync_heads (user_id, revision) VALUES (?,0) ON CONFLICT (user_id) DO NOTHING').run(userId)
    let revision = Number(db.prepare('SELECT revision FROM mobile_sync_heads WHERE user_id=?').get(userId).revision)
    for (const ev of events) {
      const seq = Number(ev.clientSeq)
      if (!ev.eventId || !ev.wordId || !Number.isFinite(seq) || seq <= 0 || ![0, 1, 2, 3].includes(Number(ev.rating))) {
        db.exec('ROLLBACK'); return { error: 'INVALID_REQUEST', status: 400, message: '事件字段不合法' }
      }
      const hash = canonicalHash(userId, clientId, ev)
      const ex = db.prepare('SELECT * FROM mobile_review_events WHERE user_id=? AND event_id=?').get(userId, ev.eventId)
      if (ex) {
        if (ex.canonical_hash !== hash) { db.exec('ROLLBACK'); return { error: 'IDEMPOTENCY_CONFLICT', status: 409, message: 'eventId 相同但内容不同' } }
        results.push(JSON.parse(ex.receipt)); continue
      }
      const seqOwner = db.prepare('SELECT event_id FROM mobile_review_events WHERE user_id=? AND client_id=? AND client_seq=?').get(userId, clientId, seq)
      if (seqOwner) { db.exec('ROLLBACK'); return { error: 'SEQUENCE_CONFLICT', status: 409, message: 'seq 已被其他事件占用' } }
      if (seq !== lastTerminal + 1) { db.exec('ROLLBACK'); return { error: 'SEQUENCE_GAP', status: 409, message: '序号缺口', details: { expectedSeq: String(lastTerminal + 1), receivedSeq: String(seq) } } }

      const w = db.prepare('SELECT * FROM words WHERE id=?').get(ev.wordId)
      let outcome = 'APPLIED', pvAfter = null, awardedPoints = 0
      if (!w) outcome = 'WORD_UNAVAILABLE'
      else {
        const p = db.prepare('SELECT * FROM user_word_progress WHERE user_id=? AND word_id=?').get(userId, ev.wordId)
        const curVersion = Number(p?.progress_version || 0)
        const base = Number(ev.baseProgressVersion ?? 0)
        if (base !== curVersion) outcome = 'CONFLICT'
        else {
          const next = schedule(p || null, Number(ev.rating))
          if (p) {
            db.prepare(`UPDATE user_word_progress SET ease=?, interval_days=?, repetitions=?, due_at=?, status=?, last_reviewed_at=?, correct_count=correct_count+?, wrong_count=wrong_count+?, progress_version=?, last_applied_event_id=? WHERE id=?`)
              .run(next.ease, next.interval_days, next.repetitions, next.due_at, next.status, receivedAt, Number(ev.rating) >= 2 ? 1 : 0, Number(ev.rating) === 0 ? 1 : 0, curVersion + 1, ev.eventId, p.id)
          } else {
            db.prepare(`INSERT INTO user_word_progress (user_id, word_id, status, ease, interval_days, repetitions, due_at, last_reviewed_at, correct_count, wrong_count, progress_version, last_applied_event_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
              .run(userId, ev.wordId, next.status, next.ease, next.interval_days, next.repetitions, next.due_at, receivedAt, Number(ev.rating) >= 2 ? 1 : 0, Number(ev.rating) === 0 ? 1 : 0, 1, ev.eventId)
          }
          pvAfter = curVersion + 1
          db.prepare('INSERT INTO review_logs (user_id, word_id, rating, prev_interval, new_interval) VALUES (?,?,?,?,?)').run(userId, ev.wordId, Number(ev.rating), p?.interval_days ?? 0, next.interval_days)
          applyWrong(userId, w, Number(ev.rating), ev.eventId)
          bumpWords(userId, businessDate)
          awardedPoints = addPoints(userId, { action: 'vocab', points: 2, maxPerDay: 30, note: '词汇复习' })
          const row = db.prepare('SELECT * FROM user_word_progress WHERE user_id=? AND word_id=?').get(userId, ev.wordId)
          changed.push(progressDTO(row))
        }
      }
      const receipt = { eventId: ev.eventId, clientSeq: String(seq), outcome, receiptRevision: String(revision + 1), progressVersionAfter: pvAfter != null ? String(pvAfter) : null, awardedPoints, receivedAt, effectiveAt: receivedAt, businessDate }
      db.prepare('INSERT INTO mobile_review_events (user_id, event_id, client_id, client_seq, word_id, canonical_hash, immutable_payload, outcome, receipt_revision, receipt, received_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(userId, ev.eventId, clientId, seq, ev.wordId, hash, JSON.stringify(ev), outcome, revision + 1, JSON.stringify(receipt), receivedAt)
      lastTerminal = seq; newCount++; results.push(receipt)
    }
    if (newCount > 0) {
      revision += 1
      db.prepare('UPDATE mobile_sync_heads SET revision=? WHERE user_id=?').run(revision, userId)
      db.prepare('INSERT INTO mobile_vocab_changes (user_id, revision, delta) VALUES (?,?,?)').run(userId, revision, JSON.stringify({ upserts: dedupeByWord(changed), tombstones: [] }))
    }
    db.prepare('UPDATE mobile_clients SET last_terminal_seq=?, expected_seq=? WHERE user_id=? AND client_id=?').run(lastTerminal, lastTerminal + 1, userId, clientId)
    db.exec('COMMIT')
    return { clientId, lastTerminalSeq: String(lastTerminal), expectedSeq: String(lastTerminal + 1), serverRevision: String(revision), catalogEpoch: String(epoch()), results, currentProgress: dedupeByWord(changed) }
  } catch (e) {
    try { db.exec('ROLLBACK') } catch {}
    return { error: 'INTERNAL_ERROR', status: 500, message: String(e.message || e) }
  }
}

export function syncState(userId, clientId) {
  const head = db.prepare('SELECT revision FROM mobile_sync_heads WHERE user_id=?').get(userId)
  const c = db.prepare('SELECT last_terminal_seq, expected_seq FROM mobile_clients WHERE user_id=? AND client_id=?').get(userId, clientId)
  return { catalogEpoch: String(epoch()), serverRevision: String(head?.revision || 0), lastTerminalSeq: String(c?.last_terminal_seq || 0), expectedSeq: String(c?.expected_seq || 1), protocolVersion: 1, mobileSync: true }
}

function signCursor(obj) { return Buffer.from(JSON.stringify({ ...obj, exp: Date.now() + CURSOR_TTL })).toString('base64url') }
function readCursor(s) { try { const o = JSON.parse(Buffer.from(String(s), 'base64url').toString('utf8')); if (!o || o.exp < Date.now()) return null; return o } catch { return null } }

export function changes(userId, cursor) {  const head = db.prepare('SELECT revision FROM mobile_sync_heads WHERE user_id=?').get(userId)
  const current = Number(head?.revision || 0)
  let from = 0, to = current
  if (cursor) {
    const c = readCursor(cursor)
    if (!c || Number(c.uid) !== Number(userId) || String(c.epoch) !== String(epoch())) return { error: 'CURSOR_EXPIRED', status: 410, message: '游标失效' }
    from = Number(c.from); to = c.to != null ? Number(c.to) : current
  }
  const rows = db.prepare('SELECT revision, delta FROM mobile_vocab_changes WHERE user_id=? AND revision > ? AND revision <= ? ORDER BY revision ASC LIMIT 21').all(userId, from, to)
  const page = rows.slice(0, 20)
  const hasMore = rows.length > 20
  const lastRev = page.length ? Number(page[page.length - 1].revision) : from
  const changesArr = page.map((r) => { let d = { upserts: [], tombstones: [] }; try { d = JSON.parse(r.delta) } catch {} return { revision: String(r.revision), upserts: d.upserts || [], tombstones: d.tombstones || [] } })
  const resp = { catalogEpoch: String(epoch()), fromRevision: String(from), toRevision: String(to), changes: changesArr, hasMore }
  if (hasMore) resp.nextCursor = signCursor({ uid: userId, epoch: epoch(), from: lastRev, to })
  else resp.checkpointCursor = signCursor({ uid: userId, epoch: epoch(), from: to, to: null })
  return resp
}

export function createSnapshot(userId) {
  const head = db.prepare('SELECT revision FROM mobile_sync_heads WHERE user_id=?').get(userId)
  const revision = Number(head?.revision || 0)
  const ep = epoch()
  const id = crypto.randomUUID()
  const expires = Date.now() + 15 * 60000
  db.prepare('INSERT INTO mobile_snapshots (id, user_id, epoch, at_revision, expires_at) VALUES (?,?,?,?,?)').run(id, userId, ep, revision, expires)
  const rows = db.prepare('SELECT * FROM user_word_progress WHERE user_id=?').all(userId)
  const ins = db.prepare('INSERT INTO mobile_snapshot_rows (snapshot_id, word_id, body) VALUES (?,?,?) ON CONFLICT (snapshot_id, word_id) DO NOTHING')
  for (const r of rows) ins.run(id, r.word_id, JSON.stringify(progressDTO(r)))
  return { snapshotId: id, catalogEpoch: String(ep), atRevision: String(revision), rowCount: rows.length, expiresAt: new Date(expires).toISOString() }
}

export function snapshotPage(userId, id, cursor) {
  const snap = db.prepare('SELECT * FROM mobile_snapshots WHERE id=? AND user_id=?').get(id, userId)
  if (!snap || Number(snap.expires_at) < Date.now()) return { error: 'SNAPSHOT_EXPIRED', status: 410, message: '快照失效' }
  let offset = 0
  if (cursor) {
    const c = readCursor(cursor)
    if (!c || Number(c.uid) !== Number(userId) || c.sid !== id) return { error: 'CURSOR_EXPIRED', status: 410, message: '分页游标失效' }
    offset = Number(c.off || 0)
  }
  const rows = db.prepare('SELECT word_id, body FROM mobile_snapshot_rows WHERE snapshot_id=? ORDER BY word_id LIMIT ? OFFSET ?').all(id, 501, offset)
  const page = rows.slice(0, 500)
  const hasMore = rows.length > 500
  const resp = { items: page.map((r) => { try { return JSON.parse(r.body) } catch { return null } }).filter(Boolean), nextPageCursor: hasMore ? signCursor({ uid: userId, epoch: Number(snap.epoch), sid: id, off: offset + 500 }) : null, complete: !hasMore }
  if (!hasMore) resp.checkpointCursor = signCursor({ uid: userId, epoch: Number(snap.epoch), from: Number(snap.at_revision), to: null })
  return resp
}
