// 幂等的移动端终态 schema 应用（来自 server/migrations/0002_mobile_schema.sql）。
// 目的：新库从零初始化时，initDb() 不含 mobile_* 表；启动时确保其存在。
// 注意：只应用 0002（全 IF NOT EXISTS）；0001 为一次性破坏性重置，禁止在启动时执行。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { db } from '../db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const sqlPath = path.resolve(__dirname, '../../migrations/0002_mobile_schema.sql')

export function ensureMobileSchema() {
  try {
    const sql = fs.readFileSync(sqlPath, 'utf8')
    db.exec(sql)
    return true
  } catch (e) {
    console.error('[mobile] ensureMobileSchema failed:', e.message)
    return false
  }
}
