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
  const aiMonth = db.prepare('SELECT COALESCE(SUM(count),0) c FROM feature_usage WHERE month=?').get(month).c
  const pointsIssued = db.prepare('SELECT COALESCE(SUM(total_earned),0) c FROM user_points').get().c
  const pointsBalance = db.prepare('SELECT COALESCE(SUM(balance),0) c FROM user_points').get().c
  const members = db.prepare("SELECT COUNT(*) c FROM memberships WHERE tier='member' AND expires_at > ?").get(new Date().toISOString()).c

  const words = db.prepare('SELECT COUNT(*) c FROM words').get().c
  const listening = db.prepare('SELECT COUNT(*) c FROM listening_items').get().c
  const prompts = db.prepare('SELECT COUNT(*) c FROM writing_prompts').get().c

  const usageRows = db.prepare('SELECT feature, COALESCE(SUM(count),0) c FROM feature_usage WHERE month=? GROUP BY feature').all(month)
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

export default router
