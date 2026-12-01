import { db } from './db.js'

export function shuffle(a) {
  const x = a.slice()
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]] }
  return x
}
function uniqPush(arr, v) { if (!arr.includes(v)) arr.push(v) }

const trim = (s, n = 54) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t }

/** 从词库自动生成词汇选择题（4 选 1 中文释义） */
export function buildVocabQuestions(exam, n) {
  const pool = db.prepare("SELECT id, word, meaning FROM words WHERE exam=? AND kind='word' AND length(meaning)>=2").all(exam)
  if (pool.length < 8) return []
  const picked = shuffle(pool).slice(0, n)
  const allMean = pool.map((w) => trim(w.meaning))
  return picked.map((w, i) => {
    const correct = trim(w.meaning)
    const opts = [correct]
    let guard = 0
    while (opts.length < 4 && guard < 100) { guard++; const c = allMean[Math.floor(Math.random() * allMean.length)]; if (c && !opts.includes(c)) uniqPush(opts, c) }
    const options = shuffle(opts)
    return {
      id: 'q' + i, type: 'vocab',
      stem: `选择「${w.word}」的正确释义`,
      word: w.word, options,
      answer: options.indexOf(correct),
      analysis: `${w.word}：${w.meaning}`,
    }
  })
}

/** 分数映射（按考试） */
export function bandFor(exam, pct) {
  pct = Math.max(0, Math.min(100, pct))
  if (exam === 'cet4' || exam === 'cet6') {
    const score = Math.round(pct * 7.1)
    return { examScore: score, display: `${score} / 710`, band: score >= 425 ? '通过线以上' : '低于 425', pass: score >= 425 }
  }
  if (exam === 'toefl') { const s = Math.round(pct * 1.2); return { examScore: s, display: `${s} / 120`, band: `${s}`, pass: s >= 90 } }
  if (exam === 'ielts') { const b = Math.round((pct / 100 * 9) * 2) / 2; return { examScore: b, display: `${b} / 9`, band: `${b}`, pass: b >= 6.5 } }
  const s = Math.round(pct); return { examScore: s, display: `${s} / 100`, band: `${s}`, pass: s >= 60 }
}

export function cefrFromPct(pct) {
  if (pct >= 88) return 'C1'
  if (pct >= 76) return 'B2'
  if (pct >= 62) return 'B1'
  if (pct >= 45) return 'A2'
  return 'A1'
}

export function getProfile(userId) {
  return db.prepare('SELECT * FROM user_profile WHERE user_id=?').get(userId) || null
}

export function saveProfile(userId, p) {
  const exists = getProfile(userId)
  if (exists) {
    db.prepare('UPDATE user_profile SET vocab_estimate=?, cefr=?, baseline_pct=?, assessed_at=?, updated_at=? WHERE user_id=?')
      .run(p.vocab_estimate, p.cefr, p.baseline_pct, p.assessed_at, new Date().toISOString(), userId)
  } else {
    db.prepare('INSERT INTO user_profile (user_id, vocab_estimate, cefr, baseline_pct, assessed_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run(userId, p.vocab_estimate, p.cefr, p.baseline_pct, p.assessed_at, new Date().toISOString())
  }
}

/** 分数预测：测评基线 + 模考均分 + 写作均分 加权 */
export function predict(userId, user) {
  const profile = getProfile(userId)
  const mock = db.prepare('SELECT COUNT(*) c, AVG(score*100.0/NULLIF(total,0)) a FROM mock_attempts WHERE user_id=?').get(userId)
  const writing = db.prepare('SELECT COUNT(*) c, AVG(score) a FROM writing_submissions WHERE user_id=?').get(userId)
  const exam = user?.exam_goal || 'cet4'

  let vocabPct = null
  if (profile && profile.baseline_pct != null) vocabPct = profile.baseline_pct
  else if (profile && profile.vocab_estimate) vocabPct = Math.max(0, Math.min(100, (profile.vocab_estimate - 2000) / 80))
  const mockAvg = mock.c > 0 && mock.a != null ? mock.a : null
  const writingAvg = writing.c > 0 && writing.a != null ? writing.a : null

  const parts = []
  if (vocabPct != null) parts.push({ w: 0.45, v: vocabPct })
  if (mockAvg != null) parts.push({ w: 0.35, v: mockAvg })
  if (writingAvg != null) parts.push({ w: 0.20, v: writingAvg })
  let composite = 0
  if (parts.length) { const sw = parts.reduce((s, p) => s + p.w, 0); composite = parts.reduce((s, p) => s + p.w * p.v, 0) / sw }
  else composite = 0
  const band = bandFor(exam, composite)

  let dataPoints = 0
  if (profile) dataPoints += 1
  dataPoints += mock.c || 0
  dataPoints += writing.c || 0
  const confidence = dataPoints >= 5 ? '高' : dataPoints >= 2 ? '中' : '低'

  let target = null
  const m = String(user?.target_score || '').match(/(\d+(\.\d+)?)/)
  if (m) target = parseFloat(m[1])

  const weak = []
  if (vocabPct != null && vocabPct < 65) weak.push({ area: '词汇', pct: Math.round(vocabPct), to: '/vocab' })
  if (mockAvg != null && mockAvg < 65) weak.push({ area: '应试/模考', pct: Math.round(mockAvg), to: '/mock' })
  if (writingAvg != null && writingAvg < 75) weak.push({ area: '写作', pct: Math.round(writingAvg), to: '/writing' })
  if (!weak.length) weak.push({ area: '保持训练强度', pct: Math.round(composite), to: '/plan' })

  return {
    exam, composite: Math.round(composite * 10) / 10,
    predictedScore: band.display, predictedBand: band.band, pass: band.pass,
    factors: { vocabPct: vocabPct == null ? null : Math.round(vocabPct), mockAvg: mockAvg == null ? null : Math.round(mockAvg), writingAvg: writingAvg == null ? null : Math.round(writingAvg), mockCount: mock.c, writingCount: writing.c },
    confidence, target, gap: target != null && band.examScore != null ? Math.round((band.examScore - target) * 10) / 10 : null,
    weak, hasAssessment: !!profile,
  }
}
