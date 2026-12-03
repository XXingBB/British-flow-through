// 新库首装验证：对空的临时库执行 initDb + ensureMobileSchema，确认 mobile_* 表与列生成。
// 用法: M0_TEST_DB_URL=... node src/mobile/_freshdb.mjs
const url = process.env.M0_TEST_DB_URL
if (!url) { console.log('NO_URL'); process.exit(2) }
process.env.DATABASE_URL = url
const { initDb, db } = await import('../db.js')
const { ensureMobileSchema } = await import('./schema.mjs')
initDb()
const okSchema = ensureMobileSchema()
const tables = db.prepare("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'mobile%' ORDER BY table_name").all().map(r => r.table_name)
const cols = db.prepare("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='mobile_sessions' ORDER BY ordinal_position").all().map(r => r.column_name)
const uwp = db.prepare("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='user_word_progress'").all().map(r => r.column_name)
console.log('OK=' + okSchema)
console.log('MOBILE_TABLES=' + JSON.stringify(tables))
console.log('SESSION_COLS=' + JSON.stringify(cols))
console.log('UWP_HAS_PV=' + uwp.includes('progress_version') + ' LAEI=' + uwp.includes('last_applied_event_id'))
const expect = ['mobile_catalog_state','mobile_catalog_word_ids','mobile_sync_heads','mobile_clients','mobile_review_events','mobile_vocab_changes','mobile_sessions','mobile_refresh_operations','mobile_snapshots','mobile_snapshot_rows']
const missing = expect.filter(t => !tables.includes(t))
console.log('MISSING=' + JSON.stringify(missing))
process.exit(okSchema && missing.length === 0 ? 0 : 1)
