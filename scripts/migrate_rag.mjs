// 创建/迁移 RAG 所需的 pgvector 表结构（幂等）
// 用法：node scripts/migrate_rag.mjs
// 说明：不放进 initDb()，避免未安装 pgvector 的环境启动失败（可行性评估要求）。
import config from '../server/src/config.js'
import { Pool } from '../server/src/pg.js'

const TABLE = process.env.RAG_TABLE || 'rag_chunks'
const DIM = Number(process.env.RAG_EMBED_DIM || 512)

async function main() {
  const pool = new Pool({ connectionString: config.databaseUrl })
  try {
    await pool.query('CREATE EXTENSION IF NOT EXISTS vector')
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ${TABLE} (
        id           SERIAL PRIMARY KEY,
        source_file  TEXT NOT NULL,
        doc_hash     TEXT,
        exam         TEXT,
        chunk_index  INTEGER NOT NULL,
        content      TEXT NOT NULL,
        token_count  INTEGER,
        embedding    vector(${DIM}) NOT NULL,
        created_at   TIMESTAMP DEFAULT now()
      )`)
    await pool.query(`CREATE INDEX IF NOT EXISTS ${TABLE}_source_idx ON ${TABLE}(source_file)`)
    await pool.query(`CREATE INDEX IF NOT EXISTS ${TABLE}_exam_idx ON ${TABLE}(exam)`)
    const ext = await pool.query("SELECT extversion FROM pg_extension WHERE extname='vector'")
    const cnt = await pool.query(`SELECT COUNT(*)::int AS c FROM ${TABLE}`)
    console.log(JSON.stringify({ ok: true, vectorVersion: ext.rows[0]?.extversion, table: TABLE, dim: DIM, chunks: cnt.rows[0].c }))
  } finally {
    await pool.end()
  }
}

main().catch((e) => {
  console.error('[migrate_rag] failed:', e.message)
  process.exit(1)
})
