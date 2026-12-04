import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from './ui'
import Dialog from './Dialog'
import { isNativeApp } from '../platform'

export default function UpgradeModal() {
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState('')
  const nav = useNavigate()

  useEffect(() => {
    const h = (e: any) => {
      setMsg(e.detail?.message || (isNativeApp ? '积分不足，可在积分中心查看余额。' : '积分不足，请购买积分套餐'))
      setOpen(true)
    }
    window.addEventListener('bft:quota', h as any)
    return () => window.removeEventListener('bft:quota', h as any)
  }, [])

  return (
    <Dialog open={open} onClose={() => setOpen(false)} id="bft-upgrade-dialog" labelledBy="bft-upgrade-title" describedBy="bft-upgrade-message"
      overlayClassName="fixed inset-0 z-[60] grid place-items-center bg-black/40 px-4"
      className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl animate-pop">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-500 grid place-items-center mb-4"><Icon name="lock" /></div>
        <h2 id="bft-upgrade-title" className="text-xl font-extrabold text-slate-900">积分不足，功能暂不可用</h2>
        <p id="bft-upgrade-message" className="text-sm text-slate-500 mt-2 leading-relaxed">{msg}</p>
        <div className="mt-5 rounded-xl bg-brand-50 text-brand-700 text-xs p-3 leading-relaxed">
          平台所有 AI 功能按次消耗积分（写作批改 10/次、词连句 3/次、口语反馈 8/次、AI-BFT 2/条、规划 5/次）。{isNativeApp ? '完成学习任务或邀请好友可获得积分。' : '购买积分套餐或邀请好友即可获得积分。'}
        </div>
        <div className="flex gap-2 mt-5">
          <button onClick={() => setOpen(false)} className="btn-ghost flex-1">稍后</button>
          <button onClick={() => { setOpen(false); nav('/rewards') }} className="btn-primary flex-1">{isNativeApp ? '查看积分' : '去购买积分套餐'}</button>
        </div>
    </Dialog>
  )
}
