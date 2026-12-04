import { costSuffix } from '../featureCosts'
import { useEffect, useRef, useState } from 'react'
import { api, EXAM_LABEL, WritingResult } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast, Empty } from '../components/ui'

const EXAMS = ['cet4', 'cet6', 'kaoyan']
const LEVEL_LABEL: Record<string, string> = { sentence: '句子级', paragraph: '段落级', essay: '作文级' }
const DIM_LABEL: Record<string, string> = { grammar: '语法', lexical: '词汇', structure: '结构', relevance: '切题' }
const TYPE_STYLE: Record<string, string> = {
  grammar: 'bg-rose-50 text-rose-600 border-rose-100',
  word: 'bg-amber-50 text-amber-600 border-amber-100',
  expression: 'bg-violet-50 text-violet-600 border-violet-100',
  ok: 'bg-emerald-50 text-emerald-600 border-emerald-100',
}
const TYPE_LABEL: Record<string, string> = { grammar: '语法', word: '用词', expression: '表达', ok: '良好' }

export default function Writing() {
  const { user } = useAuth()
  const [exam, setExam] = useState(user?.examGoal && EXAMS.includes(user.examGoal) ? user.examGoal : 'cet4')
  const [prompts, setPrompts] = useState<any[]>([])
  const [sel, setSel] = useState<any | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<WritingResult | null>(null)
  const [history, setHistory] = useState<any[]>([])
  const [quota, setQuota] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const requestVersion = useRef(0)
  const gradeLock = useRef(false)
  const selectedId = useRef<string | null>(null)
  const resultPrompt = useRef<any>(null)
  const draftKey = (promptId: string) => `bft:writing-draft:${user?.id}:${promptId}`

  function selectPrompt(prompt: any | null) {
    selectedId.current = prompt?.id || null
    setSel(prompt); setResult(null)
    let draft = ''
    if (prompt && user) { try { draft = localStorage.getItem(draftKey(prompt.id)) || '' } catch {} }
    setText(draft)
  }

  function updateText(value: string) {
    setText(value); setResult(null)
    if (!sel || !user) return
    try { if (value) localStorage.setItem(draftKey(sel.id), value); else localStorage.removeItem(draftKey(sel.id)) } catch {}
  }

  async function loadPrompts(ex: string) {
    const version = ++requestVersion.current
    setLoading(true); setLoadError(''); setPrompts([]); selectPrompt(null)
    try {
      const d = await api.get(`/practice/writing/prompts?exam=${ex}`)
      if (version !== requestVersion.current) return
      setPrompts(d.items); selectPrompt(d.items[0] || null)
    } catch (e: any) { if (version === requestVersion.current) setLoadError(e.message || '题库加载失败') }
    finally { if (version === requestVersion.current) setLoading(false) }
  }
  useEffect(() => { loadPrompts(exam); return () => { ++requestVersion.current } }, [exam, user?.id])
  useEffect(() => { api.get('/practice/writing/history?limit=5').then((d) => setHistory(d.items)).catch(() => {}) }, [])
  useEffect(() => { api.get('/usage/summary').then((d) => setQuota((d.features || []).find((f: any) => f.feature === 'writing'))).catch(() => {}) }, [result])

  async function grade() {
    if (!sel || gradeLock.current) return
    if (text.trim().split(/\s+/).filter(Boolean).length < 5) return toast('请至少写 5 个英文单词', 'err')
    gradeLock.current = true
    const prompt = sel
    const version = requestVersion.current
    setBusy(true)
    try {
      const d = await api.post('/practice/writing/grade', { promptId: prompt.id, text })
      if (version !== requestVersion.current || selectedId.current !== prompt.id) return
      resultPrompt.current = prompt
      setResult(d.result)
      toast('批改完成')
      api.get('/practice/writing/history?limit=5').then((h) => setHistory(h.items)).catch(() => {})
    } catch (e: any) { if (version === requestVersion.current) toast(e.message, 'err') } finally { gradeLock.current = false; setBusy(false) }
  }

  const wc = text.trim().split(/\s+/).filter(Boolean).length

  return (
    <div className="animate-fade-up min-w-0">
      <div className="flex items-end justify-between mb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">中译英写作 · AI 批改</h1>
          <p className="muted mt-0.5">先产出，再对照；逐句批改，定位到具体句子</p>
          {quota && <span className="chip mt-2 inline-flex bg-brand-50 text-brand-600">
            写作批改 {quota.costPoints} 积分/次 · 当前余额 {quota.balance} 积分
          </span>}
        </div>
      </div>

      <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar pb-1">
        {EXAMS.map((e) => (
          <button key={e} onClick={() => setExam(e)} disabled={busy} className={`chip whitespace-nowrap !px-3.5 !py-2 !text-[13px] border ${exam === e ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>{EXAM_LABEL[e]}</button>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-5 min-w-0">
        {/* 题目列表 */}
        <div className="lg:col-span-1 space-y-2.5 min-w-0">
          <div className="text-sm font-semibold text-slate-500 px-1">选择题目</div>
          {prompts.map((p) => (
            <button key={p.id} onClick={() => selectPrompt(p)} disabled={busy}
              className={`w-full text-left card p-4 transition min-w-0 border-2 ${sel?.id === p.id ? 'border-brand-500 bg-brand-50/40 shadow-sm' : 'border-transparent hover:shadow-md'}`}>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="chip bg-brand-50 text-brand-600">{LEVEL_LABEL[p.level] || p.level}</span>
                <span className="text-[11px] text-slate-400">{EXAM_LABEL[p.exam]}</span>
              </div>
              <div className="text-sm text-slate-700 line-clamp-2 leading-relaxed break-words">{p.chinese}</div>
            </button>
          ))}
          {loading ? <div className="card p-6 grid place-items-center"><Spinner /></div> : loadError ? <div role="alert" className="card p-5 text-sm text-rose-600">{loadError}<button className="btn-ghost mt-3" onClick={() => loadPrompts(exam)}>重试</button></div> : !prompts.length && <div className="card p-6"><Empty text="暂无题目" /></div>}
        </div>

        {/* 编辑 + 结果 */}
        <div className="lg:col-span-2 space-y-4 min-w-0">
          {sel && (
            <div className="card p-5">
              <div className="flex items-center gap-2 mb-2">
                <span className="chip bg-brand-50 text-brand-600">{LEVEL_LABEL[sel.level] || sel.level}</span>
                {sel.hint && <span className="text-[11px] text-slate-400">提示：{sel.hint}</span>}
              </div>
              <div className="text-[15px] text-slate-800 leading-relaxed font-medium bg-slate-50 rounded-xl p-3.5">{sel.chinese}</div>
              <textarea value={text} disabled={busy} onChange={(e) => updateText(e.target.value)} rows={7} aria-label="英文译文或作文"
                placeholder="在这里写下你的英文译文 / 作文…（提交前不可查看参考答案）"
                className="input resize-none mt-3 !text-[15px] leading-relaxed" />
              <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                <span className={`text-xs ${wc < 5 ? 'text-slate-400' : 'text-emerald-600'}`}>{wc} 词</span>
                <button onClick={grade} disabled={busy || wc < 5} className="btn-primary">
                  {busy ? <><Spinner className="w-4 h-4" />AI 批改中…</> : <><Icon name="sparkles" className="w-4 h-4" />提交批改{costSuffix('writing')}</>}
                </button>
              </div>
              {text && <p className="text-xs text-slate-400 mt-2">草稿已保存在当前浏览器，切换题目或返回页面可继续编辑。</p>}
            </div>
          )}

          {result && (
            <div className="space-y-4 animate-fade-up">
              <div className="card p-5">
                <div className="flex items-center gap-4 flex-wrap">
                  <div className={`w-20 h-20 rounded-2xl grid place-items-center ${result.score >= 85 ? 'bg-emerald-50 text-emerald-600' : result.score >= 70 ? 'bg-brand-50 text-brand-600' : result.score >= 55 ? 'bg-amber-50 text-amber-600' : 'bg-rose-50 text-rose-600'}`}>
                    <div className="text-center"><div className="text-2xl font-extrabold leading-none">{result.score}</div><div className="text-[10px] mt-1">/ 100</div></div>
                  </div>
                  <div className="flex-1 min-w-0 basis-40">
                    <div className="flex items-center gap-2 flex-wrap"><span className="text-lg font-extrabold text-slate-900">{result.level}</span>{result.band && <span className="chip bg-violet-50 text-violet-600">{result.band}</span>}<span className="chip bg-slate-100 text-slate-500">{result.source === 'ai' ? 'AI 批改' : '规则评估'}</span></div>
                    <p className="text-sm text-slate-600 mt-1 leading-relaxed">{result.overall}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-4">
                  {Object.entries(result.dimensions || {}).map(([k, v]) => (
                    <div key={k} className="rounded-xl bg-slate-50 p-2.5">
                      <div className="flex justify-between text-xs mb-1"><span className="text-slate-500">{DIM_LABEL[k] || k}</span><span className="font-bold text-slate-700">{v as number}</span></div>
                      <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className="h-full bg-brand-500 rounded-full" style={{ width: `${v}%` }} /></div>
                    </div>
                  ))}
                </div>
              </div>

              {result.sentences?.length > 0 && (
                <div className="card p-5">
                  <div className="section-title mb-3">逐句批注</div>
                  <div className="space-y-2.5">
                    {result.sentences.map((s, i) => (
                      <div key={i} className={`rounded-xl border p-3 ${TYPE_STYLE[s.type] || TYPE_STYLE.ok}`}>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/70">{TYPE_LABEL[s.type] || s.type}</span>
                          <span className="text-sm text-slate-800 flex-1">{s.text}</span>
                        </div>
                        {(s.issue || s.suggestion) && <div className="text-xs text-slate-500 pl-1">{s.issue}{s.suggestion && <span className="text-slate-700"> → {s.suggestion}</span>}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-4">
                {result.strengths?.length > 0 && (
                  <div className="card p-4">
                    <div className="text-sm font-bold text-emerald-600 mb-2 flex items-center gap-1.5"><Icon name="check" className="w-4 h-4" />亮点</div>
                    <ul className="space-y-1.5 text-sm text-slate-600">{result.strengths.map((s, i) => <li key={i} className="flex gap-2"><span className="text-emerald-400">•</span>{s}</li>)}</ul>
                  </div>
                )}
                {result.improvements?.length > 0 && (
                  <div className="card p-4">
                    <div className="text-sm font-bold text-brand-600 mb-2 flex items-center gap-1.5"><Icon name="sparkles" className="w-4 h-4" />改进建议</div>
                    <ul className="space-y-1.5 text-sm text-slate-600">{result.improvements.map((s, i) => <li key={i} className="flex gap-2"><span className="text-brand-400">•</span>{s}</li>)}</ul>
                  </div>
                )}
              </div>

              {result.references && result.references.length > 0 && (
                <div className="card p-5">
                  <div className="text-sm font-bold text-slate-700 mb-2 flex items-center gap-1.5"><Icon name="book" className="w-4 h-4" />参考依据</div>
                  <ul className="space-y-2">
                    {result.references.map((r, i) => (
                      <li key={i} className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 leading-relaxed">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="chip bg-brand-50 text-brand-600">{r.sourceFile}</span>
                          {typeof r.score === 'number' && <span className="text-[10px] text-slate-400">相关度 {r.score}</span>}
                        </div>
                        <div>{r.snippet}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {resultPrompt.current?.reference && (
                <div className="card p-5 bg-emerald-50/40 border-emerald-100">
                  <div className="text-sm font-bold text-emerald-700 mb-2">参考译文（提交后可见）</div>
                  <p className="text-[15px] text-slate-700 leading-relaxed">{resultPrompt.current.reference}</p>
                </div>
              )}
            </div>
          )}

          {!result && sel && (
            <div className="card p-5 bg-slate-50/60">
              <div className="text-sm font-semibold text-slate-500 mb-2">最近批改</div>
              {history.length === 0 ? <Empty text="还没有批改记录" /> : (
                <div className="space-y-2">
                  {history.map((h) => (
                    <div key={h.id} className="flex items-center gap-3 bg-white rounded-xl border border-slate-100 p-3">
                      <div className="w-9 h-9 rounded-lg bg-brand-50 text-brand-600 grid place-items-center font-bold text-sm">{h.score ?? '-'}</div>
                      <div className="flex-1 min-w-0"><div className="text-sm text-slate-700 truncate">{h.promptText || '自由写作'}</div><div className="text-[11px] text-slate-400">{h.level} · {h.createdAt}</div></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
