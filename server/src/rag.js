// RAG 检索层
// 职责：query -> embedding -> pgvector 余弦检索 -> 结构化引用
// 关键约束（来自可行性评估）：
//  - 使用独立异步 pg.Pool，绝不复用 db.js 的同步门面，避免阻塞主线程。
//  - 任何失败（未装 pgvector / 无表 / 模型缺失 / 超时）都降级为返回空数组，不影响原 AI 功能。
//  - 相似度阈值过滤：不相关问题不硬凑结果；topK 不等于都相关。
import { Pool } from 'pg'
import config from './config.js'
import { embed, embeddingStatus } from './embedding.js'

const RAG_ENABLED = String(process.env.RAG_ENABLED ?? 'true') !== 'false'
const RAG_TABLE = (process.env.RAG_TABLE || 'rag_chunks').replace(/[^A-Za-z0-9_]/g, '')
const DEFAULT_TOPK = Number(process.env.RAG_TOPK || 4)
const DEFAULT_MIN_SCORE = Number(process.env.RAG_MIN_SCORE || 0.55)
const QUERY_TIMEOUT_MS = Number(process.env.RAG_TIMEOUT_MS || 8000)

let pool = null
function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: config.databaseUrl,
      max: 2,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    })
    // 防止空闲连接错误冒泡为未捕获异常
    pool.on('error', (e) => console.warn('[rag] pg pool error:', e.message))
  }
  return pool
}

export function ragEnabled() {
  return RAG_ENABLED
}

function toVectorLiteral(arr) {
  return '[' + arr.map((x) => (Number.isFinite(x) ? x : 0)).join(',') + ']'
}

function clampInt(v, def, min, max) {
  const n = Number(v)
  if (!Number.isFinite(n)) return def
  return Math.min(max, Math.max(min, Math.floor(n)))
}

/**
 * 检索相关资料片段。
 * @param {string} query 查询文本
 * @param {{topK?:number, minScore?:number, exam?:string|null}} opts
 * @returns {Promise<Array<{id:number, sourceFile:string, chunkIndex:number, content:string, snippet:string, score:number}>>}
 */
export async function retrieve(query, opts = {}) {
  if (!RAG_ENABLED) return []
  const q = String(query == null ? '' : query).trim()
  if (q.length < 2) return []

  const topK = clampInt(opts.topK, DEFAULT_TOPK, 1, 20)
  const minScore = Number.isFinite(Number(opts.minScore)) ? Number(opts.minScore) : DEFAULT_MIN_SCORE
  const exam = opts.exam ? String(opts.exam) : null

  try {
    const emb = await embed(q)
    if (!emb) return []
    const vec = toVectorLiteral(emb)
    const sql = `
      SELECT id, source_file, chunk_index, content,
             1 - (embedding <=> $1::vector) AS score
      FROM ${RAG_TABLE}
      WHERE ($3::text IS NULL OR exam = $3)
      ORDER BY embedding <=> $1::vector
      LIMIT $2`
    const client = getPool()
    const result = await Promise.race([
      client.query(sql, [vec, topK, exam]),
      new Promise((_, reject) => setTimeout(() => reject(new Error('RAG_QUERY_TIMEOUT')), QUERY_TIMEOUT_MS)),
    ])
    return (result.rows || [])
      .map((r) => ({
        id: r.id,
        sourceFile: r.source_file,
        chunkIndex: r.chunk_index,
        content: r.content,
        snippet: makeSnippet(r.content),
        score: Math.round(Number(r.score) * 1000) / 1000,
      }))
      .filter((r) => Number.isFinite(r.score) && r.score >= minScore)
  } catch (e) {
    // 降级：任何异常都不影响主流程
    console.warn('[rag] retrieve degraded:', e.message)
    return []
  }
}

function makeSnippet(text, n = 160) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n) + '…' : t
}

/** 给 LLM prompt 用的参考区块（内容 + 来源标题）。 */
export function buildContextBlock(refs) {
  if (!refs || !refs.length) return ''
  return refs
    .map((r, i) => `[${i + 1}] 来源《${r.sourceFile}》\n${r.content}`)
    .join('\n\n')
}

/** 返回给前端的精简引用（不暴露服务器磁盘路径）。 */
export function toClientReferences(refs) {
  if (!refs || !refs.length) return []
  return refs.map((r) => ({
    sourceFile: r.sourceFile,
    snippet: r.snippet || makeSnippet(r.content),
    score: r.score,
  }))
}

/** 统计信息，供 /api/system/status 展示。 */
export async function ragStatus() {
  const base = { enabled: RAG_ENABLED, backend: 'pgvector', table: RAG_TABLE, embedding: embeddingStatus() }
  if (!RAG_ENABLED) return { ...base, chunks: 0 }
  try {
    const r = await getPool().query(`SELECT COUNT(*)::int AS c FROM ${RAG_TABLE}`)
    return { ...base, chunks: r.rows[0]?.c || 0 }
  } catch {
    return { ...base, chunks: null, available: false }
  }
}

export async function closeRagPool() {
  if (pool) {
    const p = pool
    pool = null
    await p.end().catch(() => {})
  }
}
