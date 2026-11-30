// 生成演示账号与演示数据（仅本地开发用）
import bcrypt from 'bcryptjs'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const db = new DatabaseSync(path.resolve(__dirname, '../../data/app.db'))

const email = 'demo@bft.com'
const password = 'demo123456'
let user = db.prepare('SELECT * FROM users WHERE email=?').get(email)
if (!user) {
  const hash = bcrypt.hashSync(password, 10)
  const info = db.prepare("INSERT INTO users (email,password_hash,nickname,email_verified,exam_goal,target_score,exam_date,accent,onboarded) VALUES (?,?,?,1,?,?,?,?,1)")
    .run(email, hash, 'Demo 同学', 'kaoyan', '考研英语 75', '2026-12-20', 'british')
  user = db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid)
}
const uid = user.id

// 已有进度则跳过数据填充
const existing = db.prepare('SELECT COUNT(*) c FROM daily_stats WHERE user_id=?').get(uid).c
if (existing === 0) {
  const words = db.prepare("SELECT id FROM words WHERE exam='kaoyan' AND kind='word' ORDER BY COALESCE(freq,0) DESC LIMIT 60").all()
  const now = new Date()
  const ins = db.prepare(`INSERT OR IGNORE INTO user_word_progress
    (user_id,word_id,status,ease,interval_days,repetitions,due_at,last_reviewed_at,correct_count,wrong_count)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
  words.forEach((w, i) => {
    const status = i < 22 ? 'mastered' : i < 46 ? 'review' : 'learning'
    const due = new Date(Date.now() + (status === 'review' ? -86400000 : 86400000 * (2 + (i % 5)))).toISOString()
    ins.run(uid, w.id, status, 2.5, status === 'mastered' ? 30 : 6, status === 'mastered' ? 5 : 2, due, now.toISOString(), 3, 1)
  })
  // 14 天趋势
  const ds = db.prepare('INSERT OR REPLACE INTO daily_stats (user_id,date,minutes,words_learned,writings,sentences,ai_calls) VALUES (?,?,?,?,?,?,?)')
  for (let i = 13; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i)
    const key = d.toISOString().slice(0, 10)
    const weekend = d.getDay() === 0 || d.getDay() === 6
    const minutes = weekend ? 15 + ((i * 7) % 20) : 28 + ((i * 13) % 35)
    ds.run(uid, key, minutes, 8 + (i % 12), i % 3 === 0 ? 1 : 0, 2 + (i % 4), 1 + (i % 3))
  }
  // 写作记录
  const ws = db.prepare('INSERT INTO writing_submissions (user_id,prompt_id,prompt_text,user_text,ai_raw,score,level,labels_json,source) VALUES (?,?,?,?,?,?,?,?,?)')
  const samples = [
    ['kaoyan-p1', '科学技术的发展深刻改变了人们的生活方式，同时带来新的伦理挑战。', 'The rapid development of science and technology has profoundly changed the way people live, while bringing new ethical challenges.', 84, '良好'],
    ['cet6-s1', '尽管这项研究仍处于早期阶段，但它的结果已经引起了广泛关注。', 'Although the research is still in its early stage, its results have attracted widespread attention.', 76, '合格'],
    ['cet4-s1', '随着互联网的普及，越来越多的学生选择在网上学习。', 'With the popularity of the Internet, more and more students choose to study online.', 88, '优秀'],
  ]
  for (const [pid, ch, txt, score, level] of samples) {
    ws.run(uid, pid, ch, txt, JSON.stringify({ score }), score, level, JSON.stringify({}), 'rule')
  }
  console.log('demo data seeded for', email)
} else {
  console.log('demo data already present for', email)
}
console.log(JSON.stringify({ email, password, uid }))
