import express from 'express'
import { randomUUID } from 'node:crypto'
import { db } from '../db.js'
import { requireAuth, sanitizeUser } from '../auth.js'
import { schedule, todayStr } from '../srs.js'
import { gradeWriting, gradeSentence, coachChat, speakingReply, speakingFeedback, generatePlan, normalizePlan, gradeEtoC, grammarCheck, hasKey } from '../ai.js'
import { coachReply, dictLookup, kbSearch } from '../agent.js'
import * as RW from '../rewards.js'
import * as FEAT from '../features.js'
import { antiSpam } from '../abuse.js'
import * as EX from '../exam.js'
import { validatePagination, validateProfileFields, positiveDays } from '../validation.js'
import { lockFeatureResources } from '../record-locks.js'

const router = express.Router()
router.use(requireAuth, validatePagination)

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

// Generate externally without holding the shared PG connection in a transaction.
// Only a completed generation is charged, and debit + history + rewards commit
// together. If a concurrent request spent the balance, reject without a debit.
async function runFeature(req, res, feature, generate, save, resources) {
  const reject = (gate) => res.status(403).json({ error: gate.reason, code: gate.code, costPoints: gate.costPoints, balance: gate.balance })
  const ready = db.transaction(() => {
    lockFeatureResources(req.user.id, resources?.wordId)
    return FEAT.checkFeature(req.user.id, feature)
  })
  if (!ready.ok) return reject(ready)
  const result = await generate()
  const saved = FEAT.commitFeature(req.user.id, feature, () => save(result), resources)
  if (!saved.gate.ok) return reject(saved.gate)
  res.json({ ...saved.payload, charged: saved.gate.charged, costPoints: saved.gate.costPoints, balance: saved.balance, usage: FEAT.featureStatus(req.user.id, feature) })
}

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
  const error = validateProfileFields(req.body)
  if (error) return res.status(400).json({ error })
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
  const error = validateProfileFields(req.body, { partial: false })
  if (error) return res.status(400).json({ error })
  const { examGoal, targetScore, examDate, accent } = req.body || {}
  db.prepare('UPDATE users SET exam_goal = ?, target_score = ?, exam_date = ?, accent = ?, onboarded = 1 WHERE id = ?')
    .run(examGoal || 'cet4', targetScore || '', examDate || '', accent || 'standard', req.user.id)
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  res.json({ user: sanitizeUser(user) })
})

// ---------- 词库 ----------
const EXAM_ALIASES = { cet4: ['cet4'], cet6: ['cet6'], kaoyan: ['kaoyan'], ky: ['kaoyan'] }
const VOCAB_SRC = { toefl: 'cet6', ielts: 'kaoyan' }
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
  const rows = db.prepare(`SELECT * FROM words ${wsql} ORDER BY COALESCE(freq,0) DESC, id LIMIT ? OFFSET ?`).all(...args, limit, offset)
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
  const exam = VOCAB_SRC[req.query.exam] || (EXAM_ALIASES[req.query.exam] || ['cet4'])[0]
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
      ORDER BY COALESCE(w.freq,0) DESC, w.id LIMIT ?`).all(exam, kind, req.user.id, remain)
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
  // 与移动同步一致：Web 评分也推进 progress_version 与用户 revision
  try {
    const evtId = randomUUID()
    db.prepare('UPDATE user_word_progress SET progress_version = COALESCE(progress_version,0) + 1, last_applied_event_id = ? WHERE user_id=? AND word_id=?').run(evtId, req.user.id, w.id)
    const pr = db.prepare('SELECT * FROM user_word_progress WHERE user_id=? AND word_id=?').get(req.user.id, w.id)
    const dto = { wordId: pr.word_id, progressVersion: String(pr.progress_version || 0), lastAppliedEventId: pr.last_applied_event_id || null, ease: Number(pr.ease), intervalDays: Number(pr.interval_days), repetitions: Number(pr.repetitions), dueAt: pr.due_at || null, status: pr.status, lastReviewedAt: pr.last_reviewed_at || null, correctCount: Number(pr.correct_count), wrongCount: Number(pr.wrong_count) }
    db.prepare('INSERT INTO mobile_sync_heads (user_id, revision) VALUES (?,0) ON CONFLICT (user_id) DO NOTHING').run(req.user.id)
    const rev = Number(db.prepare('SELECT revision FROM mobile_sync_heads WHERE user_id=?').get(req.user.id).revision) + 1
    db.prepare('UPDATE mobile_sync_heads SET revision=? WHERE user_id=?').run(rev, req.user.id)
    db.prepare('INSERT INTO mobile_vocab_changes (user_id, revision, delta) VALUES (?,?,?)').run(req.user.id, rev, JSON.stringify({ upserts: [dto], tombstones: [] }))
  } catch (e) {}
  // 不认识(0)/模糊(1) → 自动进入错题本；认识/很简单(>=2) → 若曾错则标记掌握
  if (rating <= 1) {
    const stem = `${w.word}${w.pos ? ' ' + w.pos : ''} —— ${w.meaning || ''}`
    const analysis = `音标：${w.phonetic || ''}；释义：${w.meaning || ''}`
    db.prepare(`INSERT INTO wrong_questions (user_id, source, ref_id, section, knowledge_point, stem, options_json, answer_idx, chosen_idx, analysis)
      VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT (user_id, source, ref_id) DO UPDATE SET chosen_idx=EXCLUDED.chosen_idx, resolved=0, retry_correct=0`)
      .run(req.user.id, 'vocab', w.id, 'vocab', '词汇辨析', stem, '[]', null, rating, analysis)
  } else {
    db.prepare("UPDATE wrong_questions SET resolved=1 WHERE user_id=? AND source='vocab' AND ref_id=?").run(req.user.id, w.id)
  }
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
  const { promptId, text, chinese = '' } = req.body || {}
  if (typeof text !== 'string' || text.trim().length < 5) return res.status(400).json({ error: '请先写下你的译文/作文' })
  if (typeof chinese !== 'string') return res.status(400).json({ error: '题目必须为文本' })
  if (promptId != null && typeof promptId !== 'string') return res.status(400).json({ error: '题目ID不正确' })
  const prompt = promptId ? db.prepare('SELECT * FROM writing_prompts WHERE id = ?').get(promptId) : null
  if (promptId && !prompt) return res.status(404).json({ error: '写作题目不存在' })
  const ab = antiSpam(req.user.id, 'writing')
  if (!ab.ok) return res.status(429).json({ error: ab.reason, code: ab.code })
  return runFeature(req, res, 'writing', () => gradeWriting({
    chinese: prompt?.chinese || chinese,
    reference: prompt?.reference || '',
    userText: text,
    exam: prompt?.exam || req.user.exam_goal || 'cet4',
    level: prompt?.level || 'sentence',
  }), (result) => {
  const labels = { sentences: result.sentences, dimensions: result.dimensions, strengths: result.strengths, improvements: result.improvements }
  db.prepare(`INSERT INTO writing_submissions (user_id, prompt_id, prompt_text, user_text, ai_raw, score, level, labels_json, source)
      VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, promptId || null, prompt?.chinese || chinese, text, JSON.stringify(result),
      result.score ?? null, result.level || '', JSON.stringify(labels), result.source || 'rule')
  bumpDaily(req.user.id, 'writings', 1, 4)
  bumpDaily(req.user.id, 'ai_calls', 1)
  RW.addPoints(req.user.id, { action: 'writing', points: 15, maxTimesPerDay: 3, note: '写作批改' })
  return { result, prompt }
  })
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
  const { wordId, step = 'sentence', text } = req.body || {}
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: '请输入你的句子' })
  if (!['phrase', 'sentence', 'paragraph'].includes(step)) return res.status(400).json({ error: '训练步骤不正确' })
  if (typeof wordId !== 'string' || !wordId) return res.status(400).json({ error: '请选择目标词' })
  const w = db.prepare('SELECT * FROM words WHERE id = ?').get(wordId)
  if (!w) return res.status(404).json({ error: '词条不存在' })
  const ab = antiSpam(req.user.id, 'sentence')
  if (!ab.ok) return res.status(429).json({ error: ab.reason, code: ab.code })
  return runFeature(req, res, 'sentence', () => gradeSentence({ word: w.word, step, text, meaning: w.meaning }), (result) => {
  db.prepare(`INSERT INTO sentence_submissions (user_id, word_id, word, step, user_text, ai_raw, score, feedback_json, source)
      VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, w.id, w.word, step, text, JSON.stringify(result), result.score ?? null, JSON.stringify(result), result.source || 'rule')
  bumpDaily(req.user.id, 'sentences', 1, 2)
  bumpDaily(req.user.id, 'ai_calls', 1)
  RW.addPoints(req.user.id, { action: 'sentence', points: 10, maxPerDay: 30, note: '词连句训练' })
  return { result, word: mapWord(w) }
  }, { wordId: w.id })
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

// ---------- AI-BFT ----------
router.post('/coach/chat', wrap(async (req, res) => {
  const messages = Array.isArray(req.body?.messages) ? req.body.messages : []
  const clean = messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-10).map((m) => ({ role: m.role, content: m.content.trim().slice(0, 4000) })).filter(m => m.content)
  const lastUser = [...clean].reverse().find((m) => m.role === 'user')
  if (!lastUser) return res.status(400).json({ error: '消息不能为空' })
  const profile = { examGoal: req.user.exam_goal, targetScore: req.user.target_score, accent: req.user.accent }
  return runFeature(req, res, 'coach', () => coachReply({ messages: clean, profile, userId: req.user.id }), ({ reply, source, tool }) => {
  db.prepare('INSERT INTO coach_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.id, 'user', lastUser.content)
  db.prepare('INSERT INTO coach_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.id, 'assistant', reply)
  bumpDaily(req.user.id, 'ai_calls', 1)
  return { reply, source, tool: tool || null, aiEnabled: hasKey() }
  })
}))

// Agent 工具：词典 / 语法 / 知识库
router.get('/tools/dict', (req, res) => {
  const d = dictLookup(req.query.word || req.query.q)
  if (!d) return res.status(404).json({ error: '未收录该词' })
  res.json({ word: d })
})
router.post('/tools/grammar', wrap(async (req, res) => {
  const text = String(req.body?.text || '').slice(0, 2000)
  if (!text.trim()) return res.status(400).json({ error: '请输入英文句子' })
  const g = await grammarCheck({ text })
  res.json({ result: g })
}))
router.get('/kb/search', (req, res) => {
  res.json({ items: kbSearch(req.query.q || '', 5) })
})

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
    .slice(-12).map((m) => ({ role: m.role, content: m.content.trim().slice(0, 4000) })).filter(m => m.content)
}

router.post('/practice/speaking/reply', wrap(async (req, res) => {
  const scenario = req.body?.scenario || 'ielts'
  const msgs = cleanMsgs(req.body?.messages)
  if (!msgs.some(m => m.role === 'user')) return res.status(400).json({ error: '消息不能为空，请先回答考官问题' })
  if (!['ielts', 'toefl', 'interview', 'daily'].includes(scenario)) return res.status(400).json({ error: '口语场景不正确' })
  const profile = { examGoal: req.user.exam_goal, targetScore: req.user.target_score, accent: req.user.accent }
  return runFeature(req, res, 'coach', () => speakingReply({ scenario, messages: msgs, profile }), ({ reply, source }) => {
  bumpDaily(req.user.id, 'ai_calls', 1)
  return { reply, source }
  })
}))

router.post('/practice/speaking/feedback', wrap(async (req, res) => {
  const scenario = req.body?.scenario || 'ielts'
  const msgs = cleanMsgs(req.body?.messages)
  if (!msgs.some(m => m.role === 'user')) return res.status(400).json({ error: '请先完成至少一次口语回答，再生成反馈' })
  if (!['ielts', 'toefl', 'interview', 'daily'].includes(scenario)) return res.status(400).json({ error: '口语场景不正确' })
  return runFeature(req, res, 'speaking', () => speakingFeedback({ scenario, messages: msgs }), (feedback) => {
  const labels = feedback
  db.prepare('INSERT INTO speaking_sessions (user_id, scenario, messages_json, feedback_json, source) VALUES (?,?,?,?,?)')
    .run(req.user.id, scenario, JSON.stringify(msgs), JSON.stringify(labels), feedback.source || 'rule')
  bumpDaily(req.user.id, 'sentences', 1, 2)
  bumpDaily(req.user.id, 'ai_calls', 1)
  RW.addPoints(req.user.id, { action: 'speaking', points: 10, maxPerDay: 20, note: '口语陪练' })
  return { feedback }
  })
}))

router.get('/practice/speaking/history', (req, res) => {
  const rows = db.prepare('SELECT id, scenario, feedback_json, source, created_at FROM speaking_sessions WHERE user_id=? ORDER BY id DESC LIMIT 10').all(req.user.id)
  res.json({ items: rows.map((r) => ({ id: r.id, scenario: r.scenario, createdAt: r.created_at, source: r.source, feedback: safeJson(r.feedback_json) })) })
})

// ---------- 学习规划 ----------
router.post('/plan/generate', wrap(async (req, res) => {
  const profile = { examGoal: req.user.exam_goal, targetScore: req.user.target_score, examDate: req.user.exam_date, accent: req.user.accent }
  const ov = db.prepare(`SELECT COALESCE(SUM(minutes),0) minutes, COALESCE(AVG(score),0) avgWriting FROM daily_stats d LEFT JOIN writing_submissions w ON 1=0 WHERE d.user_id=?`).get(req.user.id)
  const avgW = db.prepare('SELECT AVG(score) a FROM writing_submissions WHERE user_id=?').get(req.user.id).a || 0
  const learned = db.prepare("SELECT COUNT(*) c FROM user_word_progress WHERE user_id=? AND status!='new'").get(req.user.id).c
  return runFeature(req, res, 'plan', () => generatePlan({ profile, stats: { minutes: ov.minutes, avgWriting: Math.round(avgW), learned } }), (plan) => {
  db.prepare('INSERT INTO user_plans (user_id, content_json, source) VALUES (?,?,?)').run(req.user.id, JSON.stringify(plan), plan.source || 'rule')
  bumpDaily(req.user.id, 'ai_calls', 1)
  return { plan }
  })
}))

router.get('/plan/current', (req, res) => {
  const row = db.prepare('SELECT * FROM user_plans WHERE user_id=? ORDER BY id DESC LIMIT 1').get(req.user.id)
  const plan = row ? normalizePlan(safeJson(row.content_json), { examGoal: req.user.exam_goal }) : null
  res.json({ plan, createdAt: row?.created_at || null })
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
  const r = RW.checkinNoPoints(req.user.id)
  res.json({ ...r, summary: RW.summary(req.user.id) })
})

router.get('/rewards/mall', (req, res) => {
  res.json({ items: RW.MALL, points: RW.getPoints(req.user.id) })
})

router.post('/rewards/redeem', (req, res) => {
  const item = RW.MALL.find((x) => x.id === req.body?.itemId)
  if (!item) return res.status(400).json({ error: '商品不存在' })
  const summary = RW.redeemItem(req.user.id, item)
  if (!summary) return res.status(400).json({ error: '积分不足', code: 'NO_POINTS' })
  res.json({ ok: true, item, summary })
})

router.post('/member/upgrade', (req, res) => {
  const days = positiveDays(req.body?.days)
  if (days == null) return res.status(400).json({ error: '会员天数必须为1至3650的整数' })
  const member = RW.upgradeMembership(req.user.id, days)
  res.json({ ok: true, member, message: `已开通 ${days} 天会员（演示，未接入真实支付）` })
})

// 邀请好友（邀请码）
router.get('/rewards/invite', (req, res) => {
  res.json(RW.getInviteInfo(req.user.id))
})

// 会员（积分开通）
router.get('/rewards/member-plans', (req, res) => {
  res.json({ plans: RW.MEMBER_PLANS, member: RW.getMembership(req.user.id) })
})
router.post('/rewards/membership', (req, res) => {
  const days = positiveDays(req.body?.days)
  if (days == null || !RW.MEMBER_PLANS.some(p => p.days === days)) return res.status(400).json({ error: '请选择有效的会员套餐' })
  const r = RW.openMembershipWithPoints(req.user.id, days)
  if (!r) return res.status(400).json({ error: '积分不足', code: 'NO_POINTS' })
  res.json({ ok: true, ...r })
})

// ================= 首次能力测评 =================
router.get('/assessment/start', (req, res) => {
  const reqExam = req.query.exam || req.user.exam_goal
  const exam = (reqExam === 'toefl' || reqExam === 'ielts') ? reqExam : ((EXAM_ALIASES[reqExam] || ['cet4'])[0])
  const vExam = VOCAB_SRC[exam] || exam
  const vocab = EX.buildVocabQuestions(vExam, 15)
  if (!vocab.length) return res.status(400).json({ error: '该考试词库不足，暂无法测评' })
  const wp = db.prepare("SELECT * FROM writing_prompts WHERE exam=? ORDER BY (level='essay') DESC LIMIT 1").get(exam)
  const writing = wp ? { promptId: wp.id, chinese: wp.chinese, level: wp.level, hint: wp.hint, reference: wp.reference } : null
  const payload = { vocab, writing }
  const info = db.prepare('INSERT INTO assessment_sessions (user_id, exam, questions_json, submitted) VALUES (?,?,?,0)')
    .run(req.user.id, exam, JSON.stringify(payload))
  res.json({
    sessionId: info.lastInsertRowid, exam,
    vocab: vocab.map((q) => ({ id: q.id, stem: q.stem, word: q.word, options: q.options })),
    writing: writing ? { chinese: writing.chinese, level: writing.level, hint: writing.hint } : null,
    totalVocab: vocab.length,
  })
})

router.post('/assessment/submit', wrap(async (req, res) => {
  const { sessionId, answers = [], writingText = '' } = req.body || {}
  const s = db.prepare('SELECT * FROM assessment_sessions WHERE id=? AND user_id=?').get(sessionId, req.user.id)
  if (!s) return res.status(404).json({ error: '测评会话不存在' })
  if (s.submitted) return res.status(400).json({ error: '该测评已提交' })
  const payload = JSON.parse(s.questions_json || '{}')
  const vocab = payload.vocab || []
  let correct = 0
  const review = vocab.map((q, i) => {
    const ok = Number(answers[i]) === q.answer
    if (ok) correct++
    else insertWrong(req.user.id, { source: 'assessment', refId: s.id + ':' + q.id, section: 'vocab', stem: q.stem, options: q.options, answerIdx: q.answer, chosenIdx: Number(answers[i]), analysis: q.analysis })
    return { stem: q.stem, correct: ok, answer: q.options[q.answer], analysis: q.analysis }
  })
  const vocabPct = vocab.length ? Math.round((correct / vocab.length) * 100) : 0

  let writingScore = null; let writingFeedback = null
  if (payload.writing && writingText && writingText.trim().length >= 5) {
    const g = await gradeWriting({ chinese: payload.writing.chinese, reference: payload.writing.reference, userText: writingText, exam: s.exam, level: payload.writing.level || 'paragraph' })
    writingScore = g.score
    writingFeedback = { score: g.score, level: g.level, overall: g.overall, source: g.source }
    bumpDaily(req.user.id, 'ai_calls', 1)
  }
  const baseline = writingScore != null ? 0.7 * vocabPct + 0.3 * writingScore : vocabPct
  const vocabEstimate = Math.round(2000 + (vocabPct / 100) * 8000)
  const cefr = EX.cefrFromPct(baseline)
  EX.saveProfile(req.user.id, { vocab_estimate: vocabEstimate, cefr, baseline_pct: Math.round(baseline * 10) / 10, assessed_at: new Date().toISOString() })

  const weak = []
  if (vocabPct < 65) weak.push({ area: '词汇', pct: vocabPct, to: '/vocab' })
  if (writingScore != null && writingScore < 75) weak.push({ area: '写作', pct: writingScore, to: '/writing' })
  const result = {
    vocab: { correct, total: vocab.length, pct: vocabPct }, review,
    writing: writingFeedback, baselinePct: Math.round(baseline * 10) / 10, vocabEstimate, cefr,
    weak, advice: weak.length ? `建议优先补强：${weak.map((w) => w.area).join('、')}，可从对应模块开始。` : '基础不错，建议通过模考检验应试能力。',
  }
  db.prepare('UPDATE assessment_sessions SET submitted=1, result_json=? WHERE id=?').run(JSON.stringify(result), s.id)
  res.json({ result, predict: EX.predict(req.user.id, req.user) })
}))

// ================= 模考 / 题库 =================
router.get('/mock/list', (req, res) => {
  const exam = req.query.exam
  const rows = exam
    ? db.prepare('SELECT * FROM mock_papers WHERE exam=? ORDER BY id').all(exam)
    : db.prepare('SELECT * FROM mock_papers ORDER BY exam, id').all()
  const items = rows.map((p) => ({
    id: p.id, exam: p.exam, title: p.title, level: p.level, durationMin: p.duration_min, intro: p.intro,
    questionCount: db.prepare('SELECT COUNT(*) c FROM mock_questions WHERE paper_id=?').get(p.id).c,
    totalPoints: p.total_points,
  }))
  const attempts = db.prepare('SELECT paper_id, MAX(score*100.0/NULLIF(total,0)) best FROM mock_attempts WHERE user_id=? GROUP BY paper_id').all(req.user.id)
  const bestMap = Object.fromEntries(attempts.map((a) => [a.paper_id, Math.round(a.best)]))
  items.forEach((it) => { it.bestPct = bestMap[it.id] ?? null })
  res.json({ items })
})

router.get('/mock/attempts', (req, res) => {
  const rows = db.prepare('SELECT * FROM mock_attempts WHERE user_id=? ORDER BY id DESC LIMIT 10').all(req.user.id)
  res.json({ items: rows.map((r) => ({ id: r.id, paperId: r.paper_id, score: r.score, total: r.total, pct: r.total ? Math.round((r.score / r.total) * 100) : 0, band: r.band, createdAt: r.created_at })) })
})

router.get('/mock/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM mock_papers WHERE id=?').get(req.params.id)
  if (!p) return res.status(404).json({ error: '试卷不存在' })
  const qs = db.prepare('SELECT * FROM mock_questions WHERE paper_id=? ORDER BY section, ord').all(p.id)
  const questions = qs.map((q) => ({
    id: q.id, section: q.section, type: q.type, stem: q.stem,
    options: JSON.parse(q.options_json || '[]'), points: q.points,
  }))
  const sections = {}
  questions.forEach((q) => { sections[q.section] = (sections[q.section] || 0) + q.points })
  res.json({ paper: { id: p.id, exam: p.exam, title: p.title, level: p.level, durationMin: p.duration_min, intro: p.intro, writingPrompt: p.writing_prompt, readingPassage: p.reading_passage, totalPoints: p.total_points, sections }, questions })
})

router.post('/mock/:id/submit', wrap(async (req, res) => {
  const p = db.prepare('SELECT * FROM mock_papers WHERE id=?').get(req.params.id)
  if (!p) return res.status(404).json({ error: '试卷不存在' })
  const answers = req.body?.answers || {}
  const writingText = req.body?.writingText || ''
  const qs = db.prepare('SELECT * FROM mock_questions WHERE paper_id=? ORDER BY section, ord').all(p.id)

  let score = 0; let total = 0
  const sectionScore = {}
  const review = []
  for (const q of qs) {
    total += q.points
    sectionScore[q.section] = sectionScore[q.section] || { got: 0, total: 0 }
    sectionScore[q.section].total += q.points
    if (q.type === 'writing') continue
    const chosen = Number(answers[q.id])
    const ok = chosen === q.answer
    if (ok) { score += q.points; sectionScore[q.section].got += q.points }
    if (!ok) insertWrong(req.user.id, { source: 'mock', refId: q.id, section: q.section, stem: q.stem, options: JSON.parse(q.options_json || '[]'), answerIdx: q.answer, chosenIdx: chosen, analysis: q.analysis })
    review.push({ id: q.id, section: q.section, stem: q.stem, correct: ok, correctAnswer: JSON.parse(q.options_json || '[]')[q.answer], analysis: q.analysis })
  }
  // 写作评分
  let writingFeedback = null
  const wq = qs.find((q) => q.type === 'writing')
  if (wq && writingText && writingText.trim().length >= 5) {
    const g = await gradeWriting({ chinese: wq.stem, reference: p.writing_reference, userText: writingText, exam: p.exam, level: 'paragraph' })
    const wpts = Math.round((g.score / 100) * wq.points)
    score += wpts
    sectionScore.writing = sectionScore.writing || { got: 0, total: wq.points }
    sectionScore.writing.got += wpts
    writingFeedback = { score: g.score, level: g.level, overall: g.overall, advice: g.improvements, source: g.source }
    bumpDaily(req.user.id, 'ai_calls', 1)
  }
  const pct = total ? Math.round((score / total) * 1000) / 10 : 0
  const band = EX.bandFor(p.exam, pct)
  const weak = Object.entries(sectionScore).map(([k, v]) => ({ section: k, pct: v.total ? Math.round((v.got / v.total) * 100) : 0 })).filter((x) => x.pct < 65)
  db.prepare('INSERT INTO mock_attempts (user_id, paper_id, answers_json, writing_text, score, total, section_json, band, weak_json) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.user.id, p.id, JSON.stringify(answers), writingText, score, total, JSON.stringify(sectionScore), band.display, JSON.stringify(weak))
  bumpDaily(req.user.id, 'sentences', 1, 2)
  res.json({ result: { score, total, pct, band: band.display, pass: band.pass, sections: sectionScore, weak, review, writing: writingFeedback }, predict: EX.predict(req.user.id, req.user) })
}))

// ================= 能力画像 / 分数预测 =================
router.get('/predict', (req, res) => {
  res.json(EX.predict(req.user.id, req.user))
})

router.get('/profile/summary', (req, res) => {
  const profile = EX.getProfile(req.user.id)
  const mockCount = db.prepare('SELECT COUNT(*) c FROM mock_attempts WHERE user_id=?').get(req.user.id).c
  const lastMock = db.prepare('SELECT score, total, band, created_at FROM mock_attempts WHERE user_id=? ORDER BY id DESC LIMIT 1').get(req.user.id)
  res.json({ assessed: !!profile, profile, mockCount, lastMock, predict: EX.predict(req.user.id, req.user) })
})

// ================= 语法知识图谱 =================
function parseNode(n) {
  let examples = [], tags = []
  try { examples = JSON.parse(n.examples_json || '[]') } catch {}
  try { tags = JSON.parse(n.tags || '[]') } catch {}
  return { id: n.id, name: n.name, category: n.category, level: n.level, summary: n.summary, examples, tags, sort: n.sort }
}
router.get('/grammar/graph', (req, res) => {
  const rows = db.prepare('SELECT * FROM grammar_nodes ORDER BY sort, id').all()
  const edges = db.prepare('SELECT child_id, parent_id, relation FROM grammar_edges').all()
  const nodes = rows.map(parseNode)
  const categories = [...new Set(nodes.map((n) => n.category))]
  res.json({ nodes, edges, categories })
})
router.get('/grammar/:id', (req, res) => {
  const n = db.prepare('SELECT * FROM grammar_nodes WHERE id=?').get(req.params.id)
  if (!n) return res.status(404).json({ error: '语法点不存在' })
  const prereq = db.prepare('SELECT p.id, p.name FROM grammar_edges e JOIN grammar_nodes p ON p.id=e.parent_id WHERE e.child_id=?').all(n.id)
  const next = db.prepare('SELECT c.id, c.name FROM grammar_edges e JOIN grammar_nodes c ON c.id=e.child_id WHERE e.parent_id=?').all(n.id)
  const qs = db.prepare('SELECT * FROM grammar_questions WHERE node_id=? ORDER BY id').all(n.id)
  res.json({
    node: { ...parseNode(n), content: n.content }, prereq, next,
    questions: qs.map((q) => ({ id: q.id, stem: q.stem, options: JSON.parse(q.options_json || '[]'), level: q.level })),
  })
})

router.post('/grammar/:id/submit', wrap(async (req, res) => {
  const node = db.prepare('SELECT * FROM grammar_nodes WHERE id=?').get(req.params.id)
  if (!node) return res.status(404).json({ error: '语法点不存在' })
  const qs = db.prepare('SELECT * FROM grammar_questions WHERE node_id=? ORDER BY id').all(node.id)
  const answers = req.body?.answers || {}
  let correct = 0; const review = []
  for (const q of qs) {
    const chosen = Number(answers[q.id]); const ok = chosen === q.answer
    if (ok) correct++
    else insertWrong(req.user.id, { source: 'grammar', refId: q.id, section: 'grammar', knowledgePoint: node.name, stem: q.stem, options: JSON.parse(q.options_json || '[]'), answerIdx: q.answer, chosenIdx: Number.isNaN(chosen) ? null : chosen, analysis: q.analysis })
    review.push({ id: q.id, stem: q.stem, correct: ok, correctAnswer: JSON.parse(q.options_json || '[]')[q.answer], analysis: q.analysis })
  }
  res.json({ result: { nodeId: node.id, nodeName: node.name, total: qs.length, correct, pct: qs.length ? Math.round((correct / qs.length) * 100) : 0, review } })
}))

// ================= 错题本 =================
const KP_OF = { vocab: '词汇辨析', reading: '阅读理解', writing: '写作', grammar: '语法' }
function insertWrong(uid, { source, refId, section, stem, options, answerIdx, chosenIdx, analysis, knowledgePoint }) {
  const kp = knowledgePoint || KP_OF[section] || '综合'
  db.prepare(`INSERT INTO wrong_questions (user_id, source, ref_id, section, knowledge_point, stem, options_json, answer_idx, chosen_idx, analysis)
    VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT (user_id, source, ref_id) DO UPDATE SET chosen_idx=EXCLUDED.chosen_idx, resolved=0, retry_correct=0`)
    .run(uid, source, refId, section, kp, stem, JSON.stringify(options || []), answerIdx, (chosenIdx === undefined || Number.isNaN(chosenIdx)) ? null : chosenIdx, analysis || '')
}
router.get('/wrong/list', (req, res) => {
  const where = ['user_id=?']; const args = [req.user.id]
  if (req.query.section) { where.push('section=?'); args.push(req.query.section) }
  if (req.query.knowledge) { where.push('knowledge_point=?'); args.push(req.query.knowledge) }
  if (req.query.unresolved === '1') where.push('resolved=0')
  const rows = db.prepare(`SELECT * FROM wrong_questions WHERE ${where.join(' AND ')} ORDER BY resolved ASC, id DESC`).all(...args)
  const all = db.prepare('SELECT knowledge_point, COUNT(*) c, SUM(CASE WHEN resolved=0 THEN 1 ELSE 0 END) u FROM wrong_questions WHERE user_id=? GROUP BY knowledge_point').all(req.user.id)
  res.json({
    items: rows.map((r) => ({ id: r.id, refId: r.ref_id, source: r.source, section: r.section, knowledgePoint: r.knowledge_point, stem: r.stem, options: JSON.parse(r.options_json || '[]'), answerIdx: r.answer_idx, chosenIdx: r.chosen_idx, analysis: r.analysis, resolved: !!r.resolved, retryCorrect: !!r.retry_correct, createdAt: r.created_at })),
    stats: { total: rows.length, byKnowledge: all.map((x) => ({ knowledge: x.knowledge_point, total: x.c, unresolved: x.u })) },
  })
})
router.post('/wrong/:id/resolved', (req, res) => {
  db.prepare('UPDATE wrong_questions SET resolved=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id)
  res.json({ ok: true })
})
router.post('/wrong/:id/retry', (req, res) => {
  const w = db.prepare('SELECT * FROM wrong_questions WHERE id=? AND user_id=?').get(req.params.id, req.user.id)
  if (!w) return res.status(404).json({ error: '错题不存在' })
  const chosen = Number(req.body?.answer)
  const correct = chosen === w.answer_idx
  db.prepare('UPDATE wrong_questions SET retry_correct=?, resolved=? WHERE id=?').run(correct ? 1 : 0, correct ? 1 : w.resolved, w.id)
  res.json({ correct, answerIdx: w.answer_idx, analysis: w.analysis })
})

// ================= 个性化推荐 =================
const GRAMMAR_MAP = {
  '词汇辨析': ['word-formation', 'prepositions'],
  '阅读理解': ['long-sentence', 'attributive-clause', 'noun-clause'],
  '写作': ['tense', 'non-finite', 'subject-verb-agreement'],
  '语法': ['sentence-structure'],
}
router.get('/recommend', (req, res) => {
  const groups = db.prepare('SELECT knowledge_point kp, COUNT(*) c FROM wrong_questions WHERE user_id=? AND resolved=0 GROUP BY knowledge_point ORDER BY c DESC').all(req.user.id)
  const pred = EX.predict(req.user.id, req.user)
  const nodeName = (id) => db.prepare('SELECT name FROM grammar_nodes WHERE id=?').get(id)?.name || id
  const items = []
  const seen = new Set()
  const push = (it) => { const k = it.type + ':' + (it.id || it.to); if (!seen.has(k)) { seen.add(k); items.push(it) } }
  for (const g of groups) {
    const byName = db.prepare('SELECT id, name FROM grammar_nodes WHERE name=?').get(g.kp)
    if (byName) push({ type: 'grammar', id: byName.id, name: byName.name, reason: `错题集中在「${g.kp}」（${g.c} 题），建议专项复习`, to: '/grammar/' + byName.id })
    else (GRAMMAR_MAP[g.kp] || []).forEach((id) => push({ type: 'grammar', id, name: nodeName(id), reason: `错题中「${g.kp}」较多（${g.c} 题）`, to: '/grammar/' + id }))
    if (g.kp === '词汇辨析') push({ type: 'vocab', name: '词汇复习', reason: '错题集中在词汇辨析，建议强化词义与搭配', to: '/vocab' })
    if (g.kp === '阅读理解') push({ type: 'mock', name: '阅读专项模考', reason: '阅读错题较多，建议限时训练', to: '/mock' })
    if (g.kp === '写作') push({ type: 'writing', name: '写作批改', reason: '写作相关错题，建议先写后对照', to: '/writing' })
  }
  if (!groups.length) {
    for (const w of (pred.weak || [])) {
      if (w.area.includes('词汇')) { push({ type: 'vocab', name: '词汇复习', reason: '词汇基线偏弱', to: '/vocab' }); push({ type: 'grammar', id: 'word-formation', name: nodeName('word-formation'), reason: '构词法有助于扩展词汇', to: '/grammar/word-formation' }) }
      if (w.area.includes('写作')) { push({ type: 'writing', name: '写作批改', reason: '写作需加强', to: '/writing' }); push({ type: 'grammar', id: 'tense', name: nodeName('tense'), reason: '时态是写作基础', to: '/grammar/tense' }) }
      if (w.area.includes('模考') || w.area.includes('应试')) push({ type: 'mock', name: '模考训练', reason: '应试能力待提升', to: '/mock' })
    }
  }
  if (!items.length) push({ type: 'plan', name: '生成学习计划', reason: '先做能力测评/模考，获取个性化建议', to: '/plan' })
  res.json({ items: items.slice(0, 6), wrongGroups: groups, predict: pred })
})

// 推荐一键写入学习计划
const PLAN_TASK_TYPE = { grammar: 'grammar', vocab: 'vocab', mock: 'sentence', writing: 'writing', plan: 'vocab' }
router.post('/plan/apply-recommend', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : []
  const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const row = db.prepare('SELECT * FROM user_plans WHERE user_id=? ORDER BY id DESC LIMIT 1').get(req.user.id)
  const plan = normalizePlan(row ? safeJson(row.content_json) : null, { examGoal: req.user.exam_goal })
  const todayName = WEEK[new Date().getDay()]
  let day = plan.days.find((d) => d.day === todayName) || plan.days[0]
  if (!day) { day = { day: '今日', focus: '推荐强化', tasks: [] }; plan.days.unshift(day) }
  if (!Array.isArray(day.tasks)) day.tasks = []
  let added = 0
  items.forEach((it) => {
    if (!it || typeof it.name !== 'string' || !it.name.trim()) return
    const title = (it.type === 'grammar' ? '语法专项：' : it.type === 'vocab' ? '词汇强化：' : '') + it.name
    if (day.tasks.some((t) => t.title === title)) return
    day.tasks.push({ title, type: PLAN_TASK_TYPE[it.type] || 'vocab', minutes: 15, to: typeof it.to === 'string' && it.to.startsWith('/') && !it.to.startsWith('//') ? it.to : '/plan' })
    added++
  })
  plan.appliedAt = new Date().toISOString()
  db.prepare('INSERT INTO user_plans (user_id, content_json, source) VALUES (?,?,?)').run(req.user.id, JSON.stringify(plan), 'recommend')
  res.json({ ok: true, added, plan })
})

// ================= 通知（Agent 周期提醒） =================
function ensureWrongReminders(uid) {
  const old = db.prepare("SELECT COUNT(*) c FROM wrong_questions WHERE user_id=? AND resolved=0 AND created_at < to_char(now() - interval '3 days','YYYY-MM-DD HH24:MI:SS')").get(uid).c
  if (Number(old) <= 0) return
  const recent = db.prepare("SELECT COUNT(*) c FROM notifications WHERE user_id=? AND type='wrong_review' AND created_at > to_char(now() - interval '1 day','YYYY-MM-DD HH24:MI:SS')").get(uid).c
  if (Number(recent) > 0) return
  db.prepare('INSERT INTO notifications (user_id, type, title, content, link) VALUES (?,?,?,?,?)')
    .run(uid, 'wrong_review', 'AI-BFT · 错题重测提醒', `你有 ${old} 道错题已超过 3 天未复习，建议去错题本重测巩固。`, '/wrong')
}
router.get('/notifications', (req, res) => {
  ensureWrongReminders(req.user.id)
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY read ASC, id DESC LIMIT 20').all(req.user.id)
  const unread = db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0').get(req.user.id).c
  res.json({ items: rows.map((r) => ({ id: r.id, type: r.type, title: r.title, content: r.content, link: r.link, read: !!r.read, createdAt: r.created_at })), unread })
})
router.post('/notifications/:id/read', (req, res) => {
  db.prepare('UPDATE notifications SET read=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id)
  res.json({ ok: true })
})

// ================= 英译汉批改（考研翻译） =================
router.get('/practice/etoc/prompts', (req, res) => {
  const exam = req.query.exam
  const rows = exam
    ? db.prepare('SELECT * FROM translation_prompts WHERE exam=? ORDER BY id').all(exam)
    : db.prepare('SELECT * FROM translation_prompts ORDER BY exam, id').all()
  res.json({ items: rows })
})
router.post('/practice/etoc/grade', wrap(async (req, res) => {
  const { promptId, text, source = '' } = req.body || {}
  if (typeof text !== 'string' || text.trim().length < 3) return res.status(400).json({ error: '请先写下你的中文译文' })
  if (typeof source !== 'string' || (promptId != null && typeof promptId !== 'string')) return res.status(400).json({ error: '翻译题目格式不正确' })
  const p = promptId ? db.prepare('SELECT * FROM translation_prompts WHERE id=?').get(promptId) : null
  if (promptId && !p) return res.status(404).json({ error: '翻译题目不存在' })
  const ab = antiSpam(req.user.id, 'writing')
  if (!ab.ok) return res.status(429).json({ error: ab.reason, code: ab.code })
  const exam = p?.exam || req.user.exam_goal || 'kaoyan'
  return runFeature(req, res, 'writing', () => gradeEtoC({ source: p?.source_text || source, reference: p?.reference || '', userText: text, exam }), (result) => {
  db.prepare(`INSERT INTO writing_submissions (user_id, prompt_id, prompt_text, user_text, ai_raw, score, level, labels_json, source)
    VALUES (?,?,?,?,?,?,?,?,'etoc')`).run(req.user.id, promptId || null, p?.source_text || source, text, JSON.stringify(result), result.score ?? null, result.level || '', JSON.stringify({ sentences: result.sentences, comprehension: result.comprehension, expression: result.expression, improvements: result.improvements, band: result.band }))
  bumpDaily(req.user.id, 'writings', 1, 3)
  bumpDaily(req.user.id, 'ai_calls', 1)
  RW.addPoints(req.user.id, { action: 'writing', points: 15, maxTimesPerDay: 3, note: '英译汉批改' })
  return { result, prompt: p ? { id: p.id, level: p.level, source_text: p.source_text, reference: p.reference, hint: p.hint } : null }
  })
}))

// ================= 个人语料库 =================
router.get('/practice/corpus', (req, res) => {
  const uid = req.user.id
  const sents = db.prepare('SELECT * FROM sentence_submissions WHERE user_id=? ORDER BY id DESC LIMIT 100').all(uid)
  const writes = db.prepare('SELECT * FROM writing_submissions WHERE user_id=? ORDER BY id DESC LIMIT 100').all(uid)
  const items = []
  sents.forEach((s) => items.push({ id: 's' + s.id, kind: '词连句', word: s.word, step: s.step, text: s.user_text, score: s.score, createdAt: s.created_at }))
  writes.forEach((w) => items.push({ id: 'w' + w.id, kind: w.source === 'etoc' ? '英译汉' : '中译英', prompt: w.prompt_text, text: w.user_text, score: w.score, level: w.level, createdAt: w.created_at }))
  items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  res.json({ items })
})

router.get('/words/:id', (req, res) => {
  const w = db.prepare('SELECT * FROM words WHERE id=?').get(req.params.id)
  if (!w) return res.status(404).json({ error: '词条不存在' })
  const m = db.prepare('SELECT * FROM word_meta WHERE word_id=?').get(w.id)
  let tags = []; try { tags = JSON.parse(w.tags || '[]') } catch {}
  const J = (s) => { try { return JSON.parse(s || '[]') } catch { return [] } }
  res.json({
    word: { id: w.id, word: w.word, phonetic: w.phonetic, pos: w.pos, meaning: w.meaning, exam: w.exam, kind: w.kind, difficulty: w.difficulty, freq: w.freq, tags },
    meta: m ? { uk: m.phonetic_uk, us: m.phonetic_us, senses: J(m.senses_json), examples: J(m.examples_json), collocations: J(m.collocations_json), family: J(m.family_json), tip: m.tip, cefr: m.cefr, topic: m.topic } : null,
  })
})

// ================= 学习社区 / 小组 / 排行榜 =================
router.get('/community/feed', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 50)
  const rows = db.prepare('SELECT p.*, u.nickname, u.email FROM community_posts p JOIN users u ON u.id=p.user_id WHERE COALESCE(p.hidden,0)=0 ORDER BY p.id DESC LIMIT ?').all(limit)
  const liked = new Set(db.prepare('SELECT post_id FROM post_likes WHERE user_id=?').all(req.user.id).map((r) => r.post_id))
  res.json({ items: rows.map((r) => ({ id: r.id, userId: r.user_id, nickname: r.nickname || String(r.email).split('@')[0], content: r.content, likes: r.likes, liked: liked.has(r.id), mine: r.user_id === req.user.id, createdAt: r.created_at })) })
})
router.post('/community/posts', (req, res) => {
  const content = String(req.body?.content || '').trim().slice(0, 500)
  if (content.length < 2) return res.status(400).json({ error: '内容太短' })
  const info = db.prepare('INSERT INTO community_posts (user_id, content) VALUES (?,?)').run(req.user.id, content)
  RW.addPoints(req.user.id, { action: 'community', points: 5, maxTimesPerDay: 3, note: '社区发帖' })
  res.json({ ok: true, id: info.lastInsertRowid })
})
router.post('/community/posts/:id/like', (req, res) => {
  const pid = Number(req.params.id)
  if (!Number.isSafeInteger(pid)) return res.status(404).json({ error: '帖子不存在' })
  const result = db.transaction(() => {
    const post = db.prepare('SELECT id FROM community_posts WHERE id=? AND COALESCE(hidden,0)=0 FOR UPDATE').get(pid)
    if (!post) return null
    const exists = db.prepare('SELECT 1 x FROM post_likes WHERE post_id=? AND user_id=?').get(pid, req.user.id)
    if (exists) db.prepare('DELETE FROM post_likes WHERE post_id=? AND user_id=?').run(pid, req.user.id)
    else db.prepare('INSERT INTO post_likes (post_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(pid, req.user.id)
    db.prepare('UPDATE community_posts SET likes=(SELECT COUNT(*) FROM post_likes WHERE post_id=?) WHERE id=?').run(pid, pid)
    return { liked: !exists }
  })
  if (!result) return res.status(404).json({ error: '帖子不存在' })
  res.json(result)
})
router.delete('/community/posts/:id', (req, res) => {
  db.transaction(() => {
    const post = db.prepare('SELECT id FROM community_posts WHERE id=? AND user_id=? FOR UPDATE').get(req.params.id, req.user.id)
    if (!post) return
    db.prepare('DELETE FROM post_likes WHERE post_id=?').run(post.id)
    db.prepare('DELETE FROM community_posts WHERE id=?').run(post.id)
  })
  res.json({ ok: true })
})
router.get('/community/groups', (req, res) => {
  const rows = db.prepare('SELECT g.*, (SELECT COUNT(*) FROM group_members m WHERE m.group_id=g.id) members, (SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=?) joined FROM study_groups g ORDER BY g.sort').all(req.user.id)
  res.json({ items: rows.map((r) => ({ id: r.id, name: r.name, goal: r.goal, members: Number(r.members), joined: !!r.joined })) })
})
router.post('/community/groups/:id/join', (req, res) => {
  const gid = req.params.id
  if (!db.prepare('SELECT id FROM study_groups WHERE id=?').get(gid)) return res.status(404).json({ error: '学习小组不存在' })
  const ex = db.prepare('SELECT 1 x FROM group_members WHERE group_id=? AND user_id=?').get(gid, req.user.id)
  if (ex) { db.prepare('DELETE FROM group_members WHERE group_id=? AND user_id=?').run(gid, req.user.id); return res.json({ joined: false }) }
  db.prepare('INSERT INTO group_members (group_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(gid, req.user.id)
  res.json({ joined: true })
})
router.get('/community/leaderboard', (req, res) => {
  const since = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10)
  const rows = db.prepare(`SELECT u.id, u.nickname, u.email, COALESCE(SUM(d.minutes),0) minutes, COUNT(DISTINCT d.date) days
    FROM users u LEFT JOIN daily_stats d ON d.user_id=u.id AND d.date >= ?
    GROUP BY u.id, u.nickname, u.email ORDER BY minutes DESC, days DESC LIMIT 20`).all(since)
  const items = rows.map((r, i) => ({ rank: i + 1, userId: r.id, nickname: r.nickname || String(r.email).split('@')[0], minutes: Number(r.minutes), days: Number(r.days), me: r.id === req.user.id }))
  res.json({ items, myRank: items.find((x) => x.me)?.rank || null, days: 7 })
})

// ================= 行业词包 D01-D06 =================
router.get('/packs', (req, res) => {
  const packs = db.prepare('SELECT * FROM industry_packs ORDER BY sort').all()
  const items = packs.map((p) => {
    const total = Number(db.prepare('SELECT COUNT(*) c FROM industry_words WHERE pack_id=?').get(p.id).c)
    const learned = Number(db.prepare('SELECT COUNT(*) c FROM pack_word_status s JOIN industry_words w ON w.id=s.word_id WHERE w.pack_id=? AND s.user_id=? AND s.learned=1').get(p.id, req.user.id).c)
    return { id: p.id, name: p.name, description: p.description, category: p.category, total, learned }
  })
  res.json({ items })
})
router.get('/packs/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM industry_packs WHERE id=?').get(req.params.id)
  if (!p) return res.status(404).json({ error: '词包不存在' })
  const words = db.prepare('SELECT * FROM industry_words WHERE pack_id=? ORDER BY sort').all(p.id)
  const st = db.prepare('SELECT word_id, learned FROM pack_word_status WHERE user_id=?').all(req.user.id)
  const map = new Map(st.map((s) => [s.word_id, !!s.learned]))
  res.json({ pack: { id: p.id, name: p.name, description: p.description, category: p.category }, words: words.map((w) => ({ id: w.id, word: w.word, pos: w.pos, meaning: w.meaning, example: w.example, learned: !!map.get(w.id) })) })
})
router.post('/packs/words/:wid/learn', (req, res) => {
  const wid = req.params.wid
  if (!db.prepare('SELECT id FROM industry_words WHERE id=?').get(wid)) return res.status(404).json({ error: '词条不存在' })
  const ex = db.prepare('SELECT 1 x FROM pack_word_status WHERE user_id=? AND word_id=?').get(req.user.id, wid)
  if (ex) {
    db.prepare("UPDATE pack_word_status SET learned = 1 - learned, updated_at = to_char(now(),'YYYY-MM-DD HH24:MI:SS') WHERE user_id=? AND word_id=?").run(req.user.id, wid)
    const r = db.prepare('SELECT learned FROM pack_word_status WHERE user_id=? AND word_id=?').get(req.user.id, wid)
    return res.json({ learned: !!r.learned })
  }
  db.prepare('INSERT INTO pack_word_status (user_id, word_id, learned) VALUES (?,?,1)').run(req.user.id, wid)
  res.json({ learned: true })
})

export default router
