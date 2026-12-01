import fs from 'node:fs'

const B = process.env.E2E_BASE || 'https://eng.ynova.xyz'
const TOKEN = process.env.E2E_TOKEN || ''
const ADMIN = process.env.E2E_ADMIN || ''
const results = []

async function call(name, method, path, opt = {}) {
  const { body, token = TOKEN, expect = [200], note = '' } = opt
  const t0 = Date.now(); let status = 0, js = null, err = ''
  try {
    const headers = {}
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (token) headers.Authorization = 'Bearer ' + token
    const r = await fetch(B + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
    status = r.status
    const txt = await r.text(); try { js = JSON.parse(txt) } catch { js = txt }
  } catch (e) { err = String(e.message || e) }
  const ok = expect.includes(status) && !err
  results.push({ name, method, path, status, ok, ms: Date.now() - t0, note, err, detail: !ok ? (err || (js && (js.error || js.code)) || '') : '' })
  return { status, js, ok, err }
}
const P = (name, path) => call('页面 ' + name, 'GET', path, { token: '', expect: [200], note: 'SPA 200' })

// ---------- 页面可访问 ----------
for (const [n, p] of [['首页', '/'], ['登录', '/login'], ['工作台', '/home'], ['词汇', '/vocab'], ['能力测评', '/assessment'], ['模考', '/mock'], ['语法图谱', '/grammar'], ['错题本', '/wrong'], ['英译汉', '/translation'], ['语料库', '/corpus'], ['社区', '/community'], ['行业词包', '/packs'], ['听力', '/listening'], ['口语', '/speaking'], ['学习规划', '/plan'], ['写作', '/writing'], ['数据', '/stats'], ['设置', '/settings']]) await P(n, p)

// ---------- 认证 ----------
await call('健康检查', 'GET', '/api/health', { token: '', note: 'ok / seed' })
await call('登录(demo)', 'POST', '/api/auth/login', { token: '', body: { email: 'demo@bft.com', password: 'demo123456' } })

// ---------- 学员功能 ----------
await call('个人信息摘要', 'GET', '/api/profile/summary')
await call('学习数据总览', 'GET', '/api/stats/overview')
const due = await call('待学词汇', 'GET', '/api/vocab/due?exam=kaoyan&limit=6')
const wid = due.js?.items?.[0]?.id
if (wid) {
  await call('单词详情(词典)', 'GET', '/api/words/' + wid)
  await call('词汇评分-不认识', 'POST', '/api/vocab/' + wid + '/review', { body: { rating: 0 } })
  await call('词汇评分-认识', 'POST', '/api/vocab/' + wid + '/review', { body: { rating: 2 } })
}
await call('错题本(词汇)', 'GET', '/api/wrong/list?section=vocab')
await call('语法图谱', 'GET', '/api/grammar/graph')
await call('语法点详情', 'GET', '/api/grammar/tense')
await call('语法专项提交', 'POST', '/api/grammar/tense/submit', { body: { answers: {} } })
await call('模考列表(全部)', 'GET', '/api/mock/list')
await call('模考列表(托福)', 'GET', '/api/mock/list?exam=toefl')
const mg = await call('获取模考卷', 'GET', '/api/mock/mock-toefl-1')
if (mg.js?.questions) {
  const answers = {}; mg.js.questions.forEach((q) => { if (q.type !== 'writing') answers[q.id] = 0 })
  await call('模考提交', 'POST', '/api/mock/mock-toefl-1/submit', { body: { answers, writingText: 'Taking a gap year can be useful if planned well.' }, expect: [200] })
}
await call('分数预测', 'GET', '/api/predict')
const as = await call('能力测评-开始', 'GET', '/api/assessment/start?exam=cet4')
if (as.js?.sessionId) await call('能力测评-提交', 'POST', '/api/assessment/submit', { body: { sessionId: as.js.sessionId, answers: new Array((as.js.vocab || []).length).fill(1), writingText: 'I want to improve my English step by step.' } })
const wp = await call('写作题库', 'GET', '/api/practice/writing/prompts')
const wpid = wp.js?.items?.[0]?.id
if (wpid) await call('写作批改', 'POST', '/api/practice/writing/grade', { body: { promptId: wpid, text: 'With the popularity of the Internet, more and more students choose to study online.' } })
await new Promise((r) => setTimeout(r, 5200)) // 反作弊：写作与英译汉同属写作额度桶，间隔 5s
const ep = await call('英译汉题库', 'GET', '/api/practice/etoc/prompts?exam=kaoyan')
const epid = ep.js?.items?.[0]?.id
if (epid) await call('英译汉批改', 'POST', '/api/practice/etoc/grade', { body: { promptId: epid, text: '学者们对历史证据的解读存在分歧，这并不罕见。' } })
if (wid) await call('词连句批改', 'POST', '/api/practice/sentence', { body: { wordId: wid, step: 'sentence', text: 'I learn a new word every day.' } })
await call('听力列表', 'GET', '/api/listening/list?exam=kaoyan')
await call('口语对练', 'POST', '/api/practice/speaking/reply', { body: { scenario: 'ielts', messages: [{ role: 'user', content: 'Hello, I want to practice IELTS speaking.' }] } })
await call('口语反馈', 'POST', '/api/practice/speaking/feedback', { body: { scenario: 'ielts', messages: [{ role: 'user', content: 'Hello, I want to practice IELTS speaking.' }] } })
await call('AI-BFT 词典工具', 'POST', '/api/coach/chat', { body: { messages: [{ role: 'user', content: '查词典 preferable' }] } })
await call('语法检查工具', 'POST', '/api/tools/grammar', { body: { text: 'She go to school yesterday.' } })
await call('知识库检索', 'GET', '/api/kb/search?q=写作怎么提分')
await call('学习计划-当前', 'GET', '/api/plan/current')
await call('学习计划-生成', 'POST', '/api/plan/generate', { body: {} })
await call('推荐写入计划', 'POST', '/api/plan/apply-recommend', { body: { items: [{ type: 'grammar', name: '时态体系', to: '/grammar/tense' }] } })
await call('通知列表', 'GET', '/api/notifications')
await call('社区动态', 'GET', '/api/community/feed')
const post = await call('社区发帖', 'POST', '/api/community/posts', { body: { content: 'E2E 自动化测试：一起加油！' } })
if (post.js?.id) await call('社区点赞', 'POST', `/api/community/posts/${post.js.id}/like`, { body: {} })
await call('社区小组', 'GET', '/api/community/groups')
await call('社区排行', 'GET', '/api/community/leaderboard')
await call('行业词包列表', 'GET', '/api/packs')
const pk = await call('行业词包详情', 'GET', '/api/packs/pack-business')
if (pk.js?.words?.[0]?.id) await call('词包标记已学', 'POST', '/api/packs/words/' + pk.js.words[0].id + '/learn', { body: {} })
await call('积分摘要', 'GET', '/api/rewards/summary')
await call('邀请信息', 'GET', '/api/rewards/invite')
await call('会员方案', 'GET', '/api/rewards/member-plans')
await call('额度概览', 'GET', '/api/usage/summary')

// ---------- 管理后台 ----------
if (ADMIN) {
  await call('管理员概览', 'GET', '/api/admin/overview', { token: ADMIN })
  await call('管理员-用户列表', 'GET', '/api/admin/users?limit=3', { token: ADMIN })
  await call('管理员-词库列表', 'GET', '/api/admin/words?limit=3', { token: ADMIN })
  await call('管理员-内容统计', 'GET', '/api/admin/content', { token: ADMIN })
  await call('管理员-站点内容', 'GET', '/api/admin/site', { token: ADMIN })
}

// ---------- 汇总 ----------
const pass = results.filter((r) => r.ok).length
const fail = results.filter((r) => !r.ok)
const byModule = {}
for (const r of results) {
  const m = r.path.startsWith('/api/admin') ? '管理后台' : r.method === 'GET' && r.path.startsWith('/api/') ? 'API/学员' : r.method === 'GET' && !r.path.startsWith('/api') ? '页面' : 'API/写操作'
  byModule[m] = byModule[m] || { pass: 0, fail: 0 }
  if (r.ok) byModule[m].pass++; else byModule[m].fail++
}
const UNFINISHED = [
  ['B05 支付/在线开通', '未做', '会员目前用积分开通；微信/支付宝/Stripe 未接入'],
  ['M01 手机号/第三方登录', '未做', '仅邮箱+验证码登录；手机短信、微信/QQ 登录未接'],
  ['官方历年真题库', '未做（版权原因）', '模考为原创模拟卷，非官方真题'],
  ['音素级发音评分', '部分', '当前为浏览器语音识别+词级对齐(准确度/语速/逐词)，未接专业评测 API'],
  ['M18 知识库检索(RAG)', '部分', '关键词检索 14 条 FAQ，非向量语义检索'],
  ['A11 Agent 服务层', '部分', '已统一上下文+词典/语法/知识库工具；多工具编排有限'],
  ['反作弊(B03)', '部分', '仅提交频控(5s/每分钟)，无设备指纹/异常分析'],
  ['行业词包 D01-D06', '部分', '6 行业 × 12 词，内容量有限'],
  ['单词卡扩展(M07)', '部分', `word-atlas 覆盖约 5174/11504 词；其余无词族/例句`],
  ['管理后台', '部分', '基础 CRUD 与概览，无运营报表导出/细粒度权限'],
  ['支付相关：积分商城', '未做', '原商城已移除，改为邀请/会员积分制'],
]
const rows = results.map((r) => `| ${r.ok ? '✅' : '❌'} | ${r.name} | \`${r.method} ${r.path}\` | ${r.status} | ${r.ms}ms | ${r.ok ? r.note : (r.detail || '')} |`).join('\n')
const unRows = UNFINISHED.map(([a, b, c]) => `| ${a} | ${b} | ${c} |`).join('\n')
const md = `# 全平台 E2E 自动化测试报告

- 时间：${new Date().toISOString()}
- 环境：${B}
- 用例：${results.length} 个，通过 ${pass}，失败 ${fail.length}
- 通过率：${Math.round((pass / results.length) * 100)}%

## 结果总览
${Object.entries(byModule).map(([k, v]) => `- ${k}：通过 ${v.pass} / 失败 ${v.fail}`).join('\n')}

${fail.length ? '## ❌ 失败用例\n\n' + fail.map((r) => `- ${r.name}（${r.method} ${r.path}）→ ${r.status} ${r.detail || ''}`).join('\n') + '\n' : '## ✅ 全部用例通过\n'}

## 明细
| 结果 | 用例 | 请求 | 状态码 | 耗时 | 备注 |
|---|---|---|---|---|---|
${rows}

## 未完成 / 部分完成模块（含说明）
| 模块 | 状态 | 说明 |
|---|---|---|
${unRows}

## 说明与限制
- 本测试为接口级自动化 + 页面可访问性检查；AI 用例依赖 DeepSeek 网络与额度，单次耗时 2–8s。
- 新注册测试账号拥有免费额度；若同一账号重复跑，可能因月度额度用尽返回 403（属预期额度限制）。
- 语音识别/发音评分依赖浏览器环境，接口测试无法覆盖，需人工在 Chrome/Edge 实测。
`
fs.writeFileSync('D:/Git_Ku/British-flow-through/docs/E2E测试报告.md', md, 'utf8')
console.log(JSON.stringify({ total: results.length, pass, fail: fail.length, failed: fail.map((r) => r.name + ':' + r.status + ':' + (r.detail || '')), modules: byModule }, null, 2))
