// RAG HTTP 集成测试：验证写作批改 / AI 教练 / 历史接口返回并透传 references
// 前置：服务已启动（默认 http://127.0.0.1:4000）且已建索引、已 seed demo 账号。
// 用法：node scripts/test-rag-api.mjs [baseUrl]
const BASE = process.argv[2] || 'http://127.0.0.1:4000'
const EMAIL = process.env.RAG_TEST_EMAIL || 'demo@bft.com'
const PASSWORD = process.env.RAG_TEST_PASSWORD || 'demo123456'

const results = []
function rec(name, ok, detail) {
  results.push({ name, ok, detail })
  if (ok) console.log(`  ✓ ${name}`)
  else console.error(`  ✗ ${name}: ${detail}`)
}

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(BASE + '/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  let data = null
  try { data = await res.json() } catch {}
  return { status: res.status, ok: res.ok, data }
}

function validRefs(refs) {
  if (!Array.isArray(refs)) return false
  return refs.every((r) => typeof r.sourceFile === 'string' && r.sourceFile && typeof r.snippet === 'string' && !r.sourceFile.includes(':\\') && !r.sourceFile.includes('/'))
}

async function main() {
  console.log(`[test-rag-api] base=${BASE}`)

  // 1. 公开健康检查
  const health = await req('/health')
  rec('GET /api/health 可用', health.ok && health.data?.ok === true, JSON.stringify(health.data)?.slice(0, 160))

  // 2. 登录
  const login = await req('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } })
  rec('demo 账号登录成功', login.ok && !!login.data?.accessToken, `status=${login.status} ${JSON.stringify(login.data)?.slice(0, 160)}`)
  if (!login.ok) return finish()
  const token = login.data.accessToken

  // 2b. 登录后读取 RAG 状态
  const sys = await req('/system/status', { token })
  rec('GET /system/status 可用且报告 rag', sys.ok && !!sys.data?.rag, JSON.stringify(sys.data?.rag || sys.data)?.slice(0, 200))
  if (sys.data?.rag) rec('RAG 索引块数 > 0', sys.data.rag.chunks > 0, `chunks=${sys.data.rag.chunks}`)

  // 3. 写作批改 -> references
  const prompts = await req('/practice/writing/prompts?exam=cet4', { token })
  rec('获取写作题目', prompts.ok && prompts.data.items?.length > 0, `status=${prompts.status}`)
  const prompt = prompts.data?.items?.[0]
  const grade = await req('/practice/writing/grade', {
    method: 'POST', token,
    body: { promptId: prompt.id, text: 'With the development of technology, more and more people enjoy the convenience it brings to our daily life.' },
  })
  const g = grade.data || {}
  rec('写作批改返回成功', grade.ok && g.result, `status=${grade.status} err=${g.error || ''}`)
  if (g.result) {
    rec('写作结果包含 references 数组', Array.isArray(g.result.references), JSON.stringify(g.result.references || null))
    rec('写作 references 结构合法（来源/摘要/无磁盘路径）', validRefs(g.result.references), JSON.stringify(g.result.references))
    rec('写作 references 非空（检索到资料）', (g.result.references || []).length > 0, `len=${(g.result.references || []).length}`)
  }

  // 4. AI 教练 -> references
  const chat = await req('/coach/chat', {
    method: 'POST', token,
    body: { messages: [{ role: 'user', content: '四级作文怎么开头才能提分？评分标准是什么？' }] },
  })
  rec('AI 教练对话成功', chat.ok && typeof chat.data?.reply === 'string', `status=${chat.status}`)
  rec('教练结果包含 references 数组', Array.isArray(chat.data?.references), JSON.stringify(chat.data?.references || null))
  rec('教练 references 结构合法', validRefs(chat.data?.references), JSON.stringify(chat.data?.references))

  // 5. 历史透传
  const wh = await req('/practice/writing/history?limit=3', { token })
  rec('写作历史返回 references 字段', wh.ok && wh.data.items?.every((x) => 'references' in x), `status=${wh.status}`)
  const ch = await req('/coach/history', { token })
  rec('教练历史返回 references 字段', ch.ok && ch.data.items?.every((x) => 'references' in x), `status=${ch.status}`)

  finish()
}

function finish() {
  const failed = results.filter((r) => !r.ok)
  console.log(`\n[test-rag-api] ${results.length - failed.length}/${results.length} passed`)
  if (failed.length) { console.error('[test-rag-api] FAILED:', JSON.stringify(failed, null, 2)); process.exit(1) }
  console.log('[test-rag-api] ALL PASSED')
}

main().catch((e) => { console.error('[test-rag-api] fatal:', e); process.exit(1) })
