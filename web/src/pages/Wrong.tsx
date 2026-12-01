import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Icon, Spinner, toast, Empty } from '../components/ui'

const SEC_LABEL: Record<string, string> = { vocab: '词汇', reading: '阅读', writing: '写作', grammar: '语法' }
const FILTERS = [{ k: '', n: '全部' }, { k: 'vocab', n: '词汇' }, { k: 'reading', n: '阅读' }, { k: 'writing', n: '写作' }]

export default function Wrong() {
  const nav = useNavigate()
  const [data, setData] = useState<any>(null)
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState<Record<number, any>>({})

  async function load(k = filter) {
    setLoading(true)
    try { setData(await api.get('/wrong/list' + (k ? `?section=${k}` : ''))) } catch (e: any) { toast(e.message, 'err') } finally { setLoading(false) }
  }
  useEffect(() => { load(filter) /* eslint-disable-next-line */ }, [filter])

  async function doRetry(w: any, idx: number) {
    try {
      const d = await api.post(`/wrong/${w.id}/retry`, { answer: idx })
      setRetry((r) => ({ ...r, [w.id]: { chosen: idx, result: d } }))
      if (d.correct) toast('答对了！已标记掌握')
      setTimeout(() => load(filter), 600)
    } catch (e: any) { toast(e.message, 'err') }
  }
  async function resolve(w: any) { try { await api.post(`/wrong/${w.id}/resolved`); toast('已标记掌握'); load(filter) } catch (e: any) { toast(e.message, 'err') } }

  if (loading && !data) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
  const items = data?.items || []
  const unresolved = items.filter((i: any) => !i.resolved).length

  return (
    <div className="animate-fade-up space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">错题本</h1>
        <p className="muted mt-0.5">按知识点自动归类 · 周期性重测 · 联动语法图谱与个性化推荐</p>
      </div>

      <div className="card p-4 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => <button key={f.k} onClick={() => setFilter(f.k)} className={`chip border ${filter === f.k ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>{f.n}</button>)}
        <span className="ml-auto text-xs text-slate-400">共 {items.length} 题 · 待掌握 {unresolved}</span>
      </div>

      {data?.stats?.byKnowledge?.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.stats.byKnowledge.map((k: any) => <span key={k.knowledge} className="chip bg-rose-50 text-rose-600">{k.knowledge} {k.unresolved}/{k.total}</span>)}
        </div>
      )}

      {items.length === 0 ? <div className="card p-10"><Empty text="还没有错题。去模考或能力测评，错题会自动收录并归类。" /></div> : (
        <div className="space-y-3">
          {items.map((w: any) => {
            const r = retry[w.id]
            return (
              <div key={w.id} className="card p-4">
                <div className="flex items-center gap-2 mb-2 flex-wrap">
                  <span className="chip bg-slate-100 text-slate-500">{SEC_LABEL[w.section] || w.section}</span>
                  <span className="chip bg-brand-50 text-brand-600">{w.knowledgePoint}</span>
                  {w.resolved && <span className="chip bg-emerald-50 text-emerald-600">已掌握</span>}
                  <span className="ml-auto text-[11px] text-slate-300">{w.source}</span>
                </div>
                <div className="text-[15px] text-slate-800">{w.stem}</div>
                {w.options?.length > 0 && (
                  <div className="grid sm:grid-cols-2 gap-2 mt-3">
                    {w.options.map((o: string, i: number) => {
                      const isAns = i === w.answerIdx
                      const isChosenWrong = i === w.chosenIdx && w.chosenIdx !== w.answerIdx
                      const cls = isAns ? 'border-emerald-300 bg-emerald-50' : isChosenWrong ? 'border-rose-300 bg-rose-50' : 'border-slate-100'
                      return (
                        <button key={i} disabled={!r} onClick={() => doRetry(w, i)}
                          className={`text-left rounded-lg border-2 p-2.5 text-sm ${cls} ${r ? 'cursor-pointer hover:border-brand-300' : ''}`}>
                          <span className="inline-block w-5 h-5 rounded-full bg-white/70 text-slate-500 text-[11px] font-bold text-center leading-5 mr-1.5">{String.fromCharCode(65 + i)}</span>{o}
                          {isAns && <span className="text-emerald-600 text-xs ml-1">✓正确</span>}
                          {isChosenWrong && <span className="text-rose-500 text-xs ml-1">我的选择</span>}
                        </button>
                      )
                    })}
                  </div>
                )}
                <div className="text-xs text-slate-500 mt-2">{w.analysis}</div>
                {r?.result && <div className={`text-sm mt-2 ${r.result.correct ? 'text-emerald-600' : 'text-rose-500'}`}>{r.result.correct ? '✓ 重测答对，已标记掌握' : '✗ 仍答错，建议复习相关语法点'}</div>}
                <div className="flex gap-2 mt-3">
                  {!w.resolved && w.options?.length > 0 && <button onClick={() => setRetry((x) => ({ ...x, [w.id]: x[w.id] || { chosen: undefined, result: null } }))} className="btn-soft !py-1.5 !px-3 text-xs">重测</button>}
                  {!w.resolved && !(w.options?.length > 0) && <button onClick={() => nav('/vocab?word=' + w.refId)} className="btn-soft !py-1.5 !px-3 text-xs">去复习</button>}
                  {!w.resolved && <button onClick={() => resolve(w)} className="btn-ghost !py-1.5 !px-3 text-xs">标记已掌握</button>}
                  {r && <button onClick={() => setRetry((x) => { const n = { ...x }; delete n[w.id]; return n })} className="btn-ghost !py-1.5 !px-3 text-xs">关闭重测</button>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
