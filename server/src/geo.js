// IP 采集与地区解析（本地缓存 + 可选 ip-api 查询）
const cache = new Map()

export function ipOf(req) {
  const xf = req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])
  let ip = (xf ? String(xf).split(',')[0] : (req.socket && req.socket.remoteAddress) || '').trim()
  ip = ip.replace(/^::ffff:/, '')
  if (ip === '::1') ip = '127.0.0.1'
  return ip || 'unknown'
}

function isPrivate(ip) {
  return /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fc|fd|localhost)/i.test(ip)
}

export async function regionOf(ip) {
  if (!ip || ip === 'unknown') return { country: '未知', region: '未知' }
  if (isPrivate(ip)) return { country: '本机/内网', region: '本机/内网' }
  if (cache.has(ip)) return cache.get(ip)
  try {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 1500)
    const r = await fetch('http://ip-api.com/json/' + encodeURIComponent(ip) + '?fields=country,regionName,city&lang=zh-CN', { signal: ctrl.signal })
    clearTimeout(timer)
    const j = await r.json()
    const v = { country: j.country || '未知', region: j.regionName ? (j.regionName + (j.city ? ' ' + j.city : '')) : '未知' }
    cache.set(ip, v); return v
  } catch {
    const v = { country: '未知', region: '未知' }
    cache.set(ip, v); return v
  }
}
