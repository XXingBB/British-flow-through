import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../api'
import { Icon, Spinner } from '../components/ui'

export default function Grammar() {
  const params = useParams()
  const [graph, setGraph] = useState<any>(null)
  const [sel, setSel] = useState<any>(null)
  const [detail, setDetail] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get('/grammar/graph').then((d) => {
      setGraph(d)
      const initial = params.id || d.nodes?.[0]?.id
      if (initial) loadDetail(initial)
    }).catch(() => {}).finally(() => setLoading(false))
  }, [params.id])

  async function loadDetail(id: string) {
    setSel(id)
    try { setDetail(await api.get('/grammar/' + id)) } catch {}
  }

  const byCat = useMemo(() => {
    const m: Record<string, any[]> = {}
    ;(graph?.nodes || []).forEach((n: any) => { (m[n.category] = m[n.category] || []).push(n) })
    return m
  }, [graph])

  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>

  return (
    <div className="animate-fade-up">
      <div className="mb-4">
        <h1 className="text-2xl font-extrabold text-slate-900">语法知识图谱</h1>
        <p className="muted mt-0.5">{graph?.nodes?.length || 0} 个语法点 · 按「基础 / 时态语态 / 从句 / 非谓语 / 特殊结构」组织，含前置关系与例句</p>
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        {/* 左：节点列表 */}
        <div className="lg:col-span-1 space-y-3">
          {Object.entries(byCat).map(([cat, arr]) => (
            <div key={cat} className="card p-4">
              <div className="text-xs font-bold text-slate-400 mb-2">{cat}</div>
              <div className="flex flex-wrap gap-1.5">
                {arr.map((n: any) => (
                  <button key={n.id} onClick={() => loadDetail(n.id)} className={`chip border ${sel === n.id ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200 hover:border-brand-300'}`}>{n.name}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
        {/* 右：详情 */}
        <div className="lg:col-span-2">
          {detail ? (
            <div className="card p-6">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="chip bg-brand-50 text-brand-600">{detail.node.category}</span>
                <span className="chip bg-slate-100 text-slate-500">{detail.node.level}</span>
              </div>
              <h2 className="text-xl font-extrabold text-slate-900 mt-2">{detail.node.name}</h2>
              <p className="text-slate-600 mt-2 leading-relaxed">{detail.node.content}</p>
              <div className="mt-4">
                <div className="text-sm font-bold text-slate-800 mb-2">例句</div>
                <div className="space-y-2">
                  {(detail.node.examples || []).map((e: string, i: number) => (
                    <div key={i} className="rounded-lg bg-slate-50 p-3 text-[14px] text-slate-700">{e}</div>
                  ))}
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-3 mt-5">
                <div>
                  <div className="text-xs text-slate-400 mb-1.5">前置知识</div>
                  <div className="flex flex-wrap gap-1.5">{detail.prereq?.length ? detail.prereq.map((p: any) => <button key={p.id} onClick={() => loadDetail(p.id)} className="chip bg-amber-50 text-amber-600">{p.name}</button>) : <span className="text-xs text-slate-400">无</span>}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400 mb-1.5">进阶学习</div>
                  <div className="flex flex-wrap gap-1.5">{detail.next?.length ? detail.next.map((p: any) => <button key={p.id} onClick={() => loadDetail(p.id)} className="chip bg-emerald-50 text-emerald-600">{p.name}</button>) : <span className="text-xs text-slate-400">无</span>}</div>
                </div>
              </div>
            </div>
          ) : <div className="card p-8 text-center text-slate-400">选择左侧语法点查看</div>}
        </div>
      </div>
    </div>
  )
}
