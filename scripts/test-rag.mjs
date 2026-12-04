// RAG 模块级测试（不依赖 HTTP 服务）
// 覆盖：embedding 维度/归一化/确定性、建表与索引存在、相关检索、不相关检索、空查询降级、引用裁剪。
// 用法：node scripts/test-rag.mjs
import assert from 'node:assert/strict'
import { Pool } from '../server/src/pg.js'
import config from '../server/src/config.js'
import { embed, EMBED_DIM, embeddingStatus } from '../server/src/embedding.js'
import { retrieve, ragStatus, toClientReferences } from '../server/src/rag.js'

const results = []
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { results.push({ name, ok: true }); console.log(`  ✓ ${name}`) })
    .catch((e) => { results.push({ name, ok: false, error: e.message }); console.error(`  ✗ ${name}: ${e.message}`) })
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1)
}

async function main() {
  console.log('[test-rag] start, embedding=', JSON.stringify(embeddingStatus()))

  await check('embedding 维度为 512 且数值有限', async () => {
    const v = await embed('英语写作评分标准与提分要点')
    assert.equal(v.length, EMBED_DIM)
    assert.ok(v.every((x) => Number.isFinite(x)))
  })

  await check('embedding 已归一化（L2 范数≈1）', async () => {
    const v = await embed('中译英写作技巧')
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0))
    assert.ok(Math.abs(norm - 1) < 0.01, `norm=${norm}`)
  })

  await check('embedding 确定性与余弦相似度≈1', async () => {
    const a = await embed('语法：主谓一致与时态')
    const b = await embed('语法：主谓一致与时态')
    assert.ok(cosine(a, b) > 0.999)
  })

  const pool = new Pool({ connectionString: config.databaseUrl })
  try {
    await check('rag_chunks 表存在且已建索引', async () => {
      const t = await pool.query("SELECT to_regclass('public.rag_chunks') AS t")
      assert.ok(t.rows[0].t, 'rag_chunks 表不存在，请先运行 migrate + build_rag_index')
      const c = await pool.query('SELECT COUNT(*)::int AS c FROM rag_chunks')
      assert.ok(c.rows[0].c > 0, '索引为空，请先运行 build_rag_index')
    })

    await check('相关查询能检索到评分标准资料', async () => {
      const refs = await retrieve('四六级写作评分标准和提分要点是什么', { topK: 4 })
      assert.ok(refs.length > 0, '未检索到结果')
      assert.ok(refs[0].score > 0.3, `top score 过低: ${refs[0].score}`)
      const files = refs.map((r) => r.sourceFile)
      assert.ok(files.some((f) => /rubric|writing|essay/i.test(f)), `来源不含写作资料: ${files}`)
    })

    await check('不相关查询不硬凑结果（返回空或全部低于阈值）', async () => {
      const refs = await retrieve('量子色动力学中的渐近自由与胶子禁闭 xyzzy', { topK: 4 })
      assert.ok(refs.every((r) => r.score >= 0.32), '返回了低于阈值的噪声')
      // 允许为空；若非空，分数也不应异常高
      if (refs.length) assert.ok(refs[0].score < 0.6, `无关查询相关度过高: ${refs[0].score}`)
    })

    await check('空查询直接返回空数组', async () => {
      assert.deepEqual(await retrieve(''), [])
      assert.deepEqual(await retrieve('  '), [])
    })

    await check('toClientReferences 不含全文且保留来源与摘要', async () => {
      const refs = await retrieve('写作 范文 结构', { topK: 2 })
      const client = toClientReferences(refs)
      assert.ok(Array.isArray(client))
      for (const r of client) {
        assert.ok(typeof r.sourceFile === 'string' && r.sourceFile.length > 0)
        assert.ok(typeof r.snippet === 'string')
        assert.ok(!('content' in r), '客户端引用不应包含完整 content')
        assert.ok(!r.sourceFile.includes(':\\') && !r.sourceFile.includes('/'), '不应暴露磁盘路径')
      }
    })

    await check('ragStatus 返回可用状态与块数', async () => {
      const s = await ragStatus()
      assert.equal(s.backend, 'pgvector')
      assert.ok(s.chunks > 0)
    })
  } finally {
    await pool.end()
  }

  const failed = results.filter((r) => !r.ok)
  console.log(`\n[test-rag] ${results.length - failed.length}/${results.length} passed`)
  if (failed.length) { console.error('[test-rag] FAILED:', JSON.stringify(failed, null, 2)); process.exit(1) }
  console.log('[test-rag] ALL PASSED')
}

main().catch((e) => { console.error('[test-rag] fatal:', e); process.exit(1) })
