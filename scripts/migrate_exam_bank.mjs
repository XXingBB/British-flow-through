// 创建题库/词库结构化表（可重复执行）
// 用法: node scripts/migrate_exam_bank.mjs
import { Client } from '../server/src/pg.js'
import config from '../server/src/config.js'
import { EXAM_SCHEMA_SQL, EXAM_SCHEMA_TABLES } from '../server/src/exam_schema.js'

const client = new Client({ connectionString: config.databaseUrl })
await client.connect()
try {
  await client.query(EXAM_SCHEMA_SQL)
  const { rows } = await client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1) ORDER BY table_name",
    [EXAM_SCHEMA_TABLES]
  )
  console.log('[exam-schema] ok:', rows.map((r) => r.table_name).join(', '))
  const counts = {}
  for (const t of EXAM_SCHEMA_TABLES) {
    const r = await client.query(`SELECT COUNT(*)::int AS c FROM ${t}`)
    counts[t] = r.rows[0].c
  }
  console.log('[exam-schema] counts:', JSON.stringify(counts))
} finally {
  await client.end()
}
