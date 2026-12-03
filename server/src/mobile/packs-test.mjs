// FR-005 词包验证：list / manifest / chunk 一致性 + HTTP 200/304
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { createApp } from '../app.js'
import { db } from '../db.js'
import { createSyncRpc } from './sync-client.mjs'

let pass = 0, fail = 0
const ok = (n, c, x) => { if (c) { pass++; console.log('PASS ' + n) } else { fail++; console.log('FAIL ' + n + (x ? ' :: ' + JSON.stringify(x) : '')) } }
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')

const rpc = createSyncRpc()
const app = createApp()
const server = app.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}`
  const email = `m0pack+${Date.now()}@example.com`
  const info = db.prepare('INSERT INTO users (email,password_hash,nickname,email_verified) VALUES (?,?,?,1)').run(email, bcrypt.hashSync('secret123', 8), 'm0pack')
  const userId = info.lastInsertRowid
  const clientId = crypto.randomUUID()
  try {
    const list = await rpc.call('listPacks', { exam: 'cet4', kind: 'word' })
    const pack = list.packs.find(p => p.packId === 'cet4-core')
    ok('listPacks has cet4-core + manifestPath', !!pack && pack.manifestPath === '/api/mobile/v1/packs/cet4-core/manifest', list.packs.map(p => p.packId))
    ok('catalogEpoch present', !!list.catalogEpoch)

    const man = await rpc.call('packManifest', { packId: 'cet4-core', version: pack.packVersion })
    ok('manifest wordCount matches list', man.wordCount === pack.wordCount, { man: man.wordCount, list: pack.wordCount })
    ok('manifest totalBytes matches list', man.totalBytes === pack.totalBytes, { man: man.totalBytes, list: pack.totalBytes })
    const sumWords = man.chunks.reduce((a, c) => a + c.wordCount, 0)
    const sumBytes = man.chunks.reduce((a, c) => a + c.bytes, 0)
    ok('chunks cover all words', sumWords === man.wordCount, { sumWords, wc: man.wordCount })
    ok('chunk bytes sum == totalBytes', sumBytes === man.totalBytes, { sumBytes, tb: man.totalBytes })

    const c0 = await rpc.call('packChunk', { packId: 'cet4-core', chunkId: '0', version: pack.packVersion })
    const items = JSON.parse(c0.json)
    ok('chunk0 item count == manifest.chunk[0].wordCount', items.length === man.chunks[0].wordCount, { got: items.length, exp: man.chunks[0].wordCount })
    ok('chunk0 sha256 == manifest sha256', sha256(c0.json) === man.chunks[0].sha256)
    ok('chunk0 item has stable id + word + fields', !!items[0].id && typeof items[0].word === 'string' && Array.isArray(items[0].tags))

    let vErr = null
    try { await rpc.call('packManifest', { packId: 'cet4-core', version: 'sha256:WRONG' }) } catch (e) { vErr = e }
    ok('wrong version => PACK_NOT_FOUND(404)', vErr && vErr.code === 'PACK_NOT_FOUND' && vErr.status === 404, vErr && { code: vErr.code, status: vErr.status })

    // HTTP
    const login = await fetch(base + '/api/mobile/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', clientId, platform: 'android' }) })
    const lj = await login.json()
    const auth = { Authorization: 'Bearer ' + lj.accessToken }
    const hl = await fetch(base + '/api/mobile/v1/packs?exam=cet4', { headers: auth })
    const hlj = await hl.json()
    ok('HTTP GET /packs 200 with cet4-core', hl.status === 200 && hlj.packs.some(p => p.packId === 'cet4-core'), hl.status)

    const hc = await fetch(base + `/api/mobile/v1/packs/cet4-core/chunks/0?version=${encodeURIComponent(pack.packVersion)}`, { headers: auth })
    const etag = hc.headers.get('etag')
    const bodyText = await hc.text()
    const bodyItems = JSON.parse(bodyText)
    ok('HTTP chunk 200 + items + ETag', hc.status === 200 && bodyItems.length === man.chunks[0].wordCount && !!etag, { status: hc.status, n: bodyItems.length, etag: !!etag })
    ok('HTTP chunk ETag matches chunk sha256 prefix', etag === '"' + man.chunks[0].sha256.slice(0, 32) + '"', { etag })

    const hc2 = await fetch(base + `/api/mobile/v1/packs/cet4-core/chunks/0?version=${encodeURIComponent(pack.packVersion)}`, { headers: { ...auth, 'If-None-Match': etag } })
    ok('HTTP chunk If-None-Match => 304', hc2.status === 304, hc2.status)
  } catch (e) {
    fail++; console.log('EXCEPTION ' + (e && (e.stack || e.message)))
  } finally {
    try {
      db.prepare('DELETE FROM mobile_refresh_operations WHERE session_id IN (SELECT id FROM mobile_sessions WHERE user_id=?)').run(userId)
      db.prepare('DELETE FROM mobile_sessions WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM mobile_clients WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM user_points WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM point_logs WHERE user_id=?').run(userId)
      db.prepare('DELETE FROM users WHERE id=?').run(userId)
    } catch (e) { console.log('cleanup warn: ' + e.message) }
    console.log('\nPACKS RESULT pass=' + pass + ' fail=' + fail)
    server.close(() => process.exit(fail ? 1 : 0))
    setTimeout(() => process.exit(fail ? 1 : 0), 1500)
  }
})
