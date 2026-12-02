// 移动认证 A 层接口回归：可在本地或线上执行
// 用法：MOBILE_BASE=https://eng.ynova.xyz node scripts/mobile-auth-test.mjs
const B = process.env.MOBILE_BASE || 'http://localhost:4000'
async function j(p, o = {}) {
  const h = {}; if (o.body) h['Content-Type'] = 'application/json'; if (o.token) h.Authorization = 'Bearer ' + o.token
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined })
  let d = null; try { d = await r.json() } catch {}
  return { status: r.status, json: d }
}
const cid = crypto.randomUUID()
const cap = await j('/api/mobile/v1/capabilities')
const login = await j('/api/mobile/v1/auth/login', { method: 'POST', body: { email: 'demo@bft.com', password: 'demo123456', clientId: cid, platform: 'android' } })
const l = login.json
const op1 = crypto.randomUUID()
const r1 = await j('/api/mobile/v1/auth/refresh', { method: 'POST', token: l.refreshToken, body: { operationId: op1, clientId: cid } })
const r2 = await j('/api/mobile/v1/auth/refresh', { method: 'POST', token: l.refreshToken, body: { operationId: op1, clientId: cid } })
const cl = await j('/api/mobile/v1/clients', { method: 'POST', token: r1.json.accessToken, body: { clientId: cid } })
const logout = await j('/api/mobile/v1/auth/logout', { method: 'POST', token: r1.json.refreshToken })
const r3 = await j('/api/mobile/v1/auth/refresh', { method: 'POST', token: r1.json.refreshToken, body: { operationId: crypto.randomUUID(), clientId: cid } })
console.log(JSON.stringify({
  capabilities: cap.status === 200 ? { protocol: cap.json.protocolVersion, mobileSync: cap.json.mobileSync } : cap.status,
  login: { status: login.status, access: !!l?.accessToken, refresh: !!l?.refreshToken, expectedSeq: l?.expectedClientSeq },
  refreshReplay: { first: r1.status, second: r2.status, sameAccess: r1.json?.accessToken === r2.json?.accessToken, sameRefresh: r1.json?.refreshToken === r2.json?.refreshToken },
  clients: cl.status === 200 ? cl.json : cl,
  logout: logout.status,
  refreshAfterLogout: { status: r3.status, code: r3.json?.code },
}, null, 2))
