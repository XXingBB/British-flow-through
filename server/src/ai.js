import config from './config.js'

const AI = config.ai

export function hasKey() {
  return Boolean(AI.apiKey)
}

async function chatCompletion(messages, { temperature = 0.4, maxTokens = 1500, json = false } = {}) {
  if (!AI.apiKey) throw new Error('NO_API_KEY')
  const body = {
    model: AI.model,
    messages,
    temperature,
    max_tokens: maxTokens,
    stream: false,
  }
  if (json) body.response_format = { type: 'json_object' }
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 45000)
  try {
    const res = await fetch(`${AI.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${AI.apiKey}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    if (!res.ok) {
      const txt = await res.text().catch(() => '')
      throw new Error(`AI_HTTP_${res.status}: ${txt.slice(0, 200)}`)
    }
    const data = await res.json()
    return data?.choices?.[0]?.message?.content ?? ''
  } finally {
    clearTimeout(t)
  }
}

function parseJson(text) {
  if (!text) return null
  let s = text.trim()
  if (s.startsWith('```')) s = s.replace(/^```[a-zA-Z]*\n?/, '').replace(/```$/, '').trim()
  try { return JSON.parse(s) } catch {}
  const i = s.indexOf('{'); const j = s.lastIndexOf('}')
  if (i >= 0 && j > i) { try { return JSON.parse(s.slice(i, j + 1)) } catch {} }
  return null
}

// ---------------- 写作批改 ----------------
const LEVEL_HINT = {
  sentence: '单句翻译', paragraph: '段落翻译', essay: '短文写作',
}

export async function gradeWriting({ chinese, reference, userText, exam = 'cet4', level = 'sentence' }) {
  if (hasKey()) {
    try {
      const sys = `你是一位资深英语写作教师，负责批改中国学生的中译英/英语写作。请严格输出 JSON，不要输出多余文字。
JSON 结构：
{
 "score": 0-100 的整数,
 "level": "对应评分档次(如 优秀/良好/合格/待提高 或 考研四档)",
 "overall": "80字以内总评",
 "dimensions": {"grammar":0-100,"lexical":0-100,"structure":0-100,"relevance":0-100},
 "sentences": [{"text":"用户原句","type":"grammar|word|expression|ok","issue":"问题说明","suggestion":"修改建议"}],
 "strengths": ["亮点"],
 "improvements": ["可执行的改进建议，具体到句式/词汇"]
}
要求：逐句批改，定位到具体句子；区分语法错误、用词不当、可优化表达；给出参考译文的对照差异。`
      const user = `考试类型：${exam}；题型：${LEVEL_HINT[level] || level}
中文题目：${chinese}
参考译文：${reference || '（无）'}
学生译文：${userText}`
      const raw = await chatCompletion([
        { role: 'system', content: sys },
        { role: 'user', content: user },
      ], { json: true, temperature: 0.3, maxTokens: 1800 })
      const parsed = parseJson(raw)
      if (parsed) return { ...parsed, source: 'ai' }
    } catch (e) {
      console.warn('[ai] gradeWriting fallback:', e.message)
    }
  }
  return { ...ruleGradeWriting({ chinese, reference, userText }), source: 'rule' }
}

function splitSentences(text) {
  return (text.match(/[^.!?。！？]+[.!?。！？]?/g) || [text]).map((s) => s.trim()).filter(Boolean)
}

function ruleGradeWriting({ reference, userText }) {
  const text = (userText || '').trim()
  const words = text.split(/\s+/).filter(Boolean)
  const sents = splitSentences(text)
  const lower = text.toLowerCase()
  const refTokens = new Set((reference || '').toLowerCase().match(/[a-z']+/g) || [])
  const userTokens = new Set(lower.match(/[a-z']+/g) || [])
  let overlap = 0
  if (refTokens.size) {
    let hit = 0
    for (const t of userTokens) if (refTokens.has(t)) hit++
    overlap = hit / refTokens.size
  }
  const issues = []
  const sentences = []
  sents.forEach((s, i) => {
    const wc = s.split(/\s+/).filter(Boolean).length
    let type = 'ok'; let issue = ''; let suggestion = ''
    if (/[\u4e00-\u9fff]/.test(s)) { type = 'word'; issue = '混入了中文字符'; suggestion = '整句改用英文表达' }
    else if (/^[a-z]/.test(s)) { type = 'grammar'; issue = '句首未大写'; suggestion = '句首字母改为大写' }
    else if (wc > 32) { type = 'expression'; issue = '句子过长，结构易混乱'; suggestion = '拆分为 2 个短句，或用连词/定语从句衔接' }
    else if (wc > 0 && wc < 4) { type = 'expression'; issue = '句子偏短，信息量不足'; suggestion = '补充修饰成分，使表达完整' }
    if (!/[.!?。！？]$/.test(s) && i < sents.length - 1) { type = type === 'ok' ? 'grammar' : type; issue = issue || '句末缺少标点'; suggestion = suggestion || '补全句末标点' }
    if (type !== 'ok') issues.push(i)
    sentences.push({ text: s, type, issue, suggestion })
  })
  const grammarScore = Math.max(40, 100 - issues.length * 12)
  const lexicalScore = Math.min(100, Math.round(50 + overlap * 45 + Math.min(20, userTokens.size / 3)))
  const structureScore = Math.min(100, 55 + Math.min(35, sents.length * 6) + (text.includes('however') || text.includes('therefore') ? 8 : 0))
  const relevanceScore = Math.min(100, Math.round(45 + overlap * 55))
  const score = Math.round((grammarScore * 0.3 + lexicalScore * 0.3 + structureScore * 0.2 + relevanceScore * 0.2))
  const level = score >= 85 ? '优秀' : score >= 70 ? '良好' : score >= 55 ? '合格' : '待提高'
  const strengths = []
  if (words.length >= 25) strengths.push('篇幅较完整，具备一定信息量')
  if (overlap > 0.35) strengths.push('关键表达与参考译文契合度较高')
  if (sents.length >= 2) strengths.push('有分句与层次意识')
  const improvements = []
  if (overlap < 0.3) improvements.push('尝试复用参考译文中的高频搭配，提高地道程度')
  if (issues.length) improvements.push('优先修正标注出的语法/标点问题，再打磨表达')
  improvements.push('加入 1-2 个从句或非谓语结构，提升句式多样性')
  return {
    score, level,
    overall: `共 ${words.length} 词、${sents.length} 句；自动规则评估得分 ${score}（${level}）。建议结合参考译文逐句对照。`,
    dimensions: { grammar: grammarScore, lexical: lexicalScore, structure: structureScore, relevance: relevanceScore },
    sentences, strengths, improvements,
  }
}

// ---------------- 词连句 ----------------
export async function gradeSentence({ word, step, text, meaning = '' }) {
  if (hasKey()) {
    try {
      const sys = `你是英语语法与写作教练。学生在做"词连句"训练，步骤为 词→短语→句子→段落。请输出 JSON：
{"score":0-100,"correct":true/false,"grammar":{"ok":bool,"issues":["..."]},"naturalness":0-100,"suggestions":["..."],"revised":"一个更地道的参考表达"}`
      const user = `目标词：${word}（${meaning}）
当前步骤：${step}
学生输出：${text}`
      const raw = await chatCompletion([{ role: 'system', content: sys }, { role: 'user', content: user }], { json: true, temperature: 0.3, maxTokens: 800 })
      const parsed = parseJson(raw)
      if (parsed) return { ...parsed, source: 'ai' }
    } catch (e) {
      console.warn('[ai] gradeSentence fallback:', e.message)
    }
  }
  return { ...ruleGradeSentence({ word, step, text }), source: 'rule' }
}

function ruleGradeSentence({ word, step, text }) {
  const t = (text || '').trim()
  const issues = []
  let score = 60
  const hasWord = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(t)
  if (step === 'phrase' || step === 'sentence' || step === 'paragraph') {
    if (hasWord) score += 15; else issues.push(`未使用目标词 "${word}"`)
  }
  const wc = t.split(/\s+/).filter(Boolean).length
  if (step === 'phrase' && wc < 2) issues.push('短语过短，建议补充介词/宾语搭配')
  if (step !== 'phrase' && wc < 5) issues.push('句子偏短，信息不完整')
  if (/[\u4e00-\u9fff]/.test(t)) issues.push('混入了中文字符')
  if (t && /^[a-z]/.test(t) && step !== 'phrase') issues.push('句首未大写')
  if (step !== 'phrase' && t && !/[.!?]$/.test(t)) issues.push('句末缺少标点')
  if (issues.length === 0) score += 20
  score = Math.max(30, Math.min(100, score))
  return {
    score, correct: issues.length === 0,
    grammar: { ok: issues.length === 0, issues },
    naturalness: Math.min(100, 55 + wc * 3),
    suggestions: issues.length ? ['根据上面的问题逐条修改', '完成后尝试把该句扩写成两句，补充语境'] : ['不错！可尝试换一个同义表达或增加从句'],
    revised: '',
  }
}

// ---------------- AI 教练 答疑 ----------------
export async function coachChat({ messages, profile }) {
  if (hasKey()) {
    try {
      const sys = `你是"British Flow Through"平台的 AI 英语学习教练，耐心、专业、鼓励式。用中文回答，必要时给英文例句。
学生画像：${profile ? JSON.stringify(profile) : '暂无'}。回答简洁分点，不超过 250 字。`
      const raw = await chatCompletion([{ role: 'system', content: sys }, ...messages], { temperature: 0.6, maxTokens: 900 })
      if (raw) return { reply: raw, source: 'ai' }
    } catch (e) {
      console.warn('[ai] coach fallback:', e.message)
    }
  }
  const last = [...messages].reverse().find((m) => m.role === 'user')?.content || ''
  return { reply: fallbackCoach(last), source: 'rule' }
}

function fallbackCoach(q) {
  const tips = []
  if (/单词|记不住|背/.test(q)) tips.push('背单词别孤立记：先记 1 个真题例句，再用它造句（我们的"词连句"就是为此设计），记忆更牢。')
  if (/写作|作文|翻译/.test(q)) tips.push('写作先"产出"再"对照"：先自己写，再看参考译文，逐句找差距，把好用的搭配记进个人语料库。')
  if (/口语|发音/.test(q)) tips.push('口语先求流利再求准确：每天跟读 3 分钟，模仿语调与连读，录音回听。')
  if (/计划|规划|时间/.test(q)) tips.push('把目标拆成每日小任务：词汇 20 个 + 1 次词连句 + 1 篇写作，坚持比时长更重要。')
  if (!tips.length) tips.push('可以从今天的任务卡开始：先做一组词汇复习，再做一次"词连句"，最后完成一篇写作批改。')
  tips.push('（提示：管理员配置 DeepSeek API Key 后，我会给出更个性化的回答。）')
  return tips.join('\n')
}
