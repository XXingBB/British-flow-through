import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { Icon, Spinner, toast } from '../components/ui'
import { isNative, webOrigin } from '../platform/runtime'
import Dialog from '../components/Dialog'

const ESTIMATE = [
  ['写作 AI 批改', '10 积分/次', '约 8 次/月', 80],
  ['英译汉批改', '10 积分/次', '约 8 次/月', 80],
  ['词连句批改', '3 积分/次', '约 30 次/月', 90],
  ['口语反馈', '8 积分/次', '约 8 次/月', 64],
  ['AI-BFT 对话', '2 积分/条', '约 60 条/月', 120],
  ['学习规划', '5 积分/次', '约 4 次/月', 20],
]
const TOTAL = ESTIMATE.reduce((a, b) => a + (b[3] as number), 0)

export default function Rewards() {
  const [sum, setSum] = useState<any>(null)
  const [invite, setInvite] = useState<any>(null)
  const [payProducts, setPayProducts] = useState<any[]>([])
  const [payProviders, setPayProviders] = useState<any>(null)
  const [payProvider, setPayProvider] = useState<'wechat' | 'alipay'>('wechat')
  const [payOrder, setPayOrder] = useState<any>(null)
  const [payBusy, setPayBusy] = useState<string | null>(null)
  const [payModal, setPayModal] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [paying, setPaying] = useState(false)
  const orderVersion = useRef(0)
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const buyLock = useRef(false)
  const paymentLock = useRef(false)
  const mounted = useRef(true)

  function stopPolling() {
    ++orderVersion.current
    if (pollTimer.current) clearTimeout(pollTimer.current)
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }
  function closePayment() { stopPolling(); setPayModal(false) }

  async function load() {
    setError('')
    try {
      const [d, inv, pp] = await Promise.all([api.get('/rewards/summary'), api.get('/rewards/invite'), api.get('/payments/products')])
      if (!mounted.current) return
      setSum(d); setInvite(inv); setPayProducts(pp.products || []); setPayProviders(pp.providers || {})
    } catch (e: any) { if (mounted.current) setError(e.message || '积分信息加载失败') }
    finally { if (mounted.current) setLoading(false) }
  }
  useEffect(() => { mounted.current = true; load(); return () => { mounted.current = false; stopPolling() } }, [])

  async function copy(text: string, label: string) {
    try { await navigator.clipboard.writeText(text); toast(label + '已复制') } catch { toast('复制失败，请手动复制', 'err') }
  }
  async function buy(prod: any) {
    if (buyLock.current) return
    buyLock.current = true
    stopPolling()
    const version = orderVersion.current
    setPayBusy(prod.id)
    try { const d = await api.post('/payments/orders', { productId: prod.id, provider: payProvider }); if (version !== orderVersion.current || !mounted.current) return; setPayOrder(d); setPayModal(true); pollOrder(d.order.id, version) }
    catch (e: any) { if (mounted.current) toast(e.message, 'err') } finally { buyLock.current = false; if (mounted.current) setPayBusy(null) }
  }
  function pollOrder(id: string, version: number) {
    let n = 0
    const poll = async () => {
      if (version !== orderVersion.current || !mounted.current) return
      try {
        const d = await api.get('/payments/orders/' + id)
        if (version !== orderVersion.current || !mounted.current) return
        setPayOrder((o: any) => (o?.order.id === id ? { ...o, order: d.order } : o))
        if (d.order.status === 'paid') { await paymentSucceeded(id, version); return }
      } catch {}
      if (++n <= 90 && version === orderVersion.current) pollTimer.current = setTimeout(poll, 2000)
    }
    pollTimer.current = setTimeout(poll, 2000)
  }
  async function paymentSucceeded(id: string, version: number) {
    if (version !== orderVersion.current || !mounted.current) return
    stopPolling()
    const completedVersion = orderVersion.current
    toast('支付成功，积分已到账')
    await load()
    if (mounted.current && completedVersion === orderVersion.current) closeTimer.current = setTimeout(() => { if (mounted.current && completedVersion === orderVersion.current) setPayModal(false) }, 900)
  }
  async function mockPay() {
    if (!payOrder || paymentLock.current) return
    paymentLock.current = true; setPaying(true)
    stopPolling()
    const id = payOrder.order.id, version = orderVersion.current
    try {
      const d = await api.post('/payments/mock-pay', { orderId: id })
      if (version !== orderVersion.current || !mounted.current) return
      setPayOrder((o: any) => o?.order.id === id ? { ...o, order: d.order } : o)
      await paymentSucceeded(id, version)
    } catch (e: any) { if (mounted.current) { toast(e.message, 'err'); if (version === orderVersion.current) pollOrder(id, version) } }
    finally { paymentLock.current = false; if (mounted.current) setPaying(false) }
  }

  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
  if (!sum) return <div role="alert" className="card p-6"><p>{error || '积分信息暂不可用'}</p><button className="btn-primary mt-3" onClick={() => { setLoading(true); load() }}>重试</button></div>
  const link = `${webOrigin()}/login?mode=register&invite=${invite?.code || ''}`
  const native = isNative()

  return (
    <div className="max-w-4xl mx-auto animate-fade-up space-y-4 min-w-0">
      {error && <div role="alert" className="card p-3 text-sm text-rose-600">{error}<button onClick={load} className="btn-ghost ml-2">重试</button></div>}
      <div><h1 className="text-2xl font-extrabold text-slate-900">积分中心</h1><p className="muted mt-0.5">全部 AI 功能按次消耗积分；积分可通过购买套餐或邀请好友获得</p></div>

      <div className="grid lg:grid-cols-3 gap-4">
      {/* 我的积分 */}
      <div className="card p-6 bg-gradient-to-br from-brand-600 to-indigo-800 text-white border-0 relative overflow-hidden">
        <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/10 blur-2xl" />
        <div className="relative">
          <div className="text-white/70 text-sm flex items-center gap-1.5"><Icon name="sparkles" className="w-4 h-4" />我的积分</div>
          <div className="text-5xl font-extrabold mt-2">{sum.points.balance}</div>
          <div className="text-white/60 text-xs mt-2">累计获得 {sum.points.totalEarned} 积分 · 积分永不过期</div>
        </div>
      </div>

      {/* 积分消耗预估 */}
      <div className="card p-5 lg:col-span-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2"><div className="section-title">积分消耗预估</div><span className="chip bg-brand-50 text-brand-600">正常使用 ≈ {TOTAL} 积分/月</span></div>
        <p className="text-xs text-slate-400 mb-3">按“普通活跃学习者”估算：轻量约 200 / 正常约 {TOTAL} / 重度约 900 积分每月。</p>
        <div className="overflow-x-auto"><table className="w-full text-sm min-w-[420px]">
          <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-100"><th className="py-1.5 pr-3">功能</th><th className="py-1.5 pr-3">单价</th><th className="py-1.5 pr-3">月频次</th><th className="py-1.5 text-right">小计</th></tr></thead>
          <tbody>{ESTIMATE.map(([n, c, f, p]) => <tr key={n as string} className="border-b border-slate-50 last:border-0"><td className="py-1.5 pr-3 text-slate-700">{n}</td><td className="py-1.5 pr-3 text-slate-500">{c}</td><td className="py-1.5 pr-3 text-slate-500">{f}</td><td className="py-1.5 text-right font-semibold text-slate-800">{p}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={3} className="pt-2 text-right text-xs text-slate-400">合计 / 月</td><td className="pt-2 text-right font-extrabold text-brand-600">{TOTAL}</td></tr></tfoot>
        </table></div>
      </div>

      </div>

      {!native && (<>
      {/* 积分套餐 */}
      <div className="card p-5">
        <div className="section-title mb-1">积分套餐购买（微信 / 支付宝）</div>
        <p className="text-xs text-slate-400 mb-3">未配置商户号时将使用沙箱模拟支付；推荐「月套餐」覆盖正常月消耗。</p>
        <div className="flex gap-2 mb-3">
          {(['wechat', 'alipay'] as const).map((k) => (
            <button key={k} onClick={() => setPayProvider(k)} className={`chip border flex items-center gap-1 ${payProvider === k ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>
              <Icon name={k === 'wechat' ? 'sparkles' : 'chart'} className="w-3.5 h-3.5" />{k === 'wechat' ? '微信支付' : '支付宝'}
              {payProviders && !payProviders[k] && <span className="text-[10px] opacity-70">沙箱</span>}
            </button>
          ))}
        </div>
        <div className="grid sm:grid-cols-3 gap-2">
          {payProducts.map((prod: any) => (
            <div key={prod.id} className={`rounded-xl border p-3 flex flex-col ${prod.id === 'points_month' ? 'border-brand-300 bg-brand-50/40' : 'border-slate-100'}`}>
              {prod.id === 'points_month' && <span className="chip bg-brand-600 text-white self-start mb-1">推荐</span>}
              <div className="font-semibold text-slate-800 text-sm">{prod.name}</div>
              <div className="text-[11px] text-slate-400 flex-1 mt-0.5">{prod.desc}</div>
              <div className="flex items-center justify-between mt-2">
                <span className="font-extrabold text-brand-600">¥{(prod.priceCents / 100).toFixed(2)}</span>
                <button onClick={() => buy(prod)} disabled={!!payBusy} className="chip bg-brand-600 text-white shrink-0">{payBusy === prod.id ? <Spinner className="w-3.5 h-3.5" /> : '购买'}</button>
              </div>
            </div>
          ))}
          {!payProducts.length && <div className="text-xs text-slate-400 col-span-3">暂无套餐</div>}
        </div>
      </div>

      </>)}
      {native && (
        <div className="card p-5">
          <div className="section-title mb-1">积分套餐</div>
          <p className="text-sm text-slate-500">App 内暂不支持购买积分套餐，请在网站 <b>{webOrigin()}</b> 购买；App 可正常查看积分余额与消耗。</p>
        </div>
      )}

      {/* 邀请好友 */}
      <div className="card p-5 min-w-0">
        <div className="section-title mb-1">邀请好友获得积分</div>
        <p className="text-sm text-slate-500">每邀请 1 位好友注册成功，你得 <b className="text-brand-600">+{invite?.bonusPerInvite ?? 50} 积分</b>，好友得 <b className="text-brand-600">+{invite?.welcome ?? 20} 积分</b> 欢迎礼。</p>
        <div className="grid sm:grid-cols-2 gap-3 mt-3">
          <div className="rounded-xl bg-slate-50 p-3 min-w-0">
            <div className="text-xs text-slate-400 mb-1">我的邀请码</div>
            <div className="flex items-center gap-2 min-w-0"><span className="text-xl font-extrabold tracking-widest text-slate-900 min-w-0 truncate">{invite?.code || '—'}</span><button onClick={() => copy(invite?.code || '', '邀请码')} className="chip bg-brand-50 text-brand-600 ml-auto shrink-0">复制</button></div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 min-w-0">
            <div className="text-xs text-slate-400 mb-1">邀请链接</div>
            <div className="flex items-center gap-2 min-w-0"><span className="text-xs text-slate-600 truncate min-w-0 flex-1">{link}</span><button onClick={() => copy(link, '邀请链接')} className="chip bg-brand-50 text-brand-600 shrink-0">复制</button></div>
          </div>
        </div>
        <div className="flex gap-4 mt-3 text-sm"><span className="text-slate-500">已邀请 <b className="text-slate-900">{invite?.invitedCount ?? 0}</b> 人</span><span className="text-slate-500">累计获得 <b className="text-brand-600">{invite?.pointsEarned ?? 0}</b> 积分</span></div>
      </div>

      {payModal && payOrder && (
        <Dialog open={payModal} onClose={closePayment} labelledBy="payment-title" className="bg-white rounded-2xl w-full max-w-md p-6">
            <div id="payment-title" className="text-lg font-bold text-slate-900 mb-1">支付订单</div>
            <div className="text-sm text-slate-500">{payOrder.order.productName} · ¥{(payOrder.order.amountCents / 100).toFixed(2)} · {payOrder.order.provider === 'wechat' ? '微信支付' : '支付宝'}</div>
            <div className="text-[11px] text-slate-400 mt-1">订单号 {payOrder.order.id}</div>
            {payOrder.order.status === 'paid' ? (<div className="mt-4 text-emerald-600 font-bold">✓ 支付成功，积分已到账</div>)
              : payOrder.pay?.mode === 'mock' ? (<div className="mt-4"><div className="text-xs text-amber-600 bg-amber-50 rounded-lg p-2 mb-3">沙箱模式：未配置真实商户号，点击下方完成模拟支付。</div><button onClick={mockPay} disabled={paying} className="btn-primary w-full">模拟支付成功</button></div>)
              : payOrder.pay?.mode === 'wechat_native' ? (<div className="mt-4 text-center"><img src={'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(payOrder.pay.codeUrl)} className="mx-auto rounded-lg" alt="微信支付二维码" /><div className="text-xs text-slate-400 mt-2">请用微信扫码支付</div></div>)
              : payOrder.pay?.mode === 'alipay_page' ? (<div className="mt-4"><a href={payOrder.pay.payUrl} target="_blank" rel="noreferrer" className="btn-primary w-full block text-center">前往支付宝支付</a></div>)
              : <div className="mt-4 text-xs text-rose-500">支付信息缺失</div>}
            <button onClick={closePayment} className="btn-ghost w-full mt-4">关闭</button>
        </Dialog>
      )}
    </div>
  )
}
