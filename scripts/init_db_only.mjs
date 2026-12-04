// 仅初始化表结构（用于给测试库建表），不灌种子数据。
import { initDb } from '../server/src/db.js'
initDb()
console.log('[init-db-only] schema ready')
