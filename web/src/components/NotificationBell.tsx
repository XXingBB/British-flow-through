import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Icon } from './ui'

export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<any>({ items: [], unread: 0 })
  const nav = useNavigate()
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const popupId = useId()

  async function load() { try { setData(await api.get('/notifications')) } catch {} }
  useEffect(() => { load() }, [])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  async function click(n: any) {
    try { await api.post('/notifications/' + n.id + '/read') } catch {}
    setOpen(false); load()
    if (n.link) nav(n.link)
  }

  return (
    <div className="relative" ref={container}>
      <button ref={trigger} aria-expanded={open} aria-controls={popupId} aria-label="通知" onClick={() => { setOpen((o) => !o); if (!open) load() }} className="relative p-2 rounded-lg hover:bg-slate-100 text-slate-500" title="通知">
        <Icon name="sparkles" className="w-[18px] h-[18px]" />
        {data.unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] grid place-items-center">{data.unread}</span>}
      </button>
      {open && (
        <div id={popupId} role="region" aria-label="通知列表" className="fixed left-3 right-3 top-16 md:absolute md:left-auto md:top-auto md:right-0 md:mt-2 md:w-80 max-w-[calc(100vw-24px)] bg-white rounded-xl shadow-xl border border-slate-100 z-50 max-h-96 overflow-y-auto">
          <div className="px-3 py-2 border-b border-slate-100 text-sm font-bold text-slate-800 flex items-center justify-between">通知 {data.unread > 0 && <span className="chip bg-rose-50 text-rose-500">{data.unread} 条未读</span>}</div>
          {data.items?.length === 0 && <div className="p-4 text-xs text-slate-400">暂无通知</div>}
          {data.items?.map((n: any) => (
            <button key={n.id} onClick={() => click(n)} className={`w-full text-left px-3 py-2.5 hover:bg-slate-50 border-b border-slate-50 last:border-0 ${n.read ? 'opacity-60' : ''}`}>
              <div className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">{!n.read && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}{n.title}</div>
              <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">{n.content}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
