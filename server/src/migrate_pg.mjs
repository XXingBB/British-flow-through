// 将现有 SQLite 数据迁移到 PostgreSQL（建表 + 全量拷贝 + 重置序列）
// 用法: node server/src/migrate_pg.mjs [sqlitePath]
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import config from './config.js'
import { initDb } from './db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const sqlitePath = process.argv[2] || path.resolve(__dirname, '../../data/app.db')
console.log('[migrate] sqlite =', sqlitePath, ' -> pg =', config.databaseUrl.replace(/:\/\/[^@]*@/, '://***@'))

initDb() // 在 PG 中建表

const sq = new DatabaseSync(sqlitePath)
const client = new pg.Client({ connectionString: config.databaseUrl })
await client.connect()

const tables = sq.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name)
let grand = 0
for (const t of tables) {
  const cols = sq.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name)
  const rows = sq.prepare(`SELECT * FROM ${t}`).all()
  if (!rows.length) { console.log(`  ${t}: 0`); continue }
  const chunk = 400
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk)
    const values = []
    const ph = []
    part.forEach((row, ri) => {
      const ps = []
      cols.forEach((c, ci) => {
        let v = row[c]
        if (v === undefined) v = null
        if (typeof v === 'bigint') v = Number(v)
        values.push(v)
        ps.push('$' + (ri * cols.length + ci + 1))
      })
      ph.push('(' + ps.join(',') + ')')
    })
    const colList = cols.map((c) => `"${c}"`).join(',')
    const sql = `INSERT INTO ${t} (${colList}) VALUES ${ph.join(',')} ON CONFLICT DO NOTHING`
    await client.query(sql, values)
  }
  if (cols.includes('id')) {
    try { await client.query(`SELECT setval(pg_get_serial_sequence('${t}','id'), COALESCE((SELECT MAX(id) FROM ${t}), 1))`) } catch (e) {}
  }
  grand += rows.length
  console.log(`  ${t}: ${rows.length}`)
}
await client.end()
sq.close()
console.log('[migrate] done, rows =', grand)
process.exit(0)
