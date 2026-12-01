import { useEffect, useState } from 'react'
import { api } from '../api'
import { Icon, Spinner, Empty, toast } from '../components/ui'

const KIND_STYLE: Record<string, string> = {
  词连句: 'bg-violet-50 text-violet-600',
  中译英: 'bg-brand-50 text-brand-600',
  英译汉: 'bg-amber-50 text-amber-600',
}

export default function Corpus() {
  const [items, setItems] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('')
  useEffect(() => { api.get('/practice/corpus').then((d) => setItems(d.items)).catch(() => {}).finally(() => setLoading(false)) }, [])
  const shown = filter ? items.filter((i) => i.kind === filter) : items
  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
  return (
    <div className="animate-fade-up space-y-4">
      <div><h1 className="text-2xl font-extrabold text-slate-900">个人语料库</h1><p className="muted mt-0.5">沉淀你的词连句 / 中译英 / 英译汉输出，随时回看与复用</p></div>
      <div className="flex gap-2 flex-wrap">
        {['', '词连句', '中译英', '英译汉'].map((k) => <button key={k || 'all'} onClick={() => setFilter(k)} className={`chip border ${filter === k ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>{k || '全部'}</button>)}
      </div>
      {shown.length === 0 ? <div className="card p-10"><Empty text="还没有积累内容，去「词连句 / 写作 / 英译汉」练习吧" /></div> : (
        <div className="grid md:grid-cols-2 gap-3">
          {shown.map((it) => (
            <div key={it.id} className="card p-4">
              <div className="flex items-center gap-2 mb-2"><span className={`chip ${KIND_STYLE[it.kind] || 'bg-slate-100 text-slate-500'}`}>{it.kind}</span>{it.word && <span className="text-xs text-slate-400">· {it.word}</span>}{it.score != null && <span className="ml-auto chip bg-slate-100 text-slate-500">{Math.round(it.score)} 分</span>}</div>
              {it.prompt && <div className="text-xs text-slate-400 mb-1 line-clamp-1">{it.prompt}</div>}
              <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap line-clamp-4">{it.text}</div>
              <div className="text-[11px] text-slate-300 mt-2">{it.createdAt}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
