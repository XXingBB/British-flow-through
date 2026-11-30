import express from 'express'
import { db } from '../db.js'
import { requireAuth, sanitizeUser } from '../auth.js'
import { schedule, todayStr } from '../srs.js'
import { gradeWriting, gradeSentence, coachChat, speakingReply, speakingFeedback, generatePlan, hasKey } from '../ai.js'
import * as RW from '../rewards.js'
import * as FEAT from '../features.js'

const router = express.Router()
router.use(requireAuth)

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

// ---------- 通用 ----------
function bumpDaily(userId, field, amount = 1, minutes = 0) {
  const date = todayStr()
  db.prepare('INSERT INTO daily_stats (user_id, date) VALUES (?,?) ON CONFLICT(user_id,date) DO NOTHING').run(userId, date)
  const allowed = ['minutes', 'words_learned', 'writings', 'sentences', 'ai_calls']
  if (allowed.includes(field)) {
    db.prepare(`UPDATE daily_stats SET ${field} = ${field} + ? WHERE user_id = ? AND date = ?`).run(amount, userId, date)
  }
  if (minutes) db.prepare('UPDATE daily_stats SET minutes = minutes + ? WHERE user_id = ? AND date = ?').run(minutes, userId, date)
}

// ---------- 用户 / 目标 ----------
router.put('/user/profile', (req, res) => {
  const { nickname, examGoal, targetScore, examDate, accent } = req.body || {}
  db.prepare(`UPDATE users SET
      nickname = COALESCE(?, nickname),
      exam_goal = COALESCE(?, exam_goal),
      target_score = COALESCE(?, target_score),
      exam_date = COALESCE(?, exam_date),
      accent = COALESCE(?, accent)
    WHERE id = ?`).run(
    nickname ?? null, examGoal ?? null, targetScore ?? null, examDate ?? null, accent ?? null, req.user.id
  )
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  res.json({ user: sanitizeUser(user) })
})

router.post('/user/onboarding', (req, res) => {
  const { examGoal, targetScore, examDate, accent } = req.body || {}
  db.prepare('UPDATE users SET exam_goal = ?, target_score = ?, exam_date = ?, accent = ?, onboarded = 1 WHERE id = ?')
    .run(examGoal || 'cet4', targetScore || '', examDate || '', accent || 'standard', req.user.id)
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  res.json({ user: sanitizeUser(user) })
})

// ---------- 词库 ----------
const EXAM_ALIASES = { cet4: ['cet4'], cet6: ['cet6'], kaoyan: ['kaoyan'], ky: ['kaoyan'] }
router.get('/vocab/list', (req, res) => {
  const exam = EXAM_ALIASES[req.query.exam] || null
  const kind = req.query.kind || 'word'
  const q = (req.query.q || '').trim()
  const limit = Math.min(Number(req.query.limit) || 50, 200)
  const offset = Number(req.query.offset) || 0
  const where = []
  const args = []
  if (exam) { where.push('exam = ?'); args.push(exam[0]) }
  if (kind) { where.push('kind = ?'); args.push(kind) }
  if (q) { where.push('(word LIKE ? OR meaning LIKE ?)'); args.push(`%${q}%`, `%${q}%`) }
  const wsql = where.length ? 'WHERE ' + where.join(' AND ') : ''
  const total = db.prepare(`SELECT COUNT(*) c FROM words ${wsql}`).get(...args).c
  const rows = db.prepare(`SELECT * FROM words ${wsql} ORDER BY COALESCE(freq,0) DESC, rowid LIMIT ? OFFSET ?`).all(...args, limit, offset)
  res.json({ total, items: rows.map(mapWord) })
})

function mapWord(w) {
  let tags = []
  try { tags = JSON.parse(w.tags || '[]') } catch {}
  return {
    id: w.id, word: w.word, phonetic: w.phonetic, pos: w.pos, meaning: w.meaning,
    exam: w.exam, kind: w.kind, difficulty: w.difficulty, freq: w.freq, sets: w.sets,
    examHits: w.exam_hits, type: w.type, related: w.related, tags,
  }
}

// 今日待学：到期复习 + 新词
router.get('/vocab/due', (req, res) => {
  const exam = (EXAM_ALIASES[req.query.exam] || ['cet4'])[0]
  const kind = req.query.kind || 'word'
  const limit = Math.min(Number(req.query.limit) || 20, 60)
  const nowIso = new Date().toISOString()

  const due = db.prepare(`
    SELECT w.*, p.due_at, p.status, p.ease, p.interval_days, p.repetitions
    FROM user_word_progress p JOIN words w ON w.id = p.word_id
    WHERE p.user_id = ? AND w.exam = ? AND w.kind = ? AND p.status != 'mastered' AND p.due_at <= ?
    ORDER BY p.due_at ASC LIMIT ?`).all(req.user.id, exam, kind, nowIso, limit)

  const remain = limit - due.length
  let fresh = []
  if (remain > 0) {
    fresh = db.prepare(`
      SELECT w.* FROM words w
      WHERE w.exam = ? AND w.kind = ?
        AND w.id NOT IN (SELECT word_id FROM user_word_progress WHERE user_id = ?)
      ORDER BY COALESCE(w.freq,0) DESC, w.rowid LIMIT ?`).all(exam, kind, req.user.id, remain)
  }
  const items = [...due.map((w) => ({ ...mapWord(w), isReview: true, due: w.due_at, status: w.status })),
    ...fresh.map((w) => ({ ...mapWord(w), isReview: false, status: 'new' }))]
  res.json({ items, exam })
})

router.get('/vocab/:id', (req, res) => {
  const w = db.prepare('SELECT * FROM words WHERE id = ?').get(req.params.id)
  if (!w) return res.status(404).json({ error: '词条不存在' })
  res.json({ word: mapWord(w) })
})

router.post('/vocab/:id/review', (req, res) => {
  const rating = Number(req.body?.rating)
  if (![0, 1, 2, 3].includes(rating)) return res.status(400).json({ error: '无效的评分' })
  const w = db.prepare('SELECT * FROM words WHERE id = ?').get(req.params.id)
  if (!w) return res.status(404).json({ error: '词条不存在' })
  const prev = db.prepare('SELECT * FROM user_word_progress WHERE user_id = ? AND word_id = ?').get(req.user.id, w.id)
  const next = schedule(prev, rating)
  if (prev) {
    db.prepare(`UPDATE user_word_progress SET ease=?, interval_days=?, repetitions=?, due_at=?, status=?, last_reviewed_at=?,
        correct_count = correct_count + ?, wrong_count = wrong_count + ? WHERE id = ?`)
      .run(next.ease, next.interval_days, next.repetitions, next.due_at, next.status,
        new Date().toISOString(), rating >= 2 ? 1 : 0, rating === 0 ? 1 : 0, prev.id)
  } else {
    db.prepare(`INSERT INTO user_word_progress (user_id, word_id, status, ease, interval_days, repetitions, due_at, last_reviewed_at, correct_count, wrong_count)
        VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(req.user.id, w.id, next.status, next.ease, next.interval_days, next.repetitions, next.due_at,
        new Date().toISOString(), rating >= 2 ? 1 : 0, rating === 0 ? 1 : 0)
  }
  db.prepare('INSERT INTO review_logs (user_id, word_id, rating, prev_interval, new_interval) VALUES (?,?,?,?,?)')
    .run(req.user.id, w.id, rating, prev?.interval_days ?? 0, next.interval_days)
  bumpDaily(req.user.id, 'words_learned', 1, 1)
  const pts = RW.addPoints(req.user.id, { action: 'vocab', points: 2, maxPerDay: 30, note: '词汇复习' })
  res.json({ ok: true, next, awardedPoints: pts })
})

router.get('/vocab-progress/stats', (req, res) => {
  const rows = db.prepare(`SELECT status, COUNT(*) c FROM user_word_progress WHERE user_id = ? GROUP BY status`).all(req.user.id)
  const stats = { new: 0, review: 0, mastered: 0, learning: 0 }
  for (const r of rows) stats[r.status] = r.c
  const total = db.prepare("SELECT COUNT(*) c FROM words WHERE kind='word'").get().c
  res.json({ ...stats, total, learned: (stats.review || 0) + (stats.mastered || 0) + (stats.learning || 0) })
})

// ---------- 写作 ----------
router.get('/practice/writing/prompts', (req, res) => {
  const exam = req.query.exam
  const rows = exam
    ? db.prepare('SELECT * FROM writing_prompts WHERE exam = ? ORDER BY level').all(exam)
    : db.prepare('SELECT * FROM writing_prompts ORDER BY exam, level').all()
  res.json({ items: rows })
})

router.post('/practice/writing/grade', wrap(async (req, res) => {
  const gate = FEAT.consumeFeature(req.user.id, 'writing')
  if (!gate.ok) return res.status(403).json({ error: gate.reason, code: gate.code, usage: gate.usage, costPoints: gate.costPoints })
  const { promptId, text } = req.body || {}
  if (!text || text.trim().length < 5) return res.status(400).json({ error: '请先写下你的译文/作文' })
  const prompt = promptId ? db.prepare('SELECT * FROM writing_prompts WHERE id = ?').get(promptId) : null
  const result = await gradeWriting({
    chinese: prompt?.chinese || req.body?.chinese || '',
    reference: prompt?.reference || '',
    userText: text,
    exam: prompt?.exam || req.user.exam_goal || 'cet4',
    level: prompt?.level || 'sentence',
  })
  const labels = { sentences: result.sentences, dimensions: result.dimensions, strengths: result.strengths, improvements: result.improvements }
  db.prepare(`INSERT INTO writing_submissions (user_id, prompt_id, prompt_text, user_text, ai_raw, score, level, labels_json, source)
      VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, promptId || null, prompt?.chinese || '', text, JSON.stringify(result),
      result.score ?? null, result.level || '', JSON.stringify(labels), result.source || 'rule')
  bumpDaily(req.user.id, 'writings', 1, 4)
  bumpDaily(req.user.id, 'ai_calls', 1)
  RW.addPoints(req.user.id, { action: 'writing', points: 15, maxTimesPerDay: 3, note: '写作批改' })
  res.json({ result, prompt, charged: gate.charged, usage: gate.usage, balance: gate.balance })
}))

router.get('/practice/writing/history', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 10, 50)
  const rows = db.prepare('SELECT * FROM writing_submissions WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(req.user.id, limit)
  res.json({
    items: rows.map((r) => ({
      id: r.id, promptId: r.prompt_id, promptText: r.prompt_text, userText: r.user_text,
      score: r.score, level: r.level, source: r.source, createdAt: r.created_at,
      labels: safeJson(r.labels_json),
    })),
  })
})

function safeJson(s) { try { return JSON.parse(s) } catch { return null } }

// ---------- 词连句 ----------
router.post('/practice/sentence', wrap(async (req, res) => {
  const gate = FEAT.consumeFeature(req.user.id, 'sentence')
  if (!gate.ok) return res.status(403).json({ error: gate.reason, code: gate.code, usage: gate.usage, costPoints: gate.costPoints })
  const { wordId, step = 'sentence', text } = req.body || {}
  if (!text || !text.trim()) return res.status(400).json({ error: '请输入你的句子' })
  const w = db.prepare('SELECT * FROM words WHERE id = ?').get(wordId)
  if (!w) return res.status(404).json({ error: '词条不存在' })
  const result = await gradeSentence({ word: w.word, step, text, meaning: w.meaning })
  db.prepare(`INSERT INTO sentence_submissions (user_id, word_id, word, step, user_text, ai_raw, score, feedback_json, source)
      VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, w.id, w.word, step, text, JSON.stringify(result), result.score ?? null, JSON.stringify(result), result.source || 'rule')
  bumpDaily(req.user.id, 'sentences', 1, 2)
  RW.addPoints(req.user.id, { action: 'sentence', points: 10, maxPerDay: 30, note: '词连句训练' })
  res.json({ result, word: mapWord(w), charged: gate.charged, usage: gate.usage, balance: gate.balance })
}))

router.get('/practice/sentence/history', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 10, 50)
  const rows = db.prepare('SELECT * FROM sentence_submissions WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(req.user.id, limit)
  res.json({ items: rows })
})

// ---------- 统计看板 ----------
router.get('/stats/overview', (req, res) => {
  const uid = req.user.id
  const totalWords = db.prepare('SELECT COUNT(*) c FROM words WHERE kind=\'word\'').get().c
  const prog = db.prepare(`SELECT status, COUNT(*) c FROM user_word_progress WHERE user_id=? GROUP BY status`).all(uid)
  const progMap = { new: 0, learning: 0, review: 0, mastered: 0 }
  for (const r of prog) progMap[r.status] = r.c
  const learned = (progMap.learning || 0) + (progMap.review || 0) + (progMap.mastered || 0)

  const dueToday = db.prepare(`SELECT COUNT(*) c FROM user_word_progress WHERE user_id=? AND status!='mastered' AND due_at<=?`)
    .get(uid, new Date().toISOString()).c

  const totals = db.prepare(`SELECT
      COALESCE(SUM(minutes),0) minutes, COALESCE(SUM(writings),0) writings,
      COALESCE(SUM(sentences),0) sentences, COALESCE(SUM(ai_calls),0) ai_calls,
      COALESCE(SUM(words_learned),0) words_learned
    FROM daily_stats WHERE user_id=?`).get(uid)

  // 连续打卡
  const days = db.prepare('SELECT date FROM daily_stats WHERE user_id=? ORDER BY date DESC').all(uid).map((r) => r.date)
  let streak = 0
  let cursor = new Date()
  const set = new Set(days)
  for (;;) {
    const ds = todayStr(cursor)
    if (set.has(ds)) { streak++; cursor.setDate(cursor.getDate() - 1) }
    else if (streak === 0 && ds === todayStr()) { cursor.setDate(cursor.getDate() - 1); if (!set.has(todayStr(cursor))) break }
    else break
  }

  const last14 = []
  for (let i = 13; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i)
    const ds = todayStr(d)
    const row = db.prepare('SELECT * FROM daily_stats WHERE user_id=? AND date=?').get(uid, ds)
    last14.push({ date: ds, minutes: row?.minutes || 0, words: row?.words_learned || 0, writings: row?.writings || 0, sentences: row?.sentences || 0 })
  }

  const avgWriting = db.prepare('SELECT AVG(score) a FROM writing_submissions WHERE user_id=?').get(uid).a || 0
  const vocabScore = Math.min(100, Math.round((learned / Math.max(1, Math.min(totalWords, 500))) * 100))
  const radar = {
    vocabulary: Math.max(8, vocabScore),
    grammar: Math.max(8, Math.round(avgWriting * 0.9) || 12),
    writing: Math.max(8, Math.round(avgWriting) || 10),
    reading: Math.max(8, Math.round(vocabScore * 0.8)),
    listening: Math.max(8, Math.round(vocabScore * 0.7)),
    speaking: Math.max(8, Math.round(avgWriting * 0.7) || 10),
  }

  res.json({
    learned, totalWords, dueToday, streak,
    mastered: progMap.mastered || 0, review: progMap.review || 0,
    minutes: totals.minutes, writings: totals.writings, sentences: totals.sentences, aiCalls: totals.ai_calls,
    avgWriting: Math.round(avgWriting), radar, last14,
    examGoal: req.user.exam_goal, targetScore: req.user.target_score, examDate: req.user.exam_date,
  })
})

router.get('/stats/daily', (req, res) => {
  const days = Math.min(Number(req.query.days) || 14, 60)
  const rows = db.prepare('SELECT * FROM daily_stats WHERE user_id=? ORDER BY date DESC LIMIT ?').all(req.user.id, days)
  res.json({ items: rows.reverse() })
})

// ---------- AI 教练 ----------
router.post('/coach/chat', wrap(async (req, res) => {
  const gate = FEAT.consumeFeature(req.user.id, 'coach')
  if (!gate.ok) return res.status(403).json({ error: gate.reason, code: gate.code, usage: gate.usage, costPoints: gate.costPoints })
  const messages = Array.isArray(req.body?.messages) ? req.body.messages : []
  const clean = messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-10).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
  if (!clean.length) return res.status(400).json({ error: '消息不能为空' })
  const lastUser = [...clean].reverse().find((m) => m.role === 'user')
  if (lastUser) db.prepare('INSERT INTO coach_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.id, 'user', lastUser.content)
  const profile = { examGoal: req.user.exam_goal, targetScore: req.user.target_score, accent: req.user.accent }
  const { reply, source } = await coachChat({ messages: clean, profile })
  db.prepare('INSERT INTO coach_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.id, 'assistant', reply)
  bumpDaily(req.user.id, 'ai_calls', 1)
  res.json({ reply, source, aiEnabled: hasKey(), charged: gate.charged, usage: gate.usage })
}))

router.get('/coach/history', (req, res) => {
  const rows = db.prepare('SELECT role, content, created_at FROM coach_messages WHERE user_id=? ORDER BY id DESC LIMIT 40').all(req.user.id)
  res.json({ items: rows.reverse() })
})

// 健康/AI 状态
router.get('/system/status', (req, res) => {
  res.json({ aiEnabled: hasKey(), words: db.prepare('SELECT COUNT(*) c FROM words').get().c })
})

// ---------- 听力精听 ----------
router.get('/listening/list', (req, res) => {
  const exam = req.query.exam
  const limit = Math.min(Number(req.query.limit) || 50, 100)
  const rows = exam
    ? db.prepare('SELECT * FROM listening_items WHERE exam=? ORDER BY ord LIMIT ?').all(exam, limit)
    : db.prepare('SELECT * FROM listening_items ORDER BY ord LIMIT ?').all(limit)
  res.json({ items: rows })
})

// ---------- 口语陪练 ----------
function cleanMsgs(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
}

router.post('/practice/speaking/reply', wrap(async (req, res) => {
  const gate = FEAT.consumeFeature(req.user.id, 'coach')
  if (!gate.ok) return res.status(403).json({ error: gate.reason, code: gate.code, usage: gate.usage, costPoints: gate.costPoints })
  const scenario = req.body?.scenario || 'ielts'
  const msgs = cleanMsgs(req.body?.messages)
  if (!msgs.length) return res.status(400).json({ error: '消息不能为空' })
  const profile = { examGoal: req.user.exam_goal, targetScore: req.user.target_score, accent: req.user.accent }
  const { reply, source } = await speakingReply({ scenario, messages: msgs, profile })
  bumpDaily(req.user.id, 'ai_calls', 1)
  res.json({ reply, source, charged: gate.charged, usage: gate.usage })
}))

router.post('/practice/speaking/feedback', wrap(async (req, res) => {
  const gate = FEAT.consumeFeature(req.user.id, 'speaking')
  if (!gate.ok) return res.status(403).json({ error: gate.reason, code: gate.code, usage: gate.usage, costPoints: gate.costPoints })
  const scenario = req.body?.scenario || 'ielts'
  const msgs = cleanMsgs(req.body?.messages)
  const feedback = await speakingFeedback({ scenario, messages: msgs })
  const labels = feedback
  db.prepare('INSERT INTO speaking_sessions (user_id, scenario, messages_json, feedback_json, source) VALUES (?,?,?,?,?)')
    .run(req.user.id, scenario, JSON.stringify(msgs), JSON.stringify(labels), feedback.source || 'rule')
  bumpDaily(req.user.id, 'sentences', 1, 2)
  bumpDaily(req.user.id, 'ai_calls', 1)
  RW.addPoints(req.user.id, { action: 'speaking', points: 10, maxPerDay: 20, note: '口语陪练' })
  res.json({ feedback, charged: gate.charged, usage: gate.usage })
}))

router.get('/practice/speaking/history', (req, res) => {
  const rows = db.prepare('SELECT id, scenario, feedback_json, source, created_at FROM speaking_sessions WHERE user_id=? ORDER BY id DESC LIMIT 10').all(req.user.id)
  res.json({ items: rows.map((r) => ({ id: r.id, scenario: r.scenario, createdAt: r.created_at, source: r.source, feedback: safeJson(r.feedback_json) })) })
})

// ---------- 学习规划 ----------
router.post('/plan/generate', wrap(async (req, res) => {
  const gate = FEAT.consumeFeature(req.user.id, 'plan')
  if (!gate.ok) return res.status(403).json({ error: gate.reason, code: gate.code, usage: gate.usage, costPoints: gate.costPoints })
  const profile = { examGoal: req.user.exam_goal, targetScore: req.user.target_score, examDate: req.user.exam_date, accent: req.user.accent }
  const ov = db.prepare(`SELECT COALESCE(SUM(minutes),0) minutes, COALESCE(AVG(score),0) avgWriting FROM daily_stats d LEFT JOIN writing_submissions w ON 1=0 WHERE d.user_id=?`).get(req.user.id)
  const avgW = db.prepare('SELECT AVG(score) a FROM writing_submissions WHERE user_id=?').get(req.user.id).a || 0
  const learned = db.prepare("SELECT COUNT(*) c FROM user_word_progress WHERE user_id=? AND status!='new'").get(req.user.id).c
  const plan = await generatePlan({ profile, stats: { minutes: ov.minutes, avgWriting: Math.round(avgW), learned } })
  db.prepare('INSERT INTO user_plans (user_id, content_json, source) VALUES (?,?,?)').run(req.user.id, JSON.stringify(plan), plan.source || 'rule')
  res.json({ plan, charged: gate.charged, usage: gate.usage })
}))

router.get('/plan/current', (req, res) => {
  const row = db.prepare('SELECT * FROM user_plans WHERE user_id=? ORDER BY id DESC LIMIT 1').get(req.user.id)
  res.json({ plan: row ? safeJson(row.content_json) : null, createdAt: row?.created_at || null })
})

// ---------- 激励 / 积分 / 会员 ----------
router.get('/rewards/summary', (req, res) => {
  const recent = db.prepare('SELECT action, points, note, date, created_at FROM point_logs WHERE user_id=? ORDER BY id DESC LIMIT 8').all(req.user.id)
  res.json({ ...RW.summary(req.user.id), features: FEAT.usageSummary(req.user.id), recentLogs: recent })
})

// 功能额度概览（供各页面展示消耗规则与剩余）
router.get('/usage/summary', (req, res) => {
  res.json({ features: FEAT.usageSummary(req.user.id), month: FEAT.monthStr() })
})

router.post('/rewards/checkin', (req, res) => {
  const r = RW.checkin(req.user.id)
  res.json({ ...r, summary: RW.summary(req.user.id) })
})

router.get('/rewards/mall', (req, res) => {
  res.json({ items: RW.MALL, points: RW.getPoints(req.user.id) })
})

router.post('/rewards/redeem', (req, res) => {
  const item = RW.MALL.find((x) => x.id === req.body?.itemId)
  if (!item) return res.status(400).json({ error: '商品不存在' })
  const spent = RW.spendPoints(req.user.id, item.cost, '兑换：' + item.name)
  if (!spent) return res.status(400).json({ error: '积分不足', code: 'NO_POINTS' })
  if (item.kind === 'bonus') RW.grantBonus(req.user.id, item.value)
  else if (item.kind === 'member') RW.upgradeMembership(req.user.id, item.value)
  else if (item.kind === 'avatar') RW.setAvatar(req.user.id, item.value)
  db.prepare('INSERT INTO redeem_logs (user_id, item_id, cost) VALUES (?,?,?)').run(req.user.id, item.id, item.cost)
  res.json({ ok: true, item, summary: RW.summary(req.user.id) })
})

router.post('/member/upgrade', (req, res) => {
  const days = Number(req.body?.days) || 30
  const member = RW.upgradeMembership(req.user.id, days)
  res.json({ ok: true, member, message: `已开通 ${days} 天会员（演示，未接入真实支付）` })
})

export default router
