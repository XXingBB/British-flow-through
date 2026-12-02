import express from 'express'
import { db } from '../db.js'
import { requireAuth, requireAdmin } from '../auth.js'
import { FEATURES, monthStr } from '../features.js'
import { getMembership, getPoints } from '../rewards.js'
import { todayStr } from '../srs.js'
import bcrypt from 'bcryptjs'
import { regionOf } from '../geo.js'
import { validatePagination, validateProfileFields, validateWordFields, EXAMS } from '../validation.js'
import { withAdminTarget } from '../record-locks.js'

const router = express.Router()
router.use(requireAuth, requireAdmin, validatePagination)

function updateRole(user, role, adminCount) {
  if (user.role === 'admin' && role !== 'admin') {
    if (adminCount <= 1) throw Object.assign(new Error('至少保留一个管理员'), { status: 400 })
  }
  db.prepare('UPDATE users SET role=? WHERE id=?').run(role, user.id)
}

function removeWord(id) {
  if (!db.prepare('SELECT id FROM words WHERE id=? FOR UPDATE').get(id)) return
  db.prepare('DELETE FROM user_word_progress WHERE word_id=?').run(id)
  db.prepare('DELETE FROM review_logs WHERE word_id=?').run(id)
  db.prepare('DELETE FROM word_meta WHERE word_id=?').run(id)
  db.prepare("DELETE FROM wrong_questions WHERE source='vocab' AND ref_id=?").run(id)
  // Preserve the learner's written history while removing its live word link.
  db.prepare('UPDATE sentence_submissions SET word_id=NULL WHERE word_id=?').run(id)
  db.prepare('DELETE FROM words WHERE id=?').run(id)
}

router.get('/overview', async (req, res) => {
  const today = todayStr()
  const month = monthStr()
  const users = Number(db.prepare('SELECT COUNT(*) c FROM users').get().c)
  const onboarded = Number(db.prepare('SELECT COUNT(*) c FROM users WHERE onboarded=1').get().c)
  const activeToday = Number(db.prepare('SELECT COUNT(DISTINCT user_id) c FROM daily_stats WHERE date=?').get(today).c)
  const aiToday = Number(db.prepare('SELECT COALESCE(SUM(ai_calls),0) c FROM daily_stats WHERE date=?').get(today).c)
  const aiMonth = Number(db.prepare('SELECT COALESCE(SUM("count"),0) c FROM feature_usage WHERE month=?').get(month).c)
  const pointsIssued = Number(db.prepare('SELECT COALESCE(SUM(total_earned),0) c FROM user_points').get().c)
  const pointsBalance = Number(db.prepare('SELECT COALESCE(SUM(balance),0) c FROM user_points').get().c)
  const members = Number(db.prepare("SELECT COUNT(*) c FROM memberships WHERE tier='member' AND expires_at > ?").get(new Date().toISOString()).c)
  const paidOrders = Number(db.prepare("SELECT COUNT(*) c FROM orders WHERE status='paid'").get().c)
  const paidRevenueCents = Number(db.prepare("SELECT COALESCE(SUM(amount_cents),0) c FROM orders WHERE status='paid'").get().c)
  const words = Number(db.prepare('SELECT COUNT(*) c FROM words').get().c)
  const listening = Number(db.prepare('SELECT COUNT(*) c FROM listening_items').get().c)
  const prompts = Number(db.prepare('SELECT COUNT(*) c FROM writing_prompts').get().c)

  const usageRows = db.prepare('SELECT feature, COALESCE(SUM("count"),0) c FROM feature_usage WHERE month=? GROUP BY feature').all(month)
  const usageMap = Object.fromEntries(usageRows.map((r) => [r.feature, r.c]))
  const featureUsage = Object.keys(FEATURES).map((k) => ({ feature: k, name: FEATURES[k].name, costPoints: FEATURES[k].costPoints, total: Number(usageMap[k] || 0) }))

  const trend = []
  for (let i = 13; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i)
    const ds = todayStr(d)
    const row = db.prepare('SELECT COALESCE(SUM(ai_calls),0) c, COALESCE(SUM(writings),0) w, COALESCE(SUM(sentences),0) s FROM daily_stats WHERE date=?').get(ds)
    trend.push({ date: ds, ai: Number(row.c), writings: Number(row.w), sentences: Number(row.s) })
  }

  // 用户画像
  const byExam = db.prepare("SELECT exam_goal exam, COUNT(*) c FROM users WHERE exam_goal IS NOT NULL AND exam_goal!='' GROUP BY exam_goal ORDER BY c DESC").all().map((r) => ({ exam: r.exam, c: Number(r.c) }))
  const cefr = db.prepare("SELECT COALESCE(cefr,'未测评') cefr, COUNT(*) c FROM user_profile GROUP BY COALESCE(cefr,'未测评') ORDER BY c DESC").all().map((r) => ({ cefr: r.cefr, c: Number(r.c) }))
  const newUsers7 = Number(db.prepare("SELECT COUNT(*) c FROM users WHERE created_at >= to_char(now() - interval '7 days','YYYY-MM-DD HH24:MI:SS')").get().c)
  const assessed = Number(db.prepare('SELECT COUNT(*) c FROM user_profile').get().c)
  const mockUsers = Number(db.prepare('SELECT COUNT(DISTINCT user_id) c FROM mock_attempts').get().c)
  const active7 = Number(db.prepare('SELECT COUNT(DISTINCT user_id) c FROM daily_stats WHERE date >= ?').get(new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10)).c)
  const tested = Number(db.prepare('SELECT COUNT(*) c FROM assessment_sessions').get().c)

  // IP / 地区统计
  const vrows = db.prepare('SELECT ip, hits, last_seen, country, region FROM visit_stats ORDER BY hits DESC LIMIT 8').all()
  const regionItems = []
  for (const v of vrows) {
    let reg = v.region
    if (!reg) { const g = await regionOf(v.ip); reg = g.region; try { db.prepare('UPDATE visit_stats SET region=?, country=? WHERE ip=?').run(g.region, g.country, v.ip) } catch {} }
    regionItems.push({ ip: v.ip, region: reg || '未知', hits: Number(v.hits), lastSeen: v.last_seen })
  }
  const uniqueIps = Number(db.prepare('SELECT COUNT(*) c FROM visit_stats').get().c)
  const totalVisits = Number(db.prepare('SELECT COALESCE(SUM(hits),0) c FROM visit_stats').get().c)

  // 社区
  const posts = Number(db.prepare('SELECT COUNT(*) c FROM community_posts').get().c)
  const likes = Number(db.prepare('SELECT COALESCE(SUM(likes),0) c FROM community_posts').get().c)
  const todayPosts = Number(db.prepare("SELECT COUNT(*) c FROM community_posts WHERE created_at >= to_char(now() - interval '1 day','YYYY-MM-DD HH24:MI:SS')").get().c)
  const topPosters = db.prepare('SELECT u.id,u.nickname,u.email,COUNT(p.id) c FROM community_posts p JOIN users u ON u.id=p.user_id GROUP BY u.id,u.nickname,u.email ORDER BY c DESC LIMIT 5').all().map((r) => ({ name: r.nickname || String(r.email).split('@')[0], c: Number(r.c) }))

  res.json({
    kpi: { users, onboarded, activeToday, aiToday, aiMonth, pointsIssued, pointsBalance, members, paidOrders, revenueReal: Math.round(paidRevenueCents / 100), revenueMock: members * 29 },
    content: { words, listening, prompts },
    featureUsage, trend, month,
    persona: { byExam, cefr, newUsers7, funnel: { registered: users, onboarded, assessed, mock: mockUsers, active7, tested } },
    region: { items: regionItems, uniqueIps, totalVisits },
    community: { posts, likes, todayPosts, topPosters },
  })
})

router.get('/users', (req, res) => {
  const q = (req.query.q || '').trim()
  const limit = Math.min(Number(req.query.limit) || 20, 100)
  const offset = Number(req.query.offset) || 0
  const where = q ? 'WHERE email LIKE ? OR nickname LIKE ?' : ''
  const args = q ? [`%${q}%`, `%${q}%`] : []
  const total = db.prepare(`SELECT COUNT(*) c FROM users ${where}`).get(...args).c
  const rows = db.prepare(`SELECT * FROM users ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset)
  const items = rows.map((u) => {
    const pts = getPoints(u.id)
    const mem = getMembership(u.id)
    const aiToday = db.prepare('SELECT COALESCE(ai_calls,0) c FROM daily_stats WHERE user_id=? AND date=?').get(u.id, todayStr())?.c || 0
    const learned = db.prepare("SELECT COUNT(*) c FROM user_word_progress WHERE user_id=? AND status!='new'").get(u.id).c
    return {
      id: u.id, email: u.email, nickname: u.nickname, role: u.role || 'user',
      examGoal: u.exam_goal, onboarded: !!u.onboarded, createdAt: u.created_at,
      points: pts.balance, member: mem.tier, memberExpires: mem.expiresAt, aiToday, learned,
    }
  })
  res.json({ total, items })
})

router.post('/users/:id/role', (req, res) => {
  if (!['admin', 'user'].includes(req.body?.role)) return res.status(400).json({ error: '角色不正确' })
  const role = req.body?.role === 'admin' ? 'admin' : 'user'
  withAdminTarget(req.user.id, req.params.id, ({ target, adminCount }) => updateRole(target, role, adminCount))
  res.json({ ok: true, role })
})

router.get('/users/:id', async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id)
  if (!u) return res.status(404).json({ error: '用户不存在' })
  const pts = getPoints(u.id); const mem = getMembership(u.id)
  const learned = Number(db.prepare("SELECT COUNT(*) c FROM user_word_progress WHERE user_id=? AND status!='new'").get(u.id).c)
  const due = Number(db.prepare("SELECT COUNT(*) c FROM user_word_progress WHERE user_id=? AND status!='mastered' AND due_at<=?").get(u.id, new Date().toISOString()).c)
  const wrong = Number(db.prepare('SELECT COUNT(*) c FROM wrong_questions WHERE user_id=? AND resolved=0').get(u.id).c)
  const mockBest = Number(db.prepare('SELECT COALESCE(MAX(score*100.0/NULLIF(total,0)),0) b FROM mock_attempts WHERE user_id=?').get(u.id).b)
  const profile = db.prepare('SELECT * FROM user_profile WHERE user_id=?').get(u.id) || null
  const invited = Number(db.prepare('SELECT COUNT(*) c FROM invite_records WHERE inviter_id=?').get(u.id).c)
  let region = null; if (u.last_ip) region = await regionOf(u.last_ip)
  const activity = db.prepare('SELECT date, minutes, words_learned, writings, sentences, ai_calls FROM daily_stats WHERE user_id=? ORDER BY date DESC LIMIT 7').all(u.id)
  res.json({
    user: { id: u.id, email: u.email, nickname: u.nickname, role: u.role || 'user', examGoal: u.exam_goal, targetScore: u.target_score, examDate: u.exam_date, onboarded: !!u.onboarded, createdAt: u.created_at, lastIp: u.last_ip, lastLoginAt: u.last_login_at, registerIp: u.register_ip, region: region ? region.region : '', country: region ? region.country : '', points: pts.balance, totalEarned: pts.totalEarned, member: mem.tier, memberExpires: mem.expiresAt, learned, due, wrong, mockBest: Math.round(mockBest), invited },
    profile, activity,
  })
})

router.post('/users', (req, res) => {
  const { email, password, nickname = '', examGoal = '', targetScore = '', role = 'user' } = req.body || {}
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: '邮箱格式不正确' })
  if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: '密码至少 6 位' })
  const error = validateProfileFields(req.body)
  if (error) return res.status(400).json({ error })
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) return res.status(409).json({ error: '邮箱已存在' })
  const hash = bcrypt.hashSync(password, 10)
  const info = db.prepare("INSERT INTO users (email,password_hash,nickname,email_verified,exam_goal,target_score,role,onboarded) VALUES (?,?,?,1,?,?,?,1)")
    .run(email, hash, nickname || String(email).split('@')[0], examGoal, targetScore, role === 'admin' ? 'admin' : 'user')
  res.json({ ok: true, id: info.lastInsertRowid })
})

router.put('/users/:id', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id)
  if (!u) return res.status(404).json({ error: '用户不存在' })
  const b = req.body || {}
  const error = validateProfileFields(b)
  if (error) return res.status(400).json({ error })
  if (b.role !== undefined && !['admin', 'user'].includes(b.role)) return res.status(400).json({ error: '角色不正确' })
  withAdminTarget(req.user.id, req.params.id, ({ target, adminCount }) => {
    const nickname = b.nickname ?? target.nickname
    const examGoal = b.examGoal ?? target.exam_goal
    const targetScore = b.targetScore ?? target.target_score
    const examDate = b.examDate ?? target.exam_date
    const role = b.role ?? target.role ?? 'user'
    updateRole(target, role, adminCount)
    db.prepare('UPDATE users SET nickname=?, exam_goal=?, target_score=?, exam_date=? WHERE id=?').run(nickname, examGoal, targetScore, examDate, req.params.id)
  })
  res.json({ ok: true })
})

router.delete('/users/:id', (req, res) => {
  const id = Number(req.params.id)
  if (id === Number(req.user.id)) return res.status(400).json({ error: '不能删除当前登录账号' })
  withAdminTarget(req.user.id, id, ({ target: u, adminCount }) => {
    if (u.role === 'admin' && adminCount <= 1) throw Object.assign(new Error('至少保留一个管理员'), { status: 400 })
    // Remove likes on this author's posts even when another user created them.
    db.prepare('DELETE FROM post_likes WHERE post_id IN (SELECT id FROM community_posts WHERE user_id=?)').run(id)
    const likedPosts = db.prepare('SELECT post_id FROM post_likes WHERE user_id=?').all(id)
    db.prepare('DELETE FROM post_likes WHERE user_id=?').run(id)
    for (const p of likedPosts) db.prepare('UPDATE community_posts SET likes=(SELECT COUNT(*) FROM post_likes WHERE post_id=?) WHERE id=?').run(p.post_id, p.post_id)
    const tables = ['refresh_tokens', 'orders', 'submit_events', 'user_word_progress', 'review_logs', 'daily_stats', 'writing_submissions', 'sentence_submissions', 'coach_messages', 'user_plans', 'speaking_sessions', 'user_points', 'point_logs', 'checkins', 'memberships', 'redeem_logs', 'user_bonus', 'feature_usage', 'user_profile', 'assessment_sessions', 'mock_attempts', 'wrong_questions', 'notifications', 'community_posts', 'group_members', 'pack_word_status']
    for (const t of tables) db.prepare(`DELETE FROM ${t} WHERE user_id=?`).run(id)
    db.prepare('DELETE FROM email_codes WHERE email=?').run(u.email)
    db.prepare('DELETE FROM invite_records WHERE inviter_id=? OR invitee_id=?').run(id, id)
    db.prepare('UPDATE users SET invited_by=NULL WHERE invited_by=?').run(id)
    db.prepare('UPDATE visit_stats SET user_id=NULL WHERE user_id=?').run(id)
    db.prepare('DELETE FROM users WHERE id=?').run(id)
  })
  res.json({ ok: true })
})

router.get('/orders', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200)
  const rows = db.prepare('SELECT o.*, u.nickname, u.email FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT ?').all(limit)
  const revenueCents = Number(db.prepare("SELECT COALESCE(SUM(amount_cents),0) c FROM orders WHERE status='paid'").get().c)
  res.json({ items: rows.map((o) => ({ id: o.id, product: o.product_name, amount: o.amount_cents / 100, provider: o.provider, status: o.status, user: o.nickname || String(o.email).split('@')[0], email: o.email, createdAt: o.created_at, paidAt: o.paid_at, txn: o.transaction_id })), revenue: revenueCents / 100, total: rows.length })
})

router.get('/content', (req, res) => {
  const byExam = db.prepare("SELECT exam, COUNT(*) c FROM words WHERE kind='word' GROUP BY exam").all()
  res.json({
    words: db.prepare('SELECT COUNT(*) c FROM words').get().c,
    byExam,
    listening: db.prepare('SELECT COUNT(*) c FROM listening_items').get().c,
    prompts: db.prepare('SELECT COUNT(*) c FROM writing_prompts').get().c,
  })
})

// ---------- 词汇管理（增删改查 / 批量导入） ----------
router.get('/words', (req, res) => {
  const q = (req.query.q || '').trim()
  const exam = req.query.exam || ''
  const limit = Math.min(Number(req.query.limit) || 20, 100)
  const offset = Number(req.query.offset) || 0
  const where = []; const args = []
  if (q) { where.push('(word LIKE ? OR meaning LIKE ?)'); args.push(`%${q}%`, `%${q}%`) }
  if (exam) { where.push('exam = ?'); args.push(exam) }
  const wsql = where.length ? 'WHERE ' + where.join(' AND ') : ''
  const total = db.prepare(`SELECT COUNT(*) c FROM words ${wsql}`).get(...args).c
  const items = db.prepare(`SELECT id, word, phonetic, pos, meaning, exam, kind, difficulty, freq, tags FROM words ${wsql} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset)
  res.json({ total, items })
})

function wordPayload(b) {
  return {
    word: typeof b.word === 'string' ? b.word.trim() : '',
    phonetic: b.phonetic || '',
    pos: b.pos || '',
    meaning: b.meaning || '',
    exam: b.exam || 'cet4',
    kind: b.kind || 'word',
    difficulty: b.difficulty || '',
    tags: Array.isArray(b.tags) ? JSON.stringify(b.tags) : (b.tags || '[]'),
  }
}

router.post('/words', (req, res) => {
  const error = validateWordFields(req.body)
  if (error) return res.status(400).json({ error })
  const p = wordPayload(req.body || {})
  if (!p.word) return res.status(400).json({ error: '单词不能为空' })
  if (!EXAMS.includes(p.exam)) return res.status(400).json({ error: '考试类型不正确' })
  const id = req.body?.id || `${p.exam}-${Date.now()}${Math.floor(Math.random() * 100)}`
  const exists = db.prepare('SELECT id FROM words WHERE id=?').get(id)
  if (exists) return res.status(409).json({ error: '词条ID已存在' })
  db.prepare(`INSERT INTO words (id, word, phonetic, pos, meaning, exam, kind, difficulty, tags, source_table)
    VALUES (?,?,?,?,?,?,?,?,?,'admin')`).run(id, p.word, p.phonetic, p.pos, p.meaning, p.exam, p.kind, p.difficulty, p.tags)
  res.json({ ok: true, id })
})

router.put('/words/:id', (req, res) => {
  const error = validateWordFields(req.body)
  if (error) return res.status(400).json({ error })
  const cur = db.prepare('SELECT * FROM words WHERE id=?').get(req.params.id)
  if (!cur) return res.status(404).json({ error: '词条不存在' })
  const p = wordPayload({ ...cur, ...req.body })
  if (!p.word) return res.status(400).json({ error: '单词不能为空' })
  if (!EXAMS.includes(p.exam)) return res.status(400).json({ error: '考试类型不正确' })
  db.prepare('UPDATE words SET word=?, phonetic=?, pos=?, meaning=?, exam=?, kind=?, difficulty=?, tags=? WHERE id=?')
    .run(p.word, p.phonetic, p.pos, p.meaning, p.exam, p.kind, p.difficulty, p.tags, req.params.id)
  res.json({ ok: true })
})

router.delete('/words/:id', (req, res) => {
  const word = db.prepare('SELECT dataset_id FROM words WHERE id=?').get(req.params.id)
  db.transaction(() => {
    removeWord(req.params.id)
    if (word?.dataset_id) db.prepare('UPDATE word_datasets SET word_count=(SELECT COUNT(*) FROM words WHERE dataset_id=?) WHERE id=?').run(word.dataset_id, word.dataset_id)
  })
  res.json({ ok: true })
})

router.post('/words/import', (req, res) => {
  const { exam = 'cet4', text = '' } = req.body || {}
  if (!EXAMS.includes(exam) || typeof text !== 'string') return res.status(400).json({ error: '导入格式或考试类型不正确' })
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return res.status(400).json({ error: '没有可导入的内容' })
  const stmt = db.prepare(`INSERT INTO words (id, word, phonetic, pos, meaning, exam, kind, difficulty, tags, source_table)
    VALUES (?,?,?,?,?,?,?,?,?,'admin-import') ON CONFLICT (id) DO NOTHING`)
  let ok = 0
  db.exec('BEGIN')
  try {
    lines.forEach((line, i) => {
      const parts = line.split(/\t|\s{2,}|,|，/).map((x) => x.trim()).filter(Boolean)
      const word = parts[0]
      if (!word) return
      const meaning = parts.slice(1).join(' ') || ''
      const id = `${exam}-imp-${Date.now()}-${i}`
      stmt.run(id, word, '', '', meaning, exam, 'word', '', '[]')
      ok++
    })
    db.exec('COMMIT')
  } catch (e) { db.exec('ROLLBACK'); throw e }
  res.json({ ok: true, imported: ok })
})

// ---------- 数据集管理（JSON/CSV 批量导入） ----------
const KEYMAP = { word: ['word', '单词', 'term', '词汇'], meaning: ['meaning', 'translation', '释义', '中文', 'definition', '解释'], phonetic: ['phonetic', '音标'], pos: ['pos', '词性'], difficulty: ['difficulty', '难度'], tags: ['tags', '标签'], exam: ['exam', '考试'], kind: ['kind', '类型'] }

function normRecord(obj, defExam) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { word: '' }
  const get = (k) => {
    for (const key of KEYMAP[k]) for (const o in obj) {
      if (String(o).trim().toLowerCase() === key.toLowerCase() && obj[o] !== '' && obj[o] != null) return obj[o]
    }
    return ''
  }
  let tags = get('tags')
  if (typeof tags === 'string') tags = tags.split(/[,，;；]/).map((s) => s.trim()).filter(Boolean)
  if (!Array.isArray(tags)) tags = []
  return { word: String(get('word') || '').trim(), meaning: String(get('meaning') || '').trim(), phonetic: String(get('phonetic') || '').trim(), pos: String(get('pos') || '').trim(), difficulty: String(get('difficulty') || '').trim(), exam: String(get('exam') || defExam || 'cet4').trim() || 'cet4', kind: String(get('kind') || 'word').trim() || 'word', tags }
}

function parseCsv(text) {
  text = String(text).replace(/^\uFEFF/, '')
  const rows = []; let row = []; let cur = ''; let inQ = false
  const push = () => { row.push(cur); cur = '' }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++ } else inQ = false } else cur += ch }
    else if (ch === '"') inQ = true
    else if (ch === ',') push()
    else if (ch === '\n') { push(); if (row.some((x) => String(x).trim() !== '')) rows.push(row); row = [] }
    else if (ch !== '\r') cur += ch
  }
  if (inQ) throw new Error('CSV 引号未闭合')
  push(); if (row.some((x) => String(x).trim() !== '')) rows.push(row)
  return rows
}

function csvRecords(text, defExam) {
  const rows = parseCsv(text); if (!rows.length) return []
  const header = rows[0].map((h) => String(h).trim())
  const out = []
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]; if (!r.some((x) => String(x).trim())) continue
    const obj = {}; header.forEach((h, j) => { obj[h] = r[j] !== undefined ? r[j] : '' })
    out.push(normRecord(obj, defExam))
  }
  return out
}
function jsonRecords(text, defExam) {
  const d = JSON.parse(String(text).replace(/^\uFEFF/, ''))
  const arr = Array.isArray(d) ? d : (Array.isArray(d?.words) ? d.words : (Array.isArray(d?.data) ? d.data : []))
  return arr.map((x) => normRecord(x, defExam))
}

router.get('/datasets', (req, res) => {
  const rows = db.prepare("SELECT * FROM word_datasets ORDER BY (CASE WHEN id='ds-system' THEN 0 ELSE 1 END), created_at DESC, id").all()
  res.json({ items: rows.map((d) => ({ id: d.id, name: d.name, filename: d.filename, format: d.format, exam: d.exam, wordCount: Number(d.word_count), note: d.note, createdAt: d.created_at, system: d.id === 'ds-system' })), total: rows.reduce((a, d) => a + Number(d.word_count), 0) })
})

router.get('/datasets/:id/words', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100)
  const items = db.prepare('SELECT id, word, phonetic, pos, meaning, exam, kind, difficulty FROM words WHERE dataset_id=? ORDER BY id LIMIT ?').all(req.params.id, limit)
  const total = Number(db.prepare('SELECT COUNT(*) c FROM words WHERE dataset_id=?').get(req.params.id).c)
  res.json({ items, total })
})
router.delete('/datasets/:id', (req, res) => {
  const id = req.params.id
  if (id === 'ds-system') return res.status(400).json({ error: '系统内置词库不可删除' })
  const ds = db.prepare('SELECT * FROM word_datasets WHERE id=?').get(id)
  if (!ds) return res.status(404).json({ error: '数据集不存在' })
  db.transaction(() => {
    for (const word of db.prepare('SELECT id FROM words WHERE dataset_id=?').all(id)) removeWord(word.id)
    db.prepare('DELETE FROM word_datasets WHERE id=?').run(id)
  })
  res.json({ ok: true, deleted: Number(ds.word_count) })
})

router.post('/datasets/import', (req, res) => {
  const { name, filename = '', format = 'csv', exam = 'cet4', content = '' } = req.body || {}
  if (!name || !String(name).trim()) return res.status(400).json({ error: '请填写数据集名称' })
  if (!content || !String(content).trim()) return res.status(400).json({ error: '文件内容为空' })
  if (!EXAMS.includes(exam)) return res.status(400).json({ error: '考试类型不正确' })
  const fmt = /json/i.test(format) || /\.json$/i.test(filename) ? 'json' : 'csv'
  let records = []
  try { records = fmt === 'json' ? jsonRecords(String(content), exam) : csvRecords(String(content), exam) } catch (e) { return res.status(400).json({ error: '文件解析失败：' + (e.message || e) }) }
  if (!records.length) return res.status(400).json({ error: '未解析到有效记录（JSON 需为数组或 {words:[...]}；CSV 需含表头）' })
  const dsId = 'ds-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const stmt = db.prepare(`INSERT INTO words (id, word, phonetic, pos, meaning, exam, kind, difficulty, tags, source_table, dataset_id)
    VALUES (?,?,?,?,?,?,?,?,?,'dataset',?) ON CONFLICT (id) DO NOTHING`)
  let ok = 0, skipped = 0; const errs = []
  db.transaction(() => {
    records.forEach((r, i) => {
      if (!r.word || !EXAMS.includes(r.exam)) { skipped++; if (errs.length < 5) errs.push(`第 ${i + 2} 行缺少 word 或考试类型不正确`); return }
      stmt.run(`${dsId}-${String(i + 1).padStart(5, '0')}`, r.word, r.phonetic, r.pos, r.meaning, r.exam, r.kind, r.difficulty, JSON.stringify(r.tags), dsId)
      ok++
    })
    if (ok) db.prepare("INSERT INTO word_datasets (id, name, filename, format, exam, word_count, note) VALUES (?,?,?,?,?,?,?)")
      .run(dsId, String(name).trim(), filename, fmt, exam, ok, `导入 ${ok} 条，跳过 ${skipped} 条`)
  })
  if (!ok) return res.status(400).json({ error: '没有可导入的有效词条', skipped, errors: errs })
  res.json({ ok: true, id: dsId, imported: ok, skipped, errors: errs })
})

// ---------- 社区帖子管理 ----------
router.get('/posts', (req, res) => {
  const q = (req.query.q || '').trim()
  const limit = Math.min(Number(req.query.limit) || 50, 100)
  const where = q ? 'WHERE p.content LIKE ? OR u.nickname LIKE ? OR u.email LIKE ?' : ''
  const args = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : []
  const items = db.prepare(`SELECT p.*, u.nickname, u.email FROM community_posts p JOIN users u ON u.id=p.user_id ${where} ORDER BY p.id DESC LIMIT ?`).all(...args, limit)
    .map((p) => ({ id: p.id, content: p.content, likes: Number(p.likes), hidden: !!p.hidden, createdAt: p.created_at, author: p.nickname || String(p.email).split('@')[0], email: p.email, userId: p.user_id }))
  res.json({ items, total: Number(db.prepare('SELECT COUNT(*) c FROM community_posts').get().c) })
})
router.post('/posts/:id/hide', (req, res) => {
  const p = db.prepare('SELECT * FROM community_posts WHERE id=?').get(req.params.id)
  if (!p) return res.status(404).json({ error: '帖子不存在' })
  db.prepare('UPDATE community_posts SET hidden = 1 - COALESCE(hidden,0) WHERE id=?').run(req.params.id)
  const r = db.prepare('SELECT hidden FROM community_posts WHERE id=?').get(req.params.id)
  res.json({ ok: true, hidden: !!r.hidden })
})
router.delete('/posts/:id', (req, res) => {
  db.transaction(() => {
    db.prepare('DELETE FROM post_likes WHERE post_id=?').run(req.params.id)
    db.prepare('DELETE FROM community_posts WHERE id=?').run(req.params.id)
  })
  res.json({ ok: true })
})

// ---------- 官网内容管理 ----------
router.get('/site', (req, res) => {
  res.json({ items: db.prepare('SELECT * FROM site_content ORDER BY sort, id').all() })
})
router.post('/site', (req, res) => {
  const b = req.body || {}
  if (!b.title && !b.content) return res.status(400).json({ error: '标题或内容至少填一个' })
  const info = db.prepare('INSERT INTO site_content (slot, title, content, link, sort, active) VALUES (?,?,?,?,?,?)')
    .run(b.slot || 'announcement', b.title || '', b.content || '', b.link || '', Number(b.sort) || 0, b.active === 0 ? 0 : 1)
  res.json({ ok: true, id: info.lastInsertRowid })
})
router.put('/site/:id', (req, res) => {
  const b = req.body || {}
  const cur = db.prepare('SELECT * FROM site_content WHERE id=?').get(req.params.id)
  if (!cur) return res.status(404).json({ error: '内容不存在' })
  db.prepare("UPDATE site_content SET slot=?, title=?, content=?, link=?, sort=?, active=?, updated_at=to_char(now(),'YYYY-MM-DD HH24:MI:SS') WHERE id=?")
    .run(b.slot ?? cur.slot, b.title ?? cur.title, b.content ?? cur.content, b.link ?? cur.link,
      b.sort ?? cur.sort, b.active ?? cur.active, req.params.id)
  res.json({ ok: true })
})
router.delete('/site/:id', (req, res) => {
  db.prepare('DELETE FROM site_content WHERE id=?').run(req.params.id)
  res.json({ ok: true })
})

export default router
