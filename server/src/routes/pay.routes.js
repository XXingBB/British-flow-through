import express from 'express'
import { requireAuth } from '../auth.js'
import { PRODUCTS, providerStatus, createOrder, getOrder, markPaid, handleWechatNotify, handleAlipayNotify } from '../payments.js'

const router = express.Router()

router.get('/payments/products', (req, res) => {
  const st = providerStatus()
  res.json({ products: PRODUCTS, providers: st, mock: !st.wechat || !st.alipay })
})

router.post('/payments/orders', requireAuth, async (req, res) => {
  try {
    const { productId, provider } = req.body || {}
    const r = await createOrder(req.user.id, productId, provider)
    res.json(r)
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

router.get('/payments/orders/:id', requireAuth, (req, res) => {
  const o = getOrder(req.params.id, req.user.id)
  if (!o) return res.status(404).json({ error: '订单不存在' })
  res.json({ order: o })
})

// 沙箱：仅在对应渠道未配置商户号时可用
router.post('/payments/mock-pay', requireAuth, (req, res) => {
  const o = getOrder(req.body?.orderId, req.user.id)
  if (!o) return res.status(404).json({ error: '订单不存在' })
  if (providerStatus()[o.provider]) return res.status(400).json({ error: '真实支付已配置，禁用模拟支付' })
  const r = markPaid(o.id, 'MOCK' + Date.now(), o.provider, { mock: true })
  if (!r.ok) return res.status(400).json(r)
  res.json({ ok: true, order: getOrder(o.id, req.user.id) })
})

// 微信支付回调（V3，解密 resource）
router.post('/payments/notify/wechat', (req, res) => {
  const r = handleWechatNotify(req.body || {})
  if (r.ok || r.ignored) return res.json({ code: 'SUCCESS', message: '成功' })
  res.status(400).json({ code: 'FAIL', message: r.error || '失败' })
})

// 支付宝回调（异步通知，需返回 success 纯文本）
router.post('/payments/notify/alipay', (req, res) => {
  const r = handleAlipayNotify(req.body || {})
  res.type('text').send(r.ok || r.ignored ? 'success' : 'fail')
})

// 支付宝同步跳回
router.get('/payments/return/alipay', (req, res) => {
  res.redirect('/rewards?paid=1')
})

export default router
