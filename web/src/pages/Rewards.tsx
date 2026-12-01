import { useEffect, useState } from 'react'
import { api } from '../api'
import { Icon, Spinner, toast } from '../components/ui'

export default function Rewards() {
  const [sum, setSum] = useState<any>(null)
  const [invite, setInvite] = useState<any>(null)
  const [plans, setPlans] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [payProducts, setPayProducts] = useState<any[]>([])
  const [payProviders, setPayProviders] = useState<any>(null)
  const [payProvider, setPayProvider] = useState<'wechat' | 'alipay'>('wechat')
  const [payOrder, setPayOrder] = useState<any>(null)
  const [payBusy, setPayBusy] = useState<string | null>(null)
  const [payModal, setPayModal] = useState(false)

  async function load() {
    const d = await api.get('/rewards/summary')
    setSum(d)
    const [inv, mp] = await Promise.all([api.get('/rewards/invite'), api.get('/rewards/member-plans')])
    setInvite(inv); setPlans(mp.plans || [])
    const pp = await api.get('/payments/products'); setPayProducts(pp.products || []); setPayProviders(pp.providers || {})
  }
  useEffect(() => { load().catch(() => {}).finally(() => setLoading(false)) }, [])

  async function copy(text: string, label: string) {
    try { await navigator.clipboard.writeText(text); toast(label + '已复制') } catch { toast('复制失败，请手动复制', 'err') }
  }
  async function openMember(days: number) {
    setBusy('member' + days)
    try { const d = await api.post('/rewards/membership', { days }); toast(`已开通会员 ${d.days} 天，扣除 ${d.cost} 积分`); await load() }
    catch (e: any) { toast(e.message, 'err') } finally { setBusy(null) }
  }

  async function buy(prod: any) {
    setPayBusy(prod.id)
    try { const d = await api.post('/payments/orders', { productId: prod.id, provider: payProvider }); setPayOrder(d); setPayModal(true); pollOrder(d.order.id) }
    catch (e: any) { toast(e.message, 'err') } finally { setPayBusy(null) }
  }
  function pollOrder(id: string) {
    let n = 0
    const timer = setInterval(async () => {
      try {
        const d = await api.get('/payments/orders/' + id)
        setPayOrder((o: any) => (o ? { ...o, order: d.order } : o))
        if (d.order.status === 'paid') { clearInterval(timer); toast('支付成功，权益已到账'); await load(); setTimeout(() => setPayModal(false), 1200) }
      } catch {}
      if (++n > 90) clearInterval(timer)
    }, 2000)
  }
  async function mockPay() {
    try {
      const d = await api.post('/payments/mock-pay', { orderId: payOrder.order.id })
      setPayOrder((o: any) => ({ ...o, order: d.order })); toast('支付成功，权益已到账'); await load(); setTimeout(() => setPayModal(false), 900)
    } catch (e: any) { toast(e.message, 'err') }
  }

  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
  if (!sum) return null
  const isMember = sum.member.tier === 'member'
  const link = `${location.origin}/login?mode=register&invite=${invite?.code || ''}`

  return (
    <div className="max-w-3xl mx-auto animate-fade-up space-y-4">
      <div><h1 className="text-2xl font-extrabold text-slate-900">积分与会员</h1><p className="muted mt-0.5">积分来自学习任务与邀请好友（签到不产生积分）</p></div>

      {/* 我的积分 */}
      <div className="card p-6 bg-gradient-to-br from-brand-600 to-indigo-800 text-white border-0 relative overflow-hidden">
        <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/10 blur-2xl" />
        <div className="relative">
          <div className="text-white/70 text-sm flex items-center gap-1.5"><Icon name="sparkles" className="w-4 h-4" />我的积分</div>
          <div className="text-5xl font-extrabold mt-2">{sum.points.balance}</div>
          <div className="text-white/60 text-xs mt-2">累计获得 {sum.points.totalEarned} 积分 · 每日上限 {sum.dailyCap}</div>
        </div>
      </div>

      {/* 开通会员 */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-2">
          <div className="section-title">开通会员</div>
          <span className={`chip ${isMember ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-500'}`}>{isMember ? '会员' : '免费用户'}</span>
        </div>
        <p className="text-sm text-slate-500">{isMember ? `有效期至 ${sum.member.expiresAt?.slice(0, 10)}，享更高月度功能额度` : '会员享更高月度额度（写作 60 次/月等）'}</p>
        <div className="grid sm:grid-cols-2 gap-2 mt-3">
          {plans.map((p: any) => (
            <button key={p.days} onClick={() => openMember(p.days)} disabled={busy === 'member' + p.days}
              className="btn-soft !py-2.5 flex items-center justify-between">
              <span>{p.name}</span>
              <span className="font-bold text-brand-600">{busy === 'member' + p.days ? <Spinner className="w-4 h-4" /> : `${p.cost} 积分`}</span>
            </button>
          ))}
        </div>
        <p className="text-[11px] text-slate-400 mt-2">也可用积分开通；微信 / 支付宝在线支付见下方。</p>
      </div>

      {/* 在线支付 */}
      <div className="card p-5">
        <div className="section-title mb-1">在线支付开通（微信 / 支付宝）</div>
        <p className="text-xs text-slate-400 mb-3">购买会员或积分包；未配置商户号时将使用沙箱模拟支付。</p>
        <div className="flex gap-2 mb-3">
          {(['wechat', 'alipay'] as const).map((k) => (
            <button key={k} onClick={() => setPayProvider(k)} className={`chip border flex items-center gap-1 ${payProvider === k ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>
              <Icon name={k === 'wechat' ? 'sparkles' : 'chart'} className="w-3.5 h-3.5" />{k === 'wechat' ? '微信支付' : '支付宝'}
              {payProviders && !payProviders[k] && <span className="text-[10px] opacity-70">沙箱</span>}
            </button>
          ))}
        </div>
        <div className="grid sm:grid-cols-2 gap-2">
          {payProducts.map((prod: any) => (
            <div key={prod.id} className="rounded-xl border border-slate-100 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0"><div className="font-semibold text-slate-800 text-sm">{prod.name}</div><div className="text-[11px] text-slate-400 line-clamp-1">{prod.desc}</div></div>
              <div className="text-right shrink-0"><div className="font-extrabold text-brand-600">¥{(prod.priceCents / 100).toFixed(2)}</div><button onClick={() => buy(prod)} disabled={payBusy === prod.id} className="mt-1 chip bg-brand-600 text-white">{payBusy === prod.id ? <Spinner className="w-3.5 h-3.5" /> : '购买'}</button></div>
            </div>
          ))}
          {!payProducts.length && <div className="text-xs text-slate-400 col-span-2">暂无商品</div>}
        </div>
      </div>

      {/* 邀请好友 */}
      <div className="card p-5">
        <div className="section-title mb-1">邀请好友获得积分</div>
        <p className="text-sm text-slate-500">每邀请 1 位好友注册成功，你得 <b className="text-brand-600">+{invite?.bonusPerInvite ?? 50} 积分</b>，好友得 <b className="text-brand-600">+{invite?.welcome ?? 20} 积分</b> 欢迎礼。</p>
        <div className="grid sm:grid-cols-2 gap-3 mt-3">
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-400 mb-1">我的邀请码</div>
            <div className="flex items-center gap-2">
              <span className="text-xl font-extrabold tracking-widest text-slate-900">{invite?.code || '—'}</span>
              <button onClick={() => copy(invite?.code || '', '邀请码')} className="chip bg-brand-50 text-brand-600 ml-auto">复制</button>
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-400 mb-1">邀请链接</div>
            <div className="flex items-center gap-2"><span className="text-xs text-slate-600 truncate">{link}</span><button onClick={() => copy(link, '邀请链接')} className="chip bg-brand-50 text-brand-600 ml-auto shrink-0">复制</button></div>
          </div>
        </div>
        <div className="flex gap-4 mt-3 text-sm">
          <span className="text-slate-500">已邀请 <b className="text-slate-900">{invite?.invitedCount ?? 0}</b> 人</span>
          <span className="text-slate-500">累计获得 <b className="text-brand-600">{invite?.pointsEarned ?? 0}</b> 积分</span>
        </div>
      </div>
      {payModal && payOrder && (
        <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center px-4" onClick={() => setPayModal(false)}>
          <div className="bg-white rounded-2xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <div className="text-lg font-bold text-slate-900 mb-1">支付订单</div>
            <div className="text-sm text-slate-500">{payOrder.order.productName} · ¥{(payOrder.order.amountCents / 100).toFixed(2)} · {payOrder.order.provider === 'wechat' ? '微信支付' : '支付宝'}</div>
            <div className="text-[11px] text-slate-400 mt-1">订单号 {payOrder.order.id}</div>
            {payOrder.order.status === 'paid' ? (
              <div className="mt-4 text-emerald-600 font-bold">✓ 支付成功，权益已到账</div>
            ) : payOrder.pay?.mode === 'mock' ? (
              <div className="mt-4">
                <div className="text-xs text-amber-600 bg-amber-50 rounded-lg p-2 mb-3">沙箱模式：未配置真实商户号，点击下方完成模拟支付。</div>
                <button onClick={mockPay} className="btn-primary w-full">模拟支付成功</button>
              </div>
            ) : payOrder.pay?.mode === 'wechat_native' ? (
              <div className="mt-4 text-center">
                <img src={'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(payOrder.pay.codeUrl)} className="mx-auto rounded-lg" alt="微信支付二维码" />
                <div className="text-xs text-slate-400 mt-2">请用微信扫码支付</div>
              </div>
            ) : payOrder.pay?.mode === 'alipay_page' ? (
              <div className="mt-4"><a href={payOrder.pay.payUrl} target="_blank" rel="noreferrer" className="btn-primary w-full block text-center">前往支付宝支付</a></div>
            ) : <div className="mt-4 text-xs text-rose-500">支付信息缺失</div>}
            <button onClick={() => setPayModal(false)} className="btn-ghost w-full mt-4">关闭</button>
          </div>
        </div>
      )}
    </div>
  )
}
