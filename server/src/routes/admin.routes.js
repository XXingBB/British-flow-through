import express from 'express'
import { db } from '../db.js'
import { requireAuth, requireAdmin } from '../auth.js'
import { FEATURES, monthStr } from '../features.js'
import { getMembership, getPoints } from '../rewards.js'
import { todayStr } from '../srs.js'

const router = express.Router()
router.use(requireAuth, requireAdmin)

router.get('/overview', (req, res) => {
  const today = todayStr()
  const month = monthStr()
  const users = db.prepare('SELECT COUNT(*) c FROM users').get().c
  const onboarded = db.prepare('SELECT COUNT(*) c FROM users WHERE onboarded=1').get().c
  const activeToday = db.prepare('SELECT COUNT(DISTINCT user_id) c FROM daily_stats WHERE date=?').get(today).c
  const aiToday = db.prepare('SELECT COALESCE(SUM(ai_calls),0) c FROM daily_stats WHERE date=?').get(today).c
  const aiMonth = db.prepare('SELECT COALESCE(SUM("count"),0) c FROM feature_usage WHERE month=?').get(month).c
  const pointsIssued = db.prepare('SELECT COALESCE(SUM(total_earned),0) c FROM user_points').get().c
  const pointsBalance = db.prepare('SELECT COALESCE(SUM(balance),0) c FROM user_points').get().c
  const members = db.prepare("SELECT COUNT(*) c FROM memberships WHERE tier='member' AND expires_at > ?").get(new Date().toISOString()).c

  const words = db.prepare('SELECT COUNT(*) c FROM words').get().c
  const listening = db.prepare('SELECT COUNT(*) c FROM listening_items').get().c
  const prompts = db.prepare('SELECT COUNT(*) c FROM writing_prompts').get().c

  const usageRows = db.prepare('SELECT feature, COALESCE(SUM("count"),0) c FROM feature_usage WHERE month=? GROUP BY feature').all(month)
  const usageMap = Object.fromEntries(usageRows.map((r) => [r.feature, r.c]))
  const featureUsage = Object.keys(FEATURES).map((k) => ({ feature: k, name: FEATURES[k].name, costPoints: FEATURES[k].costPoints, total: usageMap[k] || 0 }))

  // 近 14 天 AI 调用
  const trend = []
  for (let i = 13; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i)
    const ds = todayStr(d)
    const row = db.prepare('SELECT COALESCE(SUM(ai_calls),0) c, COALESCE(SUM(writings),0) w, COALESCE(SUM(sentences),0) s FROM daily_stats WHERE date=?').get(ds)
    trend.push({ date: ds, ai: row.c, writings: row.w, sentences: row.s })
  }

  res.json({
    kpi: { users, onboarded, activeToday, aiToday, aiMonth, pointsIssued, pointsBalance, members, revenueMock: members * 29 },
    content: { words, listening, prompts },
    featureUsage, trend, month,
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
  const role = req.body?.role === 'admin' ? 'admin' : 'user'
  const u = db.prepare('SELECT id FROM users WHERE id=?').get(req.params.id)
  if (!u) return res.status(404).json({ error: '用户不存在' })
  db.prepare('UPDATE users SET role=? WHERE id=?').run(role, req.params.id)
  res.json({ ok: true, role })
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
    word: (b.word || '').trim(),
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
  const p = wordPayload(req.body || {})
  if (!p.word) return res.status(400).json({ error: '单词不能为空' })
  const id = req.body?.id || `${p.exam}-${Date.now()}${Math.floor(Math.random() * 100)}`
  const exists = db.prepare('SELECT id FROM words WHERE id=?').get(id)
  if (exists) return res.status(409).json({ error: '词条ID已存在' })
  db.prepare(`INSERT INTO words (id, word, phonetic, pos, meaning, exam, kind, difficulty, tags, source_table)
    VALUES (?,?,?,?,?,?,?,?,?,'admin')`).run(id, p.word, p.phonetic, p.pos, p.meaning, p.exam, p.kind, p.difficulty, p.tags)
  res.json({ ok: true, id })
})

router.put('/words/:id', (req, res) => {
  const cur = db.prepare('SELECT * FROM words WHERE id=?').get(req.params.id)
  if (!cur) return res.status(404).json({ error: '词条不存在' })
  const p = wordPayload({ ...cur, ...req.body })
  db.prepare('UPDATE words SET word=?, phonetic=?, pos=?, meaning=?, exam=?, kind=?, difficulty=?, tags=? WHERE id=?')
    .run(p.word, p.phonetic, p.pos, p.meaning, p.exam, p.kind, p.difficulty, p.tags, req.params.id)
  res.json({ ok: true })
})

router.delete('/words/:id', (req, res) => {
  db.prepare('DELETE FROM words WHERE id=?').run(req.params.id)
  res.json({ ok: true })
})

router.post('/words/import', (req, res) => {
  const { exam = 'cet4', text = '' } = req.body || {}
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
