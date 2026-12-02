// Web 旧评分 → 移动 revision/changes 一致性回归
// 用法：MOBILE_BASE=https://eng.ynova.xyz node scripts/web-review-sync-test.mjs
const B = process.env.MOBILE_BASE || 'http://localhost:4000'
async function j(p, o = {}) {
  const h = {}; if (o.body) h['Content-Type'] = 'application/json'; if (o.token) h.Authorization = 'Bearer ' + o.token
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined })
  let d = null; try { d = await r.json() } catch {}
  return { status: r.status, json: d }
}
const web = await j('/api/auth/login', { method: 'POST', body: { email: 'demo@bft.com', password: 'demo123456' } })
const wt = web.json.accessToken
const cid = crypto.randomUUID()
const mob = await j('/api/mobile/v1/auth/login', { method: 'POST', body: { email: 'demo@bft.com', password: 'demo123456', clientId: cid, platform: 'android' } })
const mt = mob.json.accessToken
const before = await j('/api/mobile/v1/sync/state?clientId=' + cid, { token: mt })
const word = 'cet6-0011'
const wr = await j('/api/vocab/' + word + '/review', { method: 'POST', token: wt, body: { rating: 1 } })
const after = await j('/api/mobile/v1/sync/state?clientId=' + cid, { token: mt })
const ch = await j('/api/mobile/v1/sync/changes', { token: mt })
const found = (ch.json.changes || []).some((c) => (c.upserts || []).some((u) => u.wordId === word))
console.log(JSON.stringify({ webReview: wr.status, revBefore: before.json.serverRevision, revAfter: after.json.serverRevision, revDelta: Number(after.json.serverRevision) - Number(before.json.serverRevision), changeFound: found, changeRevisions: ch.json.changes?.map((c) => c.revision) }, null, 2))
