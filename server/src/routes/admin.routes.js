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

// ---------- 数据集管理（JSON/CSV 批量导入） ----------
const KEYMAP = { word: ['word', '单词', 'term', '词汇'], meaning: ['meaning', 'translation', '释义', '中文', 'definition', '解释'], phonetic: ['phonetic', '音标'], pos: ['pos', '词性'], difficulty: ['difficulty', '难度'], tags: ['tags', '标签'], exam: ['exam', '考试'], kind: ['kind', '类型'] }

function normRecord(obj, defExam) {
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
  const arr = Array.isArray(d) ? d : (Array.isArray(d.words) ? d.words : (Array.isArray(d.data) ? d.data : []))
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
  db.prepare('DELETE FROM words WHERE dataset_id=?').run(id)
  db.prepare('DELETE FROM word_datasets WHERE id=?').run(id)
  res.json({ ok: true, deleted: Number(ds.word_count) })
})

router.post('/datasets/import', (req, res) => {
  const { name, filename = '', format = 'csv', exam = 'cet4', content = '' } = req.body || {}
  if (!name || !String(name).trim()) return res.status(400).json({ error: '请填写数据集名称' })
  if (!content || !String(content).trim()) return res.status(400).json({ error: '文件内容为空' })
  const fmt = /json/i.test(format) || /\.json$/i.test(filename) ? 'json' : 'csv'
  let records = []
  try { records = fmt === 'json' ? jsonRecords(String(content), exam) : csvRecords(String(content), exam) } catch (e) { return res.status(400).json({ error: '文件解析失败：' + (e.message || e) }) }
  if (!records.length) return res.status(400).json({ error: '未解析到有效记录（JSON 需为数组或 {words:[...]}；CSV 需含表头）' })
  const dsId = 'ds-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const stmt = db.prepare(`INSERT INTO words (id, word, phonetic, pos, meaning, exam, kind, difficulty, tags, source_table, dataset_id)
    VALUES (?,?,?,?,?,?,?,?,?,'dataset',?) ON CONFLICT (id) DO NOTHING`)
  let ok = 0, skipped = 0; const errs = []
  db.exec('BEGIN')
  try {
    records.forEach((r, i) => {
      if (!r.word) { skipped++; if (errs.length < 5) errs.push(`第 ${i + 2} 行缺少 word`); return }
      stmt.run(`${dsId}-${String(i + 1).padStart(5, '0')}`, r.word, r.phonetic, r.pos, r.meaning, r.exam, r.kind, r.difficulty, JSON.stringify(r.tags), dsId)
      ok++
    })
    db.exec('COMMIT')
  } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: '导入失败：' + (e.message || e) }) }
  if (!ok) return res.status(400).json({ error: '没有可导入的有效词条', skipped, errors: errs })
  db.prepare("INSERT INTO word_datasets (id, name, filename, format, exam, word_count, note) VALUES (?,?,?,?,?,?,?)")
    .run(dsId, String(name).trim(), filename, fmt, exam, ok, `导入 ${ok} 条，跳过 ${skipped} 条`)
  res.json({ ok: true, id: dsId, imported: ok, skipped, errors: errs })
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
