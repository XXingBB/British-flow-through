// 统一 Agent 服务层（A11）：上下文 + 工具（词典/语法/知识库）+ 对话
import { db } from './db.js'
import { coachChat, grammarCheck } from './ai.js'
import { retrieve, buildContextBlock, toClientReferences } from './rag.js'

function parse(s, def) { try { return JSON.parse(s || def) } catch { return JSON.parse(def) } }

export function dictLookup(word) {
  if (!word) return null
  const w = db.prepare('SELECT * FROM words WHERE lower(word)=lower(?) LIMIT 1').get(String(word).trim())
  if (!w) return null
  const m = db.prepare('SELECT * FROM word_meta WHERE word_id=?').get(w.id)
  return {
    id: w.id, word: w.word, phonetic: w.phonetic || m?.phonetic_uk || '', pos: w.pos || '', meaning: w.meaning || '', exam: w.exam,
    cefr: m?.cefr || '', uk: m?.phonetic_uk || '', us: m?.phonetic_us || '',
    senses: m ? parse(m.senses_json, '[]') : [], examples: m ? parse(m.examples_json, '[]') : [],
    family: m ? parse(m.family_json, '[]') : [], collocations: m ? parse(m.collocations_json, '[]') : [], tip: m?.tip || '',
  }
}

export function formatDict(d) {
  if (!d) return '没有查到这个词，换个拼写试试？'
  const lines = [`【${d.word}】${d.pos ? ' ' + d.pos : ''} ${d.uk ? '英' + d.uk : ''} ${d.us ? '美' + d.us : ''}`.trim()]
  if (d.meaning) lines.push('释义：' + d.meaning)
  if (d.senses?.length) lines.push('分义：' + d.senses.map((s) => `${s.pos || ''}${s.zh}`).join('；'))
  if (d.examples?.length) lines.push('例句：' + d.examples.map((e) => e.en).join(' / '))
  if (d.family?.length) lines.push('词族：' + d.family.join('，'))
  if (d.collocations?.length) lines.push('搭配：' + d.collocations.slice(0, 4).join('；'))
  if (d.tip) lines.push('提示：' + d.tip)
  return lines.join('\n')
}

export function kbSearch(q, limit = 3) {
  const rows = db.prepare('SELECT * FROM kb_articles ORDER BY sort').all()
  const query = String(q || '').toLowerCase()
  const terms = query.replace(/[^\w\u4e00-\u9fa5]+/g, ' ').split(/\s+/).filter((x) => x.length >= 1)
  const scored = rows.map((r) => {
    const kws = String(r.keywords || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    let score = 0
    for (const k of kws) { if (query.includes(k)) score += 2; else if (terms.some((t) => k.includes(t) || t.includes(k))) score += 1 }
    if (query.includes(String(r.question).slice(0, 4))) score += 2
    if (query.includes(String(r.category))) score += 1
    return { id: r.id, category: r.category, question: r.question, answer: r.answer, score }
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
  return scored.slice(0, limit)
}

export function buildContext(userId) {
  let profile = null
  try { profile = db.prepare('SELECT * FROM user_profile WHERE user_id=?').get(userId) || null } catch {}
  let weakPoints = []
  try {
    weakPoints = db.prepare('SELECT knowledge_point kp, COUNT(*) c FROM wrong_questions WHERE user_id=? AND resolved=0 GROUP BY knowledge_point ORDER BY c DESC LIMIT 3').all(userId).map((r) => r.kp).filter(Boolean)
  } catch {}
  let learned = 0
  try { learned = Number(db.prepare("SELECT COUNT(*) c FROM user_word_progress WHERE user_id=? AND status!='new'").get(userId).c) } catch {}
  let lastMock = null
  try { lastMock = db.prepare('SELECT score, total FROM mock_attempts WHERE user_id=? ORDER BY id DESC LIMIT 1').get(userId) || null } catch {}
  return { profile, weakPoints, learned, lastMock }
}

function formatGrammar(g) {
  const lines = [g.overall || '语法检查完成']
  if (g.issues?.length) lines.push(...g.issues.map((i) => `· ${i.type || '问题'}：${i.original} → ${i.suggestion}`))
  if (g.corrected && g.corrected !== '') lines.push('参考修订：' + g.corrected)
  return lines.join('\n')
}

export async function coachReply({ messages, profile, userId }) {
  const last = [...messages].reverse().find((m) => m.role === 'user')?.content || ''
  // 工具 1：词典
  const dictM = last.match(/(?:查词典|查单词|词典|单词|什么意思|是什么意思)[:：\s]*([a-zA-Z][a-zA-Z'-]{1,30})/)
  if (dictM) {
    const d = dictLookup(dictM[1])
    if (d) return { reply: formatDict(d), tool: { type: 'dict', data: d }, source: 'tool', references: [] }
  }
  // 工具 2：语法检查
  if (/(语法检查|语法|对不对|有错误|改正|纠错)/.test(last) && last.length > 6) {
    const text = last.replace(/.*?(语法检查|语法检查一下|语法|对不对|有错误|改正|纠错)[:：]?/, '').trim()
    if (text && /[a-zA-Z]/.test(text)) {
      const g = await grammarCheck({ text })
      return { reply: formatGrammar(g), tool: { type: 'grammar', data: g }, source: 'tool', references: [] }
    }
  }
  // RAG：仅对普通问答做资料检索（词典/语法工具分支已提前返回，避免每次查词都跑向量检索）
  let refs = []
  try {
    refs = await retrieve(last, { topK: 4 })
  } catch {
    refs = []
  }
  // 工具 3：知识库检索增强
  const hits = kbSearch(last, 3)
  const ctx = buildContext(userId)
  const contextText = [
    `错题知识点：${ctx.weakPoints.join('、') || '暂无'}；已学词汇：${ctx.learned}；最近模考：${ctx.lastMock ? ctx.lastMock.score + '/' + ctx.lastMock.total : '暂无'}。`,
    hits.length ? '知识库参考：' + hits.map((h) => `《${h.question}》${h.answer}`).join('  ') : '',
    refs.length ? '资料检索参考：\n' + buildContextBlock(refs) : '',
  ].filter(Boolean).join('\n')
  const r = await coachChat({ messages, profile: profile || ctx.profile, context: contextText })
  let reply = r.reply
  if (hits.length) reply += '\n\n参考答疑：' + hits.map((h) => '《' + h.question + '》').join('、')
  return { reply, tool: hits.length ? { type: 'kb', data: hits.map((h) => ({ id: h.id, question: h.question })) } : null, source: r.source, references: toClientReferences(refs) }
}
