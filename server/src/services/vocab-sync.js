// 服务端同步核心（B4）——异步、连接无关：所有函数接收一个 pg client，
// 由 Worker 在自己的连接上用 withTx 包裹执行，保证进度/日志/错题/日统计/积分同事务。
// 不得 import db.js（那会拉起主线程同步门面的 worker）；只依赖 crypto / srs / config。
import crypto from 'node:crypto'
import { schedule } from '../srs.js'
import config from '../config.js'

const DAILY_CAP = 300        // 与 rewards.js DAILY_CAP 保持一致
const VOCAB_MAX_PER_DAY = 30 // 与 core.routes 词汇积分上限保持一致

export class SyncError extends Error {
  constructor(code, status, message, details) {
    super(message || code)
    this.code = code
    this.status = status || 400
    this.details = details
  }
}

function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex') }
function asObj(v) { if (v == null) return null; return typeof v === 'string' ? JSON.parse(v) : v }
function businessDate(d = new Date(), tz = 'Asia/Shanghai') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

async function getEpoch(client) {
  const r = (await client.query('SELECT epoch FROM mobile_catalog_state WHERE singleton=TRUE')).rows[0]
  return Number(r?.epoch || 1)
}

function progressDTO(row) {
  return {
    wordId: row.word_id,
    progressVersion: String(row.progress_version || 0),
    lastAppliedEventId: row.last_applied_event_id || null,
    ease: Number(row.ease),
    intervalDays: Number(row.interval_days),
    repetitions: Number(row.repetitions),
    dueAt: row.due_at || null,
    status: row.status,
    lastReviewedAt: row.last_reviewed_at || null,
    correctCount: Number(row.correct_count || 0),
    wrongCount: Number(row.wrong_count || 0),
  }
}
function dedupeByWord(list) { const m = new Map(); for (const x of list) m.set(x.wordId, x); return [...m.values()] }

function canonicalHash(userId, clientId, ev) {
  const arr = [1, Number(userId), String(clientId), String(ev.eventId), String(ev.clientSeq), ev.type || 'vocab.review', String(ev.wordId), Number(ev.rating), ev.packId || '', ev.packVersion || '', String(ev.baseProgressVersion ?? 0), ev.dependsOnEventId || null, ev.occurredAtClaimed || '']
  return sha256(JSON.stringify(arr))
}

async function awardVocabPoints(client, userId, date) {
  await client.query('INSERT INTO user_points (user_id, balance, total_earned) VALUES ($1,0,0) ON CONFLICT (user_id) DO NOTHING', [userId])
  await client.query('SELECT user_id FROM user_points WHERE user_id=$1 FOR UPDATE', [userId])
  const sum = Number((await client.query('SELECT COALESCE(SUM(points),0) s FROM point_logs WHERE user_id=$1 AND date=$2 AND points>0', [userId, date])).rows[0].s)
  if (sum >= DAILY_CAP) return 0
  const got = Number((await client.query("SELECT COALESCE(SUM(points),0) s FROM point_logs WHERE user_id=$1 AND action='vocab' AND date=$2", [userId, date])).rows[0].s)
  let award = Math.min(2, VOCAB_MAX_PER_DAY - got)
  if (award <= 0) return 0
  award = Math.min(award, DAILY_CAP - sum)
  if (award <= 0) return 0
  await client.query('UPDATE user_points SET balance=balance+$1, total_earned=total_earned+$1 WHERE user_id=$2', [award, userId])
  await client.query("INSERT INTO point_logs (user_id, action, points, note, date) VALUES ($1,'vocab',$2,'词汇复习',$3)", [userId, award, date])
  return award
}

async function bumpWords(client, userId, date) {
  await client.query('INSERT INTO daily_stats (user_id, date, words_learned) VALUES ($1,$2,1) ON CONFLICT (user_id, date) DO UPDATE SET words_learned = daily_stats.words_learned + 1', [userId, date])
}

async function applyWrong(client, userId, w, rating) {
  if (rating <= 1) {
    const stem = `${w.word}${w.pos ? ' ' + w.pos : ''} —— ${w.meaning || ''}`
    const analysis = `音标：${w.phonetic || ''}；释义：${w.meaning || ''}`
    await client.query(`INSERT INTO wrong_questions (user_id, source, ref_id, section, knowledge_point, stem, options_json, answer_idx, chosen_idx, analysis)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (user_id, source, ref_id) DO UPDATE SET chosen_idx=EXCLUDED.chosen_idx, resolved=0, retry_correct=0`,
      [userId, 'vocab', w.id, 'vocab', '词汇辨析', stem, '[]', null, rating, analysis])
  } else {
    await client.query("UPDATE wrong_questions SET resolved=1 WHERE user_id=$1 AND source='vocab' AND ref_id=$2", [userId, w.id])
  }
}

export async function pushEvents(client, { userId, clientId, events }) {
  if (!Array.isArray(events) || !events.length) throw new SyncError('INVALID_REQUEST', 400, 'events 为空')
  if (events.length > 100) throw new SyncError('PAYLOAD_TOO_LARGE', 413, '单批最多 100 事件')
  await client.query('INSERT INTO mobile_clients (user_id, client_id) VALUES ($1,$2) ON CONFLICT (user_id, client_id) DO NOTHING', [userId, clientId])
  const cRow = (await client.query('SELECT last_terminal_seq FROM mobile_clients WHERE user_id=$1 AND client_id=$2 FOR UPDATE', [userId, clientId])).rows[0]
  let lastTerminal = Number(cRow.last_terminal_seq || 0)
  await client.query('INSERT INTO mobile_sync_heads (user_id, revision) VALUES ($1,0) ON CONFLICT (user_id) DO NOTHING', [userId])
  let revision = Number((await client.query('SELECT revision FROM mobile_sync_heads WHERE user_id=$1 FOR UPDATE', [userId])).rows[0].revision || 0)

  const receivedAt = new Date()
  const receivedIso = receivedAt.toISOString()
  const bDate = businessDate(receivedAt)
  const results = []; const changed = []; let newCount = 0

  for (const ev of events) {
    const seq = Number(ev.clientSeq)
    if (!ev.eventId || !ev.wordId || !Number.isFinite(seq) || seq <= 0 || ![0, 1, 2, 3].includes(Number(ev.rating))) {
      throw new SyncError('INVALID_REQUEST', 400, '事件字段不合法')
    }
    const hash = canonicalHash(userId, clientId, ev)
    const ex = (await client.query('SELECT canonical_hash, receipt FROM mobile_review_events WHERE user_id=$1 AND event_id=$2', [userId, ev.eventId])).rows[0]
    if (ex) {
      if (ex.canonical_hash !== hash) throw new SyncError('IDEMPOTENCY_CONFLICT', 409, 'eventId 相同但内容不同')
      results.push(asObj(ex.receipt)); continue
    }
    const seqOwner = (await client.query('SELECT event_id FROM mobile_review_events WHERE user_id=$1 AND client_id=$2 AND client_seq=$3', [userId, clientId, seq])).rows[0]
    if (seqOwner) throw new SyncError('SEQUENCE_CONFLICT', 409, 'seq 已被其他事件占用')
    if (seq !== lastTerminal + 1) throw new SyncError('SEQUENCE_GAP', 409, '序号缺口', { expectedSeq: String(lastTerminal + 1), receivedSeq: String(seq) })

    const w = (await client.query('SELECT * FROM words WHERE id=$1', [ev.wordId])).rows[0]
    let outcome = 'APPLIED', pvAfter = null, awardedPoints = 0
    if (!w) {
      outcome = 'WORD_UNAVAILABLE'
    } else {
      const p = (await client.query('SELECT * FROM user_word_progress WHERE user_id=$1 AND word_id=$2', [userId, ev.wordId])).rows[0]
      const curVersion = Number(p?.progress_version || 0)
      const base = Number(ev.baseProgressVersion ?? 0)
      if (base !== curVersion) {
        outcome = 'CONFLICT'
      } else {
        const next = schedule(p || null, Number(ev.rating), receivedAt.getTime())
        const correct = Number(ev.rating) >= 2 ? 1 : 0
        const wrong = Number(ev.rating) === 0 ? 1 : 0
        if (p) {
          await client.query(`UPDATE user_word_progress SET ease=$1, interval_days=$2, repetitions=$3, due_at=$4, status=$5, last_reviewed_at=$6,
            correct_count=correct_count+$7, wrong_count=wrong_count+$8, progress_version=$9, last_applied_event_id=$10 WHERE id=$11`,
            [next.ease, next.interval_days, next.repetitions, next.due_at, next.status, receivedIso, correct, wrong, curVersion + 1, ev.eventId, p.id])
        } else {
          await client.query(`INSERT INTO user_word_progress (user_id, word_id, status, ease, interval_days, repetitions, due_at, last_reviewed_at, correct_count, wrong_count, progress_version, last_applied_event_id)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
            [userId, ev.wordId, next.status, next.ease, next.interval_days, next.repetitions, next.due_at, receivedIso, correct, wrong, curVersion + 1, ev.eventId])
        }
        pvAfter = curVersion + 1
        await client.query('INSERT INTO review_logs (user_id, word_id, rating, prev_interval, new_interval) VALUES ($1,$2,$3,$4,$5)', [userId, ev.wordId, Number(ev.rating), p?.interval_days ?? 0, next.interval_days])
        await applyWrong(client, userId, w, Number(ev.rating))
        await bumpWords(client, userId, bDate)
        awardedPoints = await awardVocabPoints(client, userId, bDate)
        const row = (await client.query('SELECT * FROM user_word_progress WHERE user_id=$1 AND word_id=$2', [userId, ev.wordId])).rows[0]
        changed.push(progressDTO(row))
      }
    }

    const receipt = { eventId: ev.eventId, clientSeq: String(seq), outcome, receiptRevision: String(revision + 1), progressVersionAfter: pvAfter != null ? String(pvAfter) : null, awardedPoints, receivedAt: receivedIso, effectiveAt: receivedIso, businessDate: bDate }
    await client.query(`INSERT INTO mobile_review_events (user_id, event_id, client_id, client_seq, word_id, canonical_hash, immutable_payload, outcome, receipt_revision, receipt, received_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [userId, ev.eventId, clientId, seq, ev.wordId, hash, JSON.stringify(ev), outcome, revision + 1, JSON.stringify(receipt), receivedIso])
    lastTerminal = seq; newCount++; results.push(receipt)
  }

  if (newCount > 0) {
    revision += 1
    await client.query('UPDATE mobile_sync_heads SET revision=$1 WHERE user_id=$2', [revision, userId])
    const delta = { upserts: dedupeByWord(changed), tombstones: [] }
    await client.query('INSERT INTO mobile_vocab_changes (user_id, revision, delta) VALUES ($1,$2,$3)', [userId, revision, JSON.stringify(delta)])
  }
  await client.query('UPDATE mobile_clients SET last_terminal_seq=$1 WHERE user_id=$2 AND client_id=$3', [lastTerminal, userId, clientId])
  const ep = await getEpoch(client)
  return { clientId, lastTerminalSeq: String(lastTerminal), expectedSeq: String(lastTerminal + 1), serverRevision: String(revision), catalogEpoch: String(ep), results, currentProgress: dedupeByWord(changed) }
}

export async function syncState(client, { userId, clientId }) {
  const ep = await getEpoch(client)
  const head = (await client.query('SELECT revision, min_retained_revision FROM mobile_sync_heads WHERE user_id=$1', [userId])).rows[0]
  const c = (await client.query('SELECT last_terminal_seq FROM mobile_clients WHERE user_id=$1 AND client_id=$2', [userId, clientId])).rows[0]
  const last = Number(c?.last_terminal_seq || 0)
  return {
    clientId, lastTerminalSeq: String(last), expectedSeq: String(last + 1),
    serverRevision: String(head?.revision || 0), minRetainedRevision: String(head?.min_retained_revision || 0),
    catalogEpoch: String(ep), businessTimezone: 'Asia/Shanghai', serverTime: new Date().toISOString(), mobileSyncEnabled: true,
  }
}

// 旧 Web 在线评分（B3）：与 push 共用同一套 SQL / 锁序与 revision，保证跨端一致。
// 返回 { next, awardedPoints, revision }, next 结构与此前 core.routes 的 schedule() 返回一致。
export async function applyWebReview(client, { userId, wordId, rating }) {
  const r = Number(rating)
  if (![0, 1, 2, 3].includes(r)) throw new SyncError('INVALID_REQUEST', 400, '无效的评分')
  await client.query('INSERT INTO mobile_sync_heads (user_id, revision) VALUES ($1,0) ON CONFLICT (user_id) DO NOTHING', [userId])
  let revision = Number((await client.query('SELECT revision FROM mobile_sync_heads WHERE user_id=$1 FOR UPDATE', [userId])).rows[0].revision || 0)
  const w = (await client.query('SELECT * FROM words WHERE id=$1', [wordId])).rows[0]
  if (!w) throw new SyncError('WORD_UNAVAILABLE', 404, '词条不存在')
  const p = (await client.query('SELECT * FROM user_word_progress WHERE user_id=$1 AND word_id=$2', [userId, wordId])).rows[0]
  const curVersion = Number(p?.progress_version || 0)
  const now = new Date()
  const nowIso = now.toISOString()
  const bDate = businessDate(now)
  const next = schedule(p || null, r, now.getTime())
  const correct = r >= 2 ? 1 : 0
  const wrong = r === 0 ? 1 : 0
  const evId = crypto.randomUUID()
  if (p) {
    await client.query(`UPDATE user_word_progress SET ease=$1, interval_days=$2, repetitions=$3, due_at=$4, status=$5, last_reviewed_at=$6,
      correct_count=correct_count+$7, wrong_count=wrong_count+$8, progress_version=$9, last_applied_event_id=$10 WHERE id=$11`,
      [next.ease, next.interval_days, next.repetitions, next.due_at, next.status, nowIso, correct, wrong, curVersion + 1, evId, p.id])
  } else {
    await client.query(`INSERT INTO user_word_progress (user_id, word_id, status, ease, interval_days, repetitions, due_at, last_reviewed_at, correct_count, wrong_count, progress_version, last_applied_event_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [userId, wordId, next.status, next.ease, next.interval_days, next.repetitions, next.due_at, nowIso, correct, wrong, curVersion + 1, evId])
  }
  await client.query('INSERT INTO review_logs (user_id, word_id, rating, prev_interval, new_interval) VALUES ($1,$2,$3,$4,$5)', [userId, wordId, r, p?.interval_days ?? 0, next.interval_days])
  await applyWrong(client, userId, w, r)
  await bumpWords(client, userId, bDate)
  const awardedPoints = await awardVocabPoints(client, userId, bDate)
  const row = (await client.query('SELECT * FROM user_word_progress WHERE user_id=$1 AND word_id=$2', [userId, wordId])).rows[0]
  revision += 1
  await client.query('UPDATE mobile_sync_heads SET revision=$1 WHERE user_id=$2', [revision, userId])
  const delta = { upserts: [progressDTO(row)], tombstones: [] }
  await client.query('INSERT INTO mobile_vocab_changes (user_id, revision, delta) VALUES ($1,$2,$3)', [userId, revision, JSON.stringify(delta)])
  return { next, awardedPoints, revision: String(revision), progress: progressDTO(row) }
}

// ---- 快照 ----
export async function createSnapshot(client, { userId }) {
  const ep = await getEpoch(client)
  const revision = Number((await client.query('SELECT revision FROM mobile_sync_heads WHERE user_id=$1', [userId])).rows[0].revision || 0)
  const id = crypto.randomUUID()
  await client.query("INSERT INTO mobile_snapshots (id, user_id, epoch, at_revision, expires_at) VALUES ($1,$2,$3,$4, now() + interval '15 minutes')", [id, userId, ep, revision])
  const rows = (await client.query('SELECT * FROM user_word_progress WHERE user_id=$1', [userId])).rows
  for (const r of rows) {
    await client.query('INSERT INTO mobile_snapshot_rows (snapshot_id, word_id, body) VALUES ($1,$2,$3) ON CONFLICT (snapshot_id, word_id) DO NOTHING', [id, r.word_id, JSON.stringify(progressDTO(r))])
  }
  const srow = (await client.query('SELECT expires_at FROM mobile_snapshots WHERE id=$1', [id])).rows[0]
  return { snapshotId: id, catalogEpoch: String(ep), atRevision: String(revision), rowCount: rows.length, pageCursor: 'opaque-first-page', expiresAt: srow.expires_at instanceof Date ? srow.expires_at.toISOString() : String(srow.expires_at) }
}

export async function snapshotPage(client, { userId, snapshotId, cursor }) {
  const snap = (await client.query('SELECT *, (expires_at > now()) AS alive FROM mobile_snapshots WHERE id=$1 AND user_id=$2', [snapshotId, userId])).rows[0]
  if (!snap || !snap.alive) throw new SyncError('SNAPSHOT_EXPIRED', 410, '快照已失效')
  let offset = 0
  if (cursor) {
    const c = readCursor(cursor)
    if (!c || Number(c.uid) !== Number(userId) || c.sid !== snapshotId) throw new SyncError('CURSOR_EXPIRED', 410, '分页游标失效')
    offset = Number(c.off || 0)
  }
  const rows = (await client.query('SELECT word_id, body FROM mobile_snapshot_rows WHERE snapshot_id=$1 ORDER BY word_id LIMIT 501 OFFSET $2', [snapshotId, offset])).rows
  const page = rows.slice(0, 500)
  const hasMore = rows.length > 500
  const resp = { items: page.map((r) => asObj(r.body)), nextPageCursor: hasMore ? signCursor({ uid: userId, epoch: Number(snap.epoch), sid: snapshotId, off: offset + 500 }) : null, complete: !hasMore }
  if (!hasMore) resp.checkpointCursor = signCursor({ uid: userId, epoch: Number(snap.epoch), from: Number(snap.at_revision), to: null })
  return resp
}

// ---- 增量 ----
export async function changes(client, { userId, cursor }) {
  const ep = await getEpoch(client)
  const current = Number((await client.query('SELECT revision FROM mobile_sync_heads WHERE user_id=$1', [userId])).rows[0]?.revision || 0)
  let from = 0, to = current
  if (cursor) {
    const c = readCursor(cursor)
    if (!c || Number(c.uid) !== Number(userId) || String(c.epoch) !== String(ep)) throw new SyncError('CURSOR_EXPIRED', 410, '游标失效')
    from = Number(c.from); to = c.to != null ? Number(c.to) : current
  }
  const rows = (await client.query('SELECT revision, delta FROM mobile_vocab_changes WHERE user_id=$1 AND revision>$2 AND revision<=$3 ORDER BY revision ASC LIMIT 21', [userId, from, to])).rows
  const page = rows.slice(0, 20)
  const hasMore = rows.length > 20
  const lastRev = page.length ? Number(page[page.length - 1].revision) : from
  const arr = page.map((r) => { const d = asObj(r.delta) || {}; return { revision: String(r.revision), upserts: d.upserts || [], tombstones: d.tombstones || [] } })
  const resp = { catalogEpoch: String(ep), fromRevision: String(from), toRevision: String(to), changes: arr, hasMore }
  if (hasMore) resp.nextCursor = signCursor({ uid: userId, epoch: ep, from: lastRev, to })
  else resp.checkpointCursor = signCursor({ uid: userId, epoch: ep, from: to, to: null })
  return resp
}

// ---- 游标签名（HMAC，防篡改）----
const CURSOR_KEY = crypto.createHash('sha256').update('cursor:' + (process.env.MOBILE_CURSOR_KEY || config.jwt.secret)).digest()
function signCursor(obj) {
  const body = Buffer.from(JSON.stringify({ ...obj, exp: Date.now() + 2 * 3600 * 1000 })).toString('base64url')
  const sig = crypto.createHmac('sha256', CURSOR_KEY).update(body).digest('base64url')
  return body + '.' + sig
}
function readCursor(s) {
  const [body, sig] = String(s).split('.')
  if (!body || !sig) return null
  const exp = crypto.createHmac('sha256', CURSOR_KEY).update(body).digest('base64url')
  if (exp !== sig) return null
  try { const o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); if (!o || o.exp < Date.now()) return null; return o } catch { return null }
}
