import { costSuffix } from '../featureCosts'
import { useEffect, useState } from 'react'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast, Empty } from '../components/ui'

const EXAMS = ['cet4', 'cet6', 'kaoyan']
const TYPE_STYLE: Record<string, string> = {
  理解偏差: 'bg-rose-50 text-rose-600 border-rose-100',
  表达问题: 'bg-amber-50 text-amber-600 border-amber-100',
  语法难点: 'bg-violet-50 text-violet-600 border-violet-100',
  较好: 'bg-emerald-50 text-emerald-600 border-emerald-100',
}

export default function Etoc() {
  const { user } = useAuth()
  const [exam, setExam] = useState(user?.examGoal && EXAMS.includes(user.examGoal) ? user.examGoal : 'kaoyan')
  const [prompts, setPrompts] = useState<any[]>([])
  const [sel, setSel] = useState<any>(null)
  const [text, setText] = useState('')
  const [result, setResult] = useState<any>(null)
  const [busy, setBusy] = useState(false)

  async function load(ex = exam) {
    const d = await api.get(`/practice/etoc/prompts?exam=${ex}`)
    setPrompts(d.items); setSel(d.items[0] || null); setResult(null); setText('')
  }
  useEffect(() => { load(exam).catch(() => {}) }, [exam])

  async function grade() {
    if (!sel) return
    if ((text || '').trim().length < 3) return toast('请先写下你的中文译文', 'err')
    setBusy(true)
    try { const d = await api.post('/practice/etoc/grade', { promptId: sel.id, text }); setResult(d.result); toast('批改完成') } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }

  return (
    <div className="animate-fade-up">
      <div className="mb-4">
        <h1 className="text-2xl font-extrabold text-slate-900">英译汉批改 · 考研翻译</h1>
        <p className="muted mt-0.5">区分【理解偏差】与【表达问题】· 定位长难句语法难点 · 考研四档评档</p>
      </div>
      <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar pb-1">
        {EXAMS.map((e) => <button key={e} onClick={() => setExam(e)} className={`chip whitespace-nowrap !px-3.5 !py-2 !text-[13px] border ${exam === e ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>{EXAM_LABEL[e]}</button>)}
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-1 space-y-2.5">
          <div className="text-sm font-semibold text-slate-500 px-1">选择题目</div>
          {prompts.map((p) => (
            <button key={p.id} onClick={() => { setSel(p); setResult(null); setText('') }} className={`w-full text-left card p-4 transition border-2 min-w-0 ${sel?.id === p.id ? 'border-brand-500 bg-brand-50/40' : 'border-transparent hover:shadow-md'}`}>
              <div className="text-[11px] text-slate-400 mb-1">{EXAM_LABEL[p.exam]} · {p.level}</div>
              <div className="text-sm text-slate-700 line-clamp-2 break-words">{p.source_text}</div>
            </button>
          ))}
          {!prompts.length && <div className="card p-6"><Empty text="暂无题目" /></div>}
        </div>
        <div className="lg:col-span-2 space-y-4">
          {sel && (
            <div className="card p-5">
              <div className="text-sm font-bold text-brand-600 mb-1.5">英文原文</div>
              <div className="text-[15px] text-slate-800 leading-relaxed bg-slate-50 rounded-xl p-3.5">{sel.source_text}</div>
              {sel.hint && <div className="text-xs text-slate-400 mt-2">提示：{sel.hint}</div>}
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="写下你的中文译文…（提交前不可看参考译文）" className="input resize-none mt-3 !text-[15px] leading-relaxed" />
              <div className="flex items-center justify-between mt-3"><span className="text-xs text-slate-400">{text.length} 字</span><button onClick={grade} disabled={busy} className="btn-primary">{busy ? <><Spinner className="w-4 h-4" />批改中…</> : <><Icon name="sparkles" className="w-4 h-4" />提交批改{costSuffix('writing')}</>}</button></div>
            </div>
          )}
          {result && (
            <div className="space-y-4 animate-fade-up">
              <div className="card p-5">
                <div className="flex items-center gap-4 flex-wrap">
                  <div className={`w-20 h-20 rounded-2xl grid place-items-center ${result.score >= 80 ? 'bg-emerald-50 text-emerald-600' : result.score >= 60 ? 'bg-brand-50 text-brand-600' : 'bg-amber-50 text-amber-600'}`}><div className="text-center"><div className="text-2xl font-extrabold leading-none">{result.score}</div><div className="text-[10px] mt-1">/100</div></div></div>
                  <div className="flex-1 min-w-[160px]"><div className="flex items-center gap-2 flex-wrap"><span className="text-lg font-extrabold text-slate-900">{result.level}</span>{result.band && <span className="chip bg-violet-50 text-violet-600">{result.band}</span>}<span className="chip bg-slate-100 text-slate-500">{result.source === 'ai' ? 'AI 批改' : '规则评估'}</span></div><p className="text-sm text-slate-600 mt-1 leading-relaxed">{result.overall}</p></div>
                </div>
                <div className="grid grid-cols-2 gap-3 mt-4">
                  {[['理解', result.comprehension], ['表达', result.expression]].map(([k, v]: any) => (
                    <div key={k} className="rounded-xl bg-slate-50 p-3"><div className="flex justify-between text-xs mb-1"><span className="text-slate-500">{k}</span><span className="font-bold text-slate-700">{v}</span></div><div className="h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className="h-full bg-brand-500" style={{ width: `${v}%` }} /></div></div>
                  ))}
                </div>
              </div>
              {result.sentences?.length > 0 && (
                <div className="card p-5">
                  <div className="section-title mb-3">逐句批注</div>
                  <div className="space-y-2.5">
                    {result.sentences.map((s: any, i: number) => (
                      <div key={i} className={`rounded-xl border p-3 ${TYPE_STYLE[s.type] || TYPE_STYLE['较好']}`}>
                        <div className="flex items-center gap-2 mb-1"><span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/70">{s.type}</span></div>
                        <div className="text-sm text-slate-800">{s.source}</div>
                        {s.userTranslation && <div className="text-xs text-slate-500 mt-1">你的译文：{s.userTranslation}</div>}
                        {(s.issue || s.suggestion) && <div className="text-xs text-slate-500 mt-1">{s.issue}{s.suggestion && <span className="text-slate-700"> → {s.suggestion}</span>}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {result.improvements?.length > 0 && <div className="card p-4"><div className="text-sm font-bold text-brand-600 mb-2">改进建议</div><ul className="text-sm text-slate-600 space-y-1">{result.improvements.map((s: string, i: number) => <li key={i}>· {s}</li>)}</ul></div>}
              {result.reference && <div className="card p-5 bg-emerald-50/40 border-emerald-100"><div className="text-sm font-bold text-emerald-700 mb-2">参考译文</div><p className="text-[15px] text-slate-700 leading-relaxed">{result.reference}</p></div>}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
