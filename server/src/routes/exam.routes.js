// 题库：概览 / 原卷 / 随机组卷 接口。挂载在 /api/exam（requireAuth 由 router 自己执行）
import express from 'express'
import crypto from 'node:crypto'
import { db } from '../db.js'
import { requireAuth } from '../auth.js'

const router = express.Router()
router.use(requireAuth)

const mapExam = (e) => e === 'kaoyan' ? 'kaoyan1' : e

router.get('/overview', (req, res) => {
  const one = (sql) => Number(db.prepare(sql).get()?.c || 0)
  const byExam = db.prepare(`SELECT p.exam_code, COUNT(DISTINCT p.id) papers, COUNT(q.id) questions,
      SUM(CASE WHEN q.answer_key IS NOT NULL THEN 1 ELSE 0 END) answered
    FROM exam_papers p LEFT JOIN questions q ON q.paper_id=p.id GROUP BY p.exam_code ORDER BY p.exam_code`).all()
  res.json({
    counts: { papers: one('SELECT COUNT(*) c FROM exam_papers'), groups: one('SELECT COUNT(*) c FROM question_groups'),
      questions: one('SELECT COUNT(*) c FROM questions'), blueprints: one('SELECT COUNT(*) c FROM exam_blueprints'),
      vocabItems: one('SELECT COUNT(*) c FROM vocab_source_items'), vocabWords: one('SELECT COUNT(*) c FROM vocab_words') },
    byExam,
  })
})

router.get('/blueprints', (req, res) => {
  const rows = db.prepare('SELECT * FROM exam_blueprints WHERE is_active=1 ORDER BY exam_code').all()
  res.json({ items: rows.map(b => ({ ...b, slots: db.prepare('SELECT * FROM blueprint_slots WHERE blueprint_id=? ORDER BY seq').all(b.id) })) })
})

router.get('/papers', (req, res) => {
  const exam = req.query.exam_code || req.query.exam
  const limit = Math.min(100, Number(req.query.limit) || 20)
  const offset = Math.max(0, Number(req.query.offset) || 0)
  const where = exam ? 'WHERE p.exam_code=?' : ''
  const args = exam ? [exam] : []
  const rows = db.prepare(`SELECT p.id,p.exam_code,p.year,p.month,p.set_no,p.title,p.duration_min,p.total_score,
      (SELECT COUNT(*) c FROM questions q WHERE q.paper_id=p.id) question_count
      FROM exam_papers p ${where} ORDER BY p.exam_code,p.year DESC,p.month DESC,p.set_no DESC LIMIT ? OFFSET ?`).all(...args, limit, offset)
  res.json({ items: rows, total: Number(db.prepare(`SELECT COUNT(*) c FROM exam_papers p ${where}`).get(...args).c) })
})

router.get('/papers/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM exam_papers WHERE id=?').get(req.params.id)
  if (!p) return res.status(404).json({ error: '试卷不存在' })
  const groups = db.prepare('SELECT * FROM question_groups WHERE paper_id=? ORDER BY seq').all(p.id)
  const qs = db.prepare('SELECT * FROM questions WHERE paper_id=? ORDER BY COALESCE(question_no, 9999), ord').all(p.id)
  const byGroup = {}
  qs.forEach(q => { (byGroup[q.group_id] ||= []).push(q) })
  res.json({ paper: p, groups: groups.map(g => ({ id:g.id,section_code:g.section_code,group_type:g.group_type,title:g.title,seq:g.seq,
    material_text:g.material_text,word_bank_json:g.word_bank_json,transcript_text:g.transcript_text,audio_status:g.audio_status,
    page_from:g.page_from,page_to:g.page_to,questions:(byGroup[g.id]||[]).map(q=>({ id:q.id,question_no:q.question_no,task_no:q.task_no,qtype:q.qtype,stem:q.stem,options:JSON.parse(q.options_json||'[]'),points:q.points })) })) })
})

function randomPick(arr, n) {
  const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a.slice(0, n)
}
function pickGroups(all, groupCount, totalCount) {
  for (let t = 0; t < 500; t++) {
    const p = randomPick(all, groupCount)
    if (p.length === groupCount && p.reduce((s, g) => s + Number(g.qc), 0) === totalCount) return p
  }
  return null
}

router.post('/generate', (req, res) => {
  let exam = mapExam(req.body?.exam_code || req.body?.exam || req.user.exam_goal || 'cet4')
  if (!['cet4','cet6','kaoyan1','kaoyan2'].includes(exam)) exam = 'cet4'
  const bp = req.body?.blueprint_id ? db.prepare('SELECT * FROM exam_blueprints WHERE id=?').get(req.body.blueprint_id) : db.prepare('SELECT * FROM exam_blueprints WHERE exam_code=? AND is_active=1 ORDER BY id LIMIT 1').get(exam)
  if (!bp) return res.status(404).json({ error: '没有该考试的组卷蓝图' })
  const slots = db.prepare('SELECT * FROM blueprint_slots WHERE blueprint_id=? ORDER BY seq').all(bp.id)
  const chosen = []
  const used = new Set()
  for (const slot of slots) {
    let qs = []
    if (slot.qtype === 'writing' || slot.section_code.startsWith('writing')) {
      // 写作题按单个题目抽（parser 的 writing group 可能含大小作文两个题）
      const candidates = db.prepare(`SELECT q.* FROM questions q JOIN exam_papers p ON p.id=q.paper_id WHERE p.exam_code=? AND q.qtype='writing' AND q.review_status='ok'`).all(exam).filter(q => !used.has(q.id))
      qs = randomPick(candidates, slot.question_count).map(q => ({ ...q, _group: q.group_id }))
    } else {
      const cand = db.prepare(`SELECT g.id, COUNT(q.id)::int AS qc FROM question_groups g JOIN exam_papers p ON p.id=g.paper_id JOIN questions q ON q.group_id=g.id
        WHERE p.exam_code=? AND g.section_code=? AND g.group_type=? AND g.review_status='ok'
        GROUP BY g.id`).all(exam, slot.section_code, slot.group_type)
      const picked = pickGroups(cand, slot.group_count, slot.question_count)
      if (!picked) return res.status(409).json({ error: `题库不足：${slot.section_code} 需要 ${slot.group_count} 组/${slot.question_count} 题，可用 ${cand.length} 组` })
      for (const g of picked) qs.push(...db.prepare('SELECT * FROM questions WHERE group_id=? ORDER BY COALESCE(question_no,9999),ord').all(g.id).map(q => ({ ...q, _group: g.id })))
    }
    if (qs.length !== slot.question_count) return res.status(409).json({ error: `组卷失败：${slot.section_code} 期望 ${slot.question_count} 题，得到 ${qs.length}` })
    qs.forEach(q => used.add(q.id))
    chosen.push({ slot, qs })
  }
  const id = 'ex-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex')
  const totalScore = chosen.reduce((s,c)=>s+(c.qs.reduce((a,q)=>a+(q.points||0),0)),0)
  db.prepare(`INSERT INTO exam_instances (id,blueprint_id,exam_code,user_id,title,seed,status,total_score,time_limit_sec,options_json) VALUES (?,?,?,?,?,?,'created',?,?,?)`)
    .run(id, bp.id, exam, req.user.id, `${bp.exam_code} 随机组卷`, String(Math.floor(Math.random()*1e9)), totalScore, (bp.duration_min||0)*60, JSON.stringify({}))
  let seq = 0
  for (const c of chosen) for (const q of c.qs) {
    seq++
    const snap = JSON.stringify({ id:q.id, question_no:q.question_no, task_no:q.task_no, qtype:q.qtype, stem:q.stem, options:JSON.parse(q.options_json||'[]'), points:q.points, group_id:q._group })
    db.prepare('INSERT INTO exam_instance_questions (instance_id,question_id,group_id,seq,points,snapshot_json) VALUES (?,?,?,?,?,?)').run(id, q.id, q._group, seq, q.points, snap)
    db.prepare(`INSERT INTO question_usage (user_id,question_id,last_used_at,times_used) VALUES (?,?,to_char(now(),'YYYY-MM-DD HH24:MI:SS'),1)
      ON CONFLICT (user_id,question_id) DO UPDATE SET last_used_at=EXCLUDED.last_used_at, times_used=question_usage.times_used+1`).run(req.user.id, q.id)
  }
  res.json({ instanceId: id, blueprintId: bp.id, examCode: exam, totalScore, durationMin: bp.duration_min,
    questionCount: seq, sections: chosen.map(c => ({ section_code: c.slot.section_code, name: c.slot.name,
      questions: c.qs.map(q => ({ id:q.id, question_no:q.question_no, task_no:q.task_no, qtype:q.qtype, stem:q.stem,
        options: JSON.parse(q.options_json||'[]'), points:q.points, group_id:q._group })) })) })
})

router.get('/instance/:id', (req, res) => {
  const inst = db.prepare('SELECT * FROM exam_instances WHERE id=?').get(req.params.id)
  if (!inst) return res.status(404).json({ error: '实例不存在' })
  const items = db.prepare('SELECT iq.*, q.question_no, q.task_no, q.qtype, q.stem, q.options_json, q.answer_key, q.analysis_json, q.analysis_raw FROM exam_instance_questions iq JOIN questions q ON q.id=iq.question_id WHERE iq.instance_id=? ORDER BY iq.seq').all(inst.id)
  res.json({ instance: inst, questions: items.map(x => ({ ...x, options: JSON.parse(x.options_json||'[]') })) })
})

router.post('/instance/:id/submit', (req, res) => {
  const inst = db.prepare('SELECT * FROM exam_instances WHERE id=?').get(req.params.id)
  if (!inst) return res.status(404).json({ error: '实例不存在' })
  const answers = req.body?.answers || {}
  const items = db.prepare('SELECT iq.question_id, iq.points, q.answer_key, q.qtype, q.question_no FROM exam_instance_questions iq JOIN questions q ON q.id=iq.question_id WHERE iq.instance_id=? AND iq.question_id IS NOT NULL').all(inst.id)
  let score = 0, total = 0, correct = 0
  const detail = []
  for (const it of items) {
    if (it.qtype === 'writing' || it.qtype === 'translation') continue
    total += it.points || 0
    let a = answers[it.question_id]; if (typeof a === 'number') a = ['A','B','C','D','E','F','G','H','I','J','K','L','M','N','O'][a]
    const ok = String(a||'').toUpperCase() === String(it.answer_key||'').toUpperCase()
    if (ok) { score += it.points||0; correct++ }
    detail.push({ question_id: it.question_id, correct: ok, answer_key: it.answer_key })
  }
  db.prepare(`INSERT INTO exam_attempts (instance_id,user_id,submitted_at,score,total_score,answers_json,section_json,weak_json) VALUES (?,?,to_char(now(),'YYYY-MM-DD HH24:MI:SS'),?,?,?,?,?)`)
    .run(inst.id, inst.user_id, score, total, JSON.stringify(answers), JSON.stringify({}), JSON.stringify([]))
  db.prepare("UPDATE exam_instances SET status='submitted', submitted_at=to_char(now(),'YYYY-MM-DD HH24:MI:SS') WHERE id=?").run(inst.id)
  res.json({ score, total, correct, questionCount: detail.length, detail })
})

export default router
