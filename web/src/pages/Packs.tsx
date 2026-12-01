import { useEffect, useState } from 'react'
import { api } from '../api'
import { Icon, Spinner, toast, Empty } from '../components/ui'

export default function Packs() {
  const [packs, setPacks] = useState<any[]>([])
  const [cur, setCur] = useState<any>(null)
  const [words, setWords] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)

  async function loadPacks() { try { const d = await api.get('/packs'); setPacks(d.items) } catch (e: any) { toast(e.message, 'err') } finally { setLoading(false) } }
  useEffect(() => { loadPacks() }, [])

  async function openPack(p: any) {
    setDetailLoading(true); setCur(p)
    try { const d = await api.get('/packs/' + p.id); setWords(d.words) } catch (e: any) { toast(e.message, 'err') } finally { setDetailLoading(false) }
  }
  async function toggle(w: any) {
    try { const d = await api.post(`/packs/words/${w.id}/learn`, {}); setWords((arr) => arr.map((x) => x.id === w.id ? { ...x, learned: d.learned } : x)); loadPacks() } catch (e: any) { toast(e.message, 'err') }
  }

  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>

  if (!cur) {
    return (
      <div className="max-w-4xl mx-auto animate-fade-up space-y-4">
        <div><h1 className="text-2xl font-extrabold text-slate-900">行业词包</h1><p className="muted mt-0.5">D01–D06：商务 / IT / 医学 / 旅游 / 酒店 / 金融，按行业高频词快速上手</p></div>
        {packs.length === 0 ? <div className="card p-10"><Empty text="暂无词包" /></div> : (
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
            {packs.map((p) => {
              const pct = p.total ? Math.round((p.learned / p.total) * 100) : 0
              return (
                <button key={p.id} onClick={() => openPack(p)} className="card p-4 text-left hover:-translate-y-0.5 hover:shadow-md transition">
                  <div className="flex items-center justify-between"><span className="chip bg-brand-50 text-brand-600">{p.category}</span><span className="text-xs text-slate-400">{p.learned}/{p.total}</span></div>
                  <div className="font-bold text-slate-900 mt-2">{p.name}</div>
                  <div className="text-xs text-slate-400 mt-1 line-clamp-2">{p.description}</div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mt-3"><div className="h-full bg-brand-500" style={{ width: `${pct}%` }} /></div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  const learned = words.filter((w) => w.learned).length
  return (
    <div className="max-w-3xl mx-auto animate-fade-up space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => { setCur(null); setWords([]); loadPacks() }} className="btn-ghost !py-2"><Icon name="arrow" className="w-4 h-4 rotate-180" />返回</button>
        <div><h1 className="text-xl font-extrabold text-slate-900">{cur.name}</h1><p className="muted text-xs">{cur.description}</p></div>
        <span className="ml-auto chip bg-brand-50 text-brand-600">{learned}/{words.length} 已学</span>
      </div>
      {detailLoading ? <div className="py-16 grid place-items-center text-brand-600"><Spinner className="w-6 h-6" /></div> : (
        <div className="space-y-2.5">
          {words.map((w) => (
            <div key={w.id} className={`card p-4 flex items-start gap-3 ${w.learned ? 'border-2 border-emerald-200' : ''}`}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap"><span className="text-lg font-extrabold text-slate-900">{w.word}</span><span className="text-brand-500 text-sm font-semibold">{w.pos}</span></div>
                <div className="text-sm text-slate-700 mt-1">{w.meaning}</div>
                <div className="text-xs text-slate-400 mt-1">{w.example}</div>
              </div>
              <button onClick={() => toggle(w)} className={`chip shrink-0 ${w.learned ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>{w.learned ? '✓ 已学' : '标记已学'}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
