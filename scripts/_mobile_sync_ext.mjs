const B = process.env.MOBILE_BASE || 'http://localhost:4000'
async function j(p, o = {}) {
  const h = {}; if (o.body) h['Content-Type'] = 'application/json'; if (o.token) h.Authorization = 'Bearer ' + o.token
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined })
  let d = null; try { d = await r.json() } catch {}
  return { status: r.status, json: d }
}
await new Promise(r => setTimeout(r, 5000))
const cidA = crypto.randomUUID(), cidB = crypto.randomUUID()
const a = await j('/api/mobile/v1/auth/login', { method: 'POST', body: { email: 'demo@bft.com', password: 'demo123456', clientId: cidA, platform: 'android' } })
const b = await j('/api/mobile/v1/auth/login', { method: 'POST', body: { email: 'demo@bft.com', password: 'demo123456', clientId: cidB, platform: 'ios' } })
const tA = a.json.accessToken, tB = b.json.accessToken
const packs = await j('/api/mobile/v1/packs', { token: tA })
const p = packs.json.packs.find((x) => x.exam === 'cet6')
const chunk = await j('/api/mobile/v1/packs/' + p.packId + '/chunks/0', { token: tA })
const word = chunk.json.items[10].id
const mk = (i, wordId, rating) => ({ eventId: crypto.randomUUID(), clientSeq: String(i), type: 'vocab.review', wordId, rating, packId: p.packId, packVersion: p.packVersion, baseProgressVersion: '0', dependsOnEventId: null, occurredAtClaimed: new Date().toISOString() })
const eA = await j('/api/mobile/v1/sync/events', { method: 'POST', token: tA, body: { clientId: cidA, events: [mk(1, word, 2)] } })
const eB = await j('/api/mobile/v1/sync/events', { method: 'POST', token: tB, body: { clientId: cidB, events: [mk(1, word, 1)] } })
const snap = await j('/api/mobile/v1/sync/snapshots', { method: 'POST', token: tA, body: {} })
const page = snap.json.snapshotId ? await j('/api/mobile/v1/sync/snapshots/' + snap.json.snapshotId, { token: tA }) : null
const chk = page?.json?.checkpointCursor ? await j('/api/mobile/v1/sync/changes?cursor=' + encodeURIComponent(page.json.checkpointCursor), { token: tA }) : null
console.log(JSON.stringify({
  word,
  clientA: { status: eA.status, outcome: eA.json.results?.[0]?.outcome, seq: eA.json.expectedSeq },
  clientBConflict: { status: eB.status, outcome: eB.json.results?.[0]?.outcome },
  snapshot: { status: snap.status, id: !!snap.json.snapshotId, rowCount: snap.json.rowCount, atRevision: snap.json.atRevision },
  snapshotPage: page ? { status: page.status, items: page.json.items?.length, complete: page.json.complete, hasCheckpoint: !!page.json.checkpointCursor } : null,
  changesAfterCheckpoint: chk?.json?.changes?.length,
}, null, 2))
