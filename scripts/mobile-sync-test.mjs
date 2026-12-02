// 移动 B 层同步基线回归：MOBILE_BASE=https://eng.ynova.xyz node scripts/mobile-sync-test.mjs
const B = process.env.MOBILE_BASE || 'http://localhost:4000'
async function j(p, o = {}) {
  const h = {}; if (o.body) h['Content-Type'] = 'application/json'; if (o.token) h.Authorization = 'Bearer ' + o.token
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined })
  let d = null; try { d = await r.json() } catch {}
  return { status: r.status, json: d }
}
const cid = crypto.randomUUID()
const login = await j('/api/mobile/v1/auth/login', { method: 'POST', body: { email: 'demo@bft.com', password: 'demo123456', clientId: cid, platform: 'android' } })
const t = login.json.accessToken
const packs = await j('/api/mobile/v1/packs', { token: t })
const p = packs.json.packs.find((x) => x.exam === 'cet4')
const man = await j('/api/mobile/v1/packs/' + p.packId + '/manifest?version=' + encodeURIComponent(p.packVersion), { token: t })
const chunk = await j('/api/mobile/v1/packs/' + p.packId + '/chunks/0', { token: t })
const ids = chunk.json.items.slice(0, 2).map((x) => x.id)
const mk = (i, wordId, rating) => ({ eventId: crypto.randomUUID(), clientSeq: String(i + 1), type: 'vocab.review', wordId, rating, packId: p.packId, packVersion: p.packVersion, baseProgressVersion: '0', dependsOnEventId: null, occurredAtClaimed: new Date().toISOString() })
const events = [mk(0, ids[0], 2), mk(1, ids[1], 0)]
const push = await j('/api/mobile/v1/sync/events', { method: 'POST', token: t, body: { clientId: cid, events } })
const retry = await j('/api/mobile/v1/sync/events', { method: 'POST', token: t, body: { clientId: cid, events } })
const bad = { ...events[0], rating: 3 }
const conflict = await j('/api/mobile/v1/sync/events', { method: 'POST', token: t, body: { clientId: cid, events: [bad] } })
const gap = await j('/api/mobile/v1/sync/events', { method: 'POST', token: t, body: { clientId: cid, events: [mk(5, ids[0], 1)] } })
const state = await j('/api/mobile/v1/sync/state?clientId=' + cid, { token: t })
const ch = await j('/api/mobile/v1/sync/changes', { token: t })
const ch2 = ch.json.checkpointCursor ? await j('/api/mobile/v1/sync/changes?cursor=' + encodeURIComponent(ch.json.checkpointCursor), { token: t }) : null
console.log(JSON.stringify({
  packs: packs.json.packs.map((x) => x.packId + ':' + x.wordCount),
  manifest: { chunks: man.json.chunks?.length, words: man.json.wordCount },
  push: { status: push.status, outcomes: push.json.results?.map((x) => x.outcome), expectedSeq: push.json.expectedSeq, revision: push.json.serverRevision },
  retrySameReceipts: JSON.stringify(push.json.results) === JSON.stringify(retry.json.results),
  idempotencyConflict: { status: conflict.status, code: conflict.json.error },
  sequenceGap: { status: gap.status, code: gap.json.error },
  state: state.json,
  changes: { count: ch.json.changes?.length, hasCheckpoint: !!ch.json.checkpointCursor, afterCheckpoint: ch2?.json.changes?.length },
}, null, 2))
