import crypto from 'node:crypto'
import { db } from './db.js'
import { upgradeMembership } from './rewards.js'
import { todayStr } from './srs.js'

export const PRODUCTS = [
  { id: 'points_week', name: '周套餐 · 150 积分', priceCents: 500, type: 'points', points: 150, desc: '约覆盖 1 周正常使用（轻中度）' },
  { id: 'points_month', name: '月套餐 · 500 积分', priceCents: 1500, type: 'points', points: 500, desc: '推荐 · 覆盖正常月消耗约 450 积分' },
  { id: 'points_quarter', name: '季度套餐 · 1600 积分', priceCents: 4000, type: 'points', points: 1600, desc: '覆盖约 3 个月，含约 15% 余量' },
]

function wx() {
  return {
    appid: process.env.WXPAY_APPID || '', mchid: process.env.WXPAY_MCHID || '', serial: process.env.WXPAY_SERIAL || '',
    apiV3: process.env.WXPAY_APIV3_KEY || '', privateKey: (process.env.WXPAY_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    notifyUrl: process.env.WXPAY_NOTIFY_URL || '',
  }
}
function ali() {
  return {
    appid: process.env.ALIPAY_APPID || '', privateKey: (process.env.ALIPAY_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    publicKey: (process.env.ALIPAY_PUBLIC_KEY || '').replace(/\\n/g, '\n'),
    gateway: process.env.ALIPAY_GATEWAY || 'https://openapi.alipay.com/gateway.do',
    notifyUrl: process.env.ALIPAY_NOTIFY_URL || '', returnUrl: process.env.ALIPAY_RETURN_URL || '',
  }
}

export function providerStatus() {
  const w = wx(); const a = ali()
  return { wechat: !!(w.appid && w.mchid && w.privateKey), alipay: !!(a.appid && a.privateKey) }
}

function signRSA(msg, key) { return crypto.createSign('RSA-SHA256').update(msg, 'utf8').sign(key, 'base64') }

async function wechatNative(id, p) {
  const c = wx(); const urlPath = '/v3/pay/transactions/native'
  const body = JSON.stringify({ appid: c.appid, mchid: c.mchid, description: p.name, out_trade_no: id, notify_url: c.notifyUrl, amount: { total: p.priceCents, currency: 'CNY' } })
  const ts = Math.floor(Date.now() / 1000); const nonce = crypto.randomBytes(16).toString('hex')
  const signature = signRSA(`POST\n${urlPath}\n${ts}\n${nonce}\n${body}\n`, c.privateKey)
  const auth = `WECHATPAY2-SHA256-RSA2048 mchid="${c.mchid}",nonce_str="${nonce}",signature="${signature}",timestamp="${ts}",serial_no="${c.serial}"`
  const r = await fetch('https://api.mch.weixin.qq.com' + urlPath, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: auth }, body })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.message || '微信下单失败')
  return j
}

function alipayPage(id, p) {
  const c = ali()
  const params = {
    app_id: c.appid, method: 'alipay.trade.page.pay', format: 'JSON', charset: 'utf-8', sign_type: 'RSA2',
    timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '), version: '1.0',
    notify_url: c.notifyUrl, return_url: c.returnUrl,
    biz_content: JSON.stringify({ out_trade_no: id, total_amount: (p.priceCents / 100).toFixed(2), subject: p.name, product_code: 'FAST_INSTANT_TRADE_PAY' }),
  }
  const str = Object.keys(params).filter((k) => params[k] !== '' && params[k] != null).sort().map((k) => `${k}=${params[k]}`).join('&')
  const sign = signRSA(str, c.privateKey)
  const q = new URLSearchParams({ ...params, sign })
  return c.gateway + '?' + q.toString()
}

export async function createOrder(userId, productId, provider) {
  const p = PRODUCTS.find((x) => x.id === productId)
  if (!p) { const e = new Error('商品不存在'); e.status = 400; throw e }
  if (!['wechat', 'alipay'].includes(provider)) { const e = new Error('不支持的支付方式'); e.status = 400; throw e }
  const id = 'ord' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex')
  db.prepare(`INSERT INTO orders (id, user_id, product_id, product_name, amount_cents, type, days, points, provider, status) VALUES (?,?,?,?,?,?,?,?,?,'pending')`)
    .run(id, userId, p.id, p.name, p.priceCents, p.type, p.days || null, p.points || null, provider)
  const st = providerStatus()
  let pay
  try {
    if (provider === 'wechat' && st.wechat) { const r = await wechatNative(id, p); pay = { mode: 'wechat_native', codeUrl: r.code_url } }
    else if (provider === 'alipay' && st.alipay) { pay = { mode: 'alipay_page', payUrl: alipayPage(id, p) } }
    else { pay = { mode: 'mock', mock: true } }
  } catch (e) {
    db.prepare("UPDATE orders SET status='failed' WHERE id=?").run(id)
    const err = new Error('创建支付失败：' + (e.message || e)); err.status = 502; throw err
  }
  return { order: getOrder(id, userId), pay, product: p }
}

export function getOrder(id, userId) {
  const o = db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(id, userId)
  if (!o) return null
  return { id: o.id, productId: o.product_id, productName: o.product_name, amountCents: Number(o.amount_cents), type: o.type, days: o.days, points: o.points, provider: o.provider, status: o.status, transactionId: o.transaction_id, createdAt: o.created_at, paidAt: o.paid_at }
}

export function markPaid(outTradeNo, txnId, provider, raw) {
  return db.transaction(() => {
  const o = db.prepare('SELECT * FROM orders WHERE id=? FOR UPDATE').get(outTradeNo)
  if (!o) return { ok: false, error: '订单不存在' }
  if (o.provider !== provider) return { ok: false, error: '支付渠道不匹配' }
  if (o.status === 'paid') return { ok: true, already: true }
  if (o.status !== 'pending') return { ok: false, error: '订单状态不可支付' }
  db.prepare("UPDATE orders SET status='paid', transaction_id=?, paid_at=to_char(now(),'YYYY-MM-DD HH24:MI:SS'), raw_json=? WHERE id=?")
    .run(txnId || '', JSON.stringify(raw || {}).slice(0, 4000), outTradeNo)
  if (o.type === 'member' && o.days) upgradeMembership(o.user_id, Number(o.days))
  else if (o.type === 'points' && o.points) {
    const pts = Number(o.points)
    db.prepare('INSERT INTO user_points (user_id, balance, total_earned) VALUES (?,?,?) ON CONFLICT (user_id) DO UPDATE SET balance = user_points.balance + EXCLUDED.balance, total_earned = user_points.total_earned + EXCLUDED.total_earned').run(o.user_id, pts, pts)
    db.prepare('INSERT INTO point_logs (user_id, action, points, note, date) VALUES (?,?,?,?,?)').run(o.user_id, 'purchase', pts, '购买积分包', todayStr())
  }
  return { ok: true, order: o }
  })
}

export function handleWechatNotify(body) {
  const c = wx()
  try {
    const res = body.resource || {}
    if (!c.apiV3) return { ok: false, error: '未配置 APIv3 Key' }
    const data = Buffer.from(res.ciphertext || '', 'base64')
    const tag = data.subarray(data.length - 16); const enc = data.subarray(0, data.length - 16)
    const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(c.apiV3), res.nonce)
    d.setAuthTag(tag); if (res.associated_data) d.setAAD(Buffer.from(res.associated_data))
    const txt = Buffer.concat([d.update(enc), d.final()]).toString('utf8')
    const obj = JSON.parse(txt)
    if (obj.trade_state === 'SUCCESS') return markPaid(obj.out_trade_no, obj.transaction_id, 'wechat', obj)
    return { ok: true, ignored: true }
  } catch (e) { return { ok: false, error: e.message } }
}

export function handleAlipayNotify(params) {
  const c = ali()
  const sign = params.sign
  if (!sign || !c.publicKey) return { ok: false, error: '缺少签名或公钥' }
  const p = { ...params }; delete p.sign; delete p.sign_type
  const str = Object.keys(p).filter((k) => p[k] !== '' && p[k] != null).sort().map((k) => `${k}=${p[k]}`).join('&')
  let ok = false
  try { ok = crypto.createVerify('RSA-SHA256').update(str, 'utf8').verify(c.publicKey, sign, 'base64') } catch { ok = false }
  if (!ok) return { ok: false, error: '签名校验失败' }
  if (!['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(params.trade_status)) return { ok: true, ignored: true }
  return markPaid(params.out_trade_no, params.trade_no, 'alipay', params)
}
