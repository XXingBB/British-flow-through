import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Icon, Spinner, toast } from './ui'

export default function UpgradeModal() {
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()

  useEffect(() => {
    const h = (e: any) => { setMsg(e.detail?.message || '积分不足，请开通会员'); setOpen(true) }
    window.addEventListener('bft:quota', h as any)
    return () => window.removeEventListener('bft:quota', h as any)
  }, [])

  async function upgrade() {
    setBusy(true)
    try {
      const d = await api.post('/member/upgrade', { days: 30 })
      toast(d.message || '已开通会员')
      setOpen(false)
      window.dispatchEvent(new Event('bft:refresh-usage'))
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 px-4" onClick={() => setOpen(false)}>
      <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl animate-pop" onClick={(e) => e.stopPropagation()}>
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-500 grid place-items-center mb-4"><Icon name="lock" /></div>
        <h3 className="text-xl font-extrabold text-slate-900">积分不足，功能暂不可用</h3>
        <p className="text-sm text-slate-500 mt-2 leading-relaxed">{msg}</p>
        <div className="mt-5 rounded-xl bg-brand-50 text-brand-700 text-xs p-3 leading-relaxed">
          开通会员可获得更高的月度功能额度；也可以通过每日打卡、词汇复习、词连句等方式赚取积分。
        </div>
        <div className="flex gap-2 mt-5">
          <button onClick={() => { setOpen(false); nav('/rewards') }} className="btn-ghost flex-1">去赚积分/兑换</button>
          <button onClick={upgrade} disabled={busy} className="btn-primary flex-1">{busy ? <Spinner className="w-4 h-4" /> : '开通会员'}</button>
        </div>
      </div>
    </div>
  )
}
