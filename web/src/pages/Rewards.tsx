import { useEffect, useState } from 'react'
import { api } from '../api'
import { Icon, Spinner, toast } from '../components/ui'

export default function Rewards() {
  const [sum, setSum] = useState<any>(null)
  const [mall, setMall] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)

  async function load() {
    const d = await api.get('/rewards/summary')
    setSum(d)
    const m = await api.get('/rewards/mall')
    setMall(m.items)
  }
  useEffect(() => { load().catch(() => {}).finally(() => setLoading(false)) }, [])

  async function checkin() {
    setBusy('checkin')
    try {
      const d = await api.post('/rewards/checkin')
      if (d.already) toast('今天已经打过卡啦')
      else toast(`打卡成功 +${d.awarded} 积分，连续 ${d.streak} 天！`)
      setSum(d.summary)
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(null) }
  }

  async function redeem(item: any) {
    setBusy(item.id)
    try {
      const d = await api.post('/rewards/redeem', { itemId: item.id })
      toast(`兑换成功：${item.name}`)
      setSum(d.summary)
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(null) }
  }

  async function upgrade() {
    setBusy('member')
    try {
      const d = await api.post('/member/upgrade', { days: 30 })
      toast(d.message)
      await load()
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(null) }
  }

  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
  if (!sum) return null

  const isMember = sum.member.tier === 'member'
  const canCheckin = !sum.checkin.todayDone

  return (
    <div className="animate-fade-up space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">积分激励</h1>
        <p className="muted mt-0.5">每日打卡 · 完成任务赚积分 · 兑换 AI 加量包与会员权益</p>
      </div>

      {/* 顶部概况 */}
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 card p-5 bg-gradient-to-br from-brand-600 to-indigo-800 text-white border-0 relative overflow-hidden">
          <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/10 blur-2xl" />
          <div className="relative flex items-center justify-between flex-wrap gap-4">
            <div>
              <div className="text-white/70 text-sm">我的积分</div>
              <div className="text-4xl font-extrabold mt-1">{sum.points.balance}</div>
              <div className="text-white/60 text-xs mt-1">累计获得 {sum.points.totalEarned} · 每日上限 {sum.dailyCap}</div>
            </div>
            <div className="text-right">
              <div className="text-white/70 text-sm">连续打卡</div>
              <div className="text-4xl font-extrabold mt-1">{sum.checkin.streak}<span className="text-lg ml-1">天</span></div>
              <button onClick={checkin} disabled={busy === 'checkin' || !canCheckin}
                className={`btn mt-2 ${canCheckin ? 'bg-white text-brand-700 hover:bg-white/90' : 'bg-white/20 text-white/70'} !py-2`}>
                {busy === 'checkin' ? <Spinner className="w-4 h-4" /> : canCheckin ? '立即打卡 +5' : '今日已打卡 ✓'}
              </button>
            </div>
          </div>
        </div>

        <div className="card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <div className="section-title">会员</div>
            <span className={`chip ${isMember ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-500'}`}>{isMember ? '会员' : '免费用户'}</span>
          </div>
          <div className="text-sm text-slate-500 mt-2">
            {isMember ? <>有效期至 {sum.member.expiresAt?.slice(0, 10)}</> : '升级解锁不限量 AI 批改 / 陪练'}
          </div>
          <button onClick={upgrade} disabled={busy === 'member'} className={`mt-3 ${isMember ? 'btn-ghost' : 'btn-primary'} !py-2`}>
            {busy === 'member' ? <Spinner className="w-4 h-4" /> : isMember ? '续费 30 天（演示）' : '开通会员（演示）'}
          </button>
        </div>
      </div>

      {/* 配额 + 日历 */}
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-5">
          <div className="section-title mb-3">今日 AI 配额</div>
          <div className="flex items-end gap-2">
            <div className="text-3xl font-extrabold text-brand-600">{isMember ? '∞' : sum.quota.remaining}</div>
            <div className="text-sm text-slate-400 mb-1">/ {isMember ? '不限量' : sum.quota.limit} 次可用</div>
          </div>
          <div className="mt-3 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-brand-400 to-brand-600" style={{ width: `${isMember ? 100 : Math.min(100, (sum.quota.used / Math.max(1, sum.quota.limit)) * 100)}%` }} />
          </div>
          <p className="text-xs text-slate-400 mt-2">已用 {sum.quota.used} 次{sum.quota.bonus > 0 ? ` · 加量包 +${sum.quota.bonus}` : ''}</p>
          <p className="text-[11px] text-slate-400 mt-2 leading-relaxed">批改 / 口语反馈 / AI 教练均计入配额；可用积分兑换加量包。</p>
        </div>

        <div className="lg:col-span-2 card p-5">
          <div className="flex items-center justify-between mb-3"><div className="section-title">打卡日历</div><span className="text-xs text-slate-400">近 30 天 · 连续 {sum.checkin.streak} 天</span></div>
          <div className="grid grid-cols-10 gap-1.5">
            {sum.checkin.last30.map((d: any) => (
              <div key={d.date} title={d.date} className={`aspect-square rounded-md grid place-items-center text-[9px] ${d.done ? 'bg-brand-500 text-white' : 'bg-slate-100 text-slate-300'}`}>
                {d.date.slice(8)}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 积分商城 */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4"><div className="section-title">积分商城</div><span className="text-xs text-slate-400">余额 {sum.points.balance} 积分</span></div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {mall.map((it) => {
            const afford = sum.points.balance >= it.cost
            return (
              <div key={it.id} className="rounded-2xl border border-slate-100 p-4 flex flex-col">
                <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-600 grid place-items-center mb-2"><Icon name={it.icon} /></div>
                <div className="font-bold text-slate-900 text-sm">{it.name}</div>
                <div className="text-[11px] text-slate-400 mt-0.5 flex-1">{it.desc}</div>
                <div className="flex items-center justify-between mt-3">
                  <span className="font-extrabold text-brand-600 text-sm">{it.cost} 积分</span>
                  <button onClick={() => redeem(it)} disabled={!afford || busy === it.id} className={`btn !py-1.5 !px-3 text-xs ${afford ? 'btn-soft' : 'bg-slate-100 text-slate-400'}`}>
                    {busy === it.id ? <Spinner className="w-3.5 h-3.5" /> : afford ? '兑换' : '积分不足'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 明细 + 规则 */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card p-5">
          <div className="section-title mb-3">积分明细</div>
          {sum.recentLogs?.length ? (
            <div className="space-y-1.5">
              {sum.recentLogs.map((l: any, i: number) => (
                <div key={i} className="flex items-center justify-between text-sm py-1.5 border-b border-slate-50 last:border-0">
                  <span className="text-slate-600">{l.note}</span>
                  <span className={`font-bold ${l.points >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>{l.points >= 0 ? '+' : ''}{l.points}</span>
                </div>
              ))}
            </div>
          ) : <div className="text-sm text-slate-400">还没有积分记录，去打卡或学习赚积分吧。</div>}
        </div>
        <div className="card p-5">
          <div className="section-title mb-3">如何赚积分</div>
          <ul className="text-sm text-slate-600 space-y-2">
            <li className="flex justify-between"><span>每日打卡</span><span className="text-brand-600 font-semibold">+5 / 天</span></li>
            <li className="flex justify-between"><span>词汇复习</span><span className="text-brand-600 font-semibold">+2 / 词（日上限 30）</span></li>
            <li className="flex justify-between"><span>词连句训练</span><span className="text-brand-600 font-semibold">+10（日上限 30）</span></li>
            <li className="flex justify-between"><span>写作 AI 批改</span><span className="text-brand-600 font-semibold">+15（每日前 3 次）</span></li>
            <li className="flex justify-between"><span>口语陪练反馈</span><span className="text-brand-600 font-semibold">+10（日上限 20）</span></li>
            <li className="flex justify-between"><span>连续打卡 7 / 30 天</span><span className="text-brand-600 font-semibold">+50 / +200</span></li>
          </ul>
        </div>
      </div>
    </div>
  )
}
