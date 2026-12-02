import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast, Empty } from '../components/ui'

const SEC_LABEL: Record<string, string> = { vocab: '词汇', reading: '阅读', writing: '写作' }
const SEC_ORDER = ['vocab', 'reading', 'writing']

export default function Mock() {
  const { user } = useAuth()
  const nav = useNavigate()
  const [exam, setExam] = useState(user?.examGoal && ['cet4', 'cet6', 'kaoyan', 'toefl', 'ielts'].includes(user.examGoal) ? user.examGoal : 'cet4')
  const [list, setList] = useState<any[]>([])
  const [view, setView] = useState<'list' | 'run' | 'result'>('list')
  const [paper, setPaper] = useState<any>(null)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [writingText, setWritingText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<any>(null)
  const [predict, setPredict] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const listVersion = useRef(0)
  const submitLock = useRef(false)

  async function loadList(ex = exam, showLoading = true) {
    const version = ++listVersion.current
    if (showLoading) setLoading(true)
    try { const d = await api.get(`/mock/list?exam=${ex}`); if (version === listVersion.current) setList(d.items) } catch (e: any) { if (version === listVersion.current) toast(e.message, 'err') } finally { if (version === listVersion.current) setLoading(false) }
  }
  useEffect(() => { loadList(exam) /* eslint-disable-next-line */ }, [exam])

  async function start(id: string) {
    setBusy(true)
    try {
      const d = await api.get('/mock/' + id)
      setPaper(d); setAnswers({}); setWritingText(''); setResult(null); setView('run'); window.scrollTo(0, 0)
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }

  async function submit() {
    if (!paper || submitLock.current) return
    const mcq = paper.questions.filter((q: any) => q.type !== 'writing')
    const unanswered = mcq.filter((q: any) => answers[q.id] === undefined).length
    if (unanswered > 0 && !confirm(`还有 ${unanswered} 道选择题未作答，确定提交？`)) return
    submitLock.current = true
    setBusy(true)
    try {
      const d = await api.post(`/mock/${paper.paper.id}/submit`, { answers, writingText })
      setList((items) => items.map((item) => item.id === paper.paper.id ? { ...item, bestPct: Math.max(Number(item.bestPct || 0), Number(d.result.pct || 0)) } : item))
      setResult(d.result); setPredict(d.predict); setView('result'); window.scrollTo(0, 0)
    } catch (e: any) { toast(e.message, 'err') } finally { submitLock.current = false; setBusy(false) }
  }

  const groups: Record<string, any[]> = {}
  ;(paper?.questions || []).forEach((q: any) => { (groups[q.section] = groups[q.section] || []).push(q) })

  if (view === 'run' && paper) {
    const mcqCount = paper.questions.filter((q: any) => q.type !== 'writing').length
    const answeredCount = Object.keys(answers).length
    return (
      <div className="max-w-3xl mx-auto animate-fade-up">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div><h1 className="text-xl font-extrabold text-slate-900">{paper.paper.title}</h1><p className="text-xs text-slate-400 mt-0.5">{paper.paper.level} · 建议用时 {paper.paper.durationMin} 分钟 · 总分 {paper.paper.totalPoints}</p></div>
          <button onClick={() => { if (Object.keys(answers).length || writingText) { if (!confirm('退出后本次未提交的答案将被清空，确定退出？')) return }; setView('list') }} disabled={busy} className="btn-ghost !py-2 shrink-0">退出</button>
        </div>
        <div className="card p-4 mb-4 text-sm text-slate-500">{paper.paper.intro}</div>

        {SEC_ORDER.map((sec) => {
          const qs = groups[sec]
          if (!qs || !qs.length) return null
          return (
            <div key={sec} className="card p-5 mb-4">
              <div className="flex items-center gap-2 mb-3"><span className="chip bg-brand-50 text-brand-600">{SEC_LABEL[sec]}</span><span className="text-xs text-slate-400">{qs.reduce((s, q) => s + q.points, 0)} 分</span></div>
              {sec === 'reading' && paper.paper.readingPassage && (
                <div className="rounded-xl bg-slate-50 p-4 mb-4 text-[14px] text-slate-700 leading-relaxed whitespace-pre-wrap">{paper.paper.readingPassage}</div>
              )}
              {sec === 'writing' ? (
                <div>
                  <div className="text-sm text-slate-800 bg-slate-50 rounded-xl p-3.5 mb-3">{paper.paper.writingPrompt || qs[0].stem}</div>
                  <textarea value={writingText} onChange={(e) => setWritingText(e.target.value)} rows={6} placeholder="写下你的英文作文/译文…" className="input resize-none !text-[15px] leading-relaxed" />
                  <div className="text-xs text-slate-400 mt-1">{writingText.trim().split(/\s+/).filter(Boolean).length} 词</div>
                </div>
              ) : (
                <div className="space-y-4">
                  {qs.map((q, qi) => (
                    <div key={q.id}>
                      <div className="text-[15px] text-slate-800 mb-2">{qi + 1}. {q.stem}</div>
                      <div className="grid sm:grid-cols-2 gap-2">
                        {q.options.map((o: string, i: number) => (
                          <button key={i} onClick={() => setAnswers((a) => ({ ...a, [q.id]: i }))}
                            className={`text-left rounded-lg border-2 p-2.5 text-sm transition ${answers[q.id] === i ? 'border-brand-500 bg-brand-50/50' : 'border-slate-100 hover:border-slate-200'}`}>
                            <span className="inline-block w-5 h-5 rounded-full bg-slate-100 text-slate-500 text-[11px] font-bold text-center leading-5 mr-1.5">{String.fromCharCode(65 + i)}</span>{o}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}

        <div className="sticky bottom-20 md:bottom-4 z-10 pointer-events-none">
          <div className="card p-3 flex items-center justify-between">
            <span className="text-xs text-slate-400">已答选择题 {answeredCount}/{mcqCount}</span>
            <button onClick={submit} disabled={busy} className="btn-primary pointer-events-auto">{busy ? <><Spinner className="w-4 h-4" />判分中…</> : '提交并判分'}</button>
          </div>
        </div>
      </div>
    )
  }

  if (view === 'result' && result) {
    return (
      <div className="max-w-3xl mx-auto space-y-4 animate-fade-up">
        <div className="card p-6 bg-gradient-to-br from-brand-600 to-indigo-800 text-white border-0">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <div className="text-white/70 text-sm">模考成绩 · {paper?.paper?.title}</div>
              <div className="text-4xl font-extrabold mt-1">{result.score} <span className="text-lg font-normal text-white/70">/ {result.total}</span></div>
              <div className="text-white/80 mt-1">正确率 {result.pct}% · 换算 {result.band} {result.pass ? '（达标）' : '（未达标）'}</div>
            </div>
            <div className="text-center bg-white/10 rounded-2xl px-5 py-3"><div className="text-white/60 text-xs">预测({EXAM_LABEL[predict?.exam] || predict?.exam})</div><div className="text-2xl font-extrabold">{predict?.predictedScore || '—'}</div><div className="text-[11px] text-white/60">信度 {predict?.confidence}</div></div>
          </div>
        </div>

        <div className="card p-5">
          <div className="section-title mb-3">分项得分</div>
          <div className="space-y-2.5">
            {Object.entries(result.sections).map(([k, v]: any) => (
              <div key={k}><div className="flex justify-between text-xs mb-1"><span className="text-slate-600">{SEC_LABEL[k] || k}</span><span className="font-bold text-slate-700">{v.got}/{v.total}</span></div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full ${v.total && v.got / v.total < 0.65 ? 'bg-rose-400' : 'bg-brand-500'}`} style={{ width: `${v.total ? (v.got / v.total) * 100 : 0}%` }} /></div></div>
            ))}
          </div>
          {result.weak?.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{result.weak.map((w: any) => <span key={w.section} className="chip bg-rose-50 text-rose-600">{SEC_LABEL[w.section] || w.section} 薄弱 · {w.pct}%</span>)}</div>}
        </div>

        {result.writing && (
          <div className="card p-5">
            <div className="section-title mb-2">写作评分</div>
            <div className="flex items-center gap-3"><div className="text-3xl font-extrabold text-brand-600">{result.writing.score}</div><div className="text-sm text-slate-500">{result.writing.level} · {result.writing.source === 'ai' ? 'AI 批改' : '规则评估'}</div></div>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">{result.writing.overall}</p>
            {result.writing.advice?.length > 0 && <ul className="text-xs text-slate-500 mt-2 space-y-1">{result.writing.advice.map((s: string, i: number) => <li key={i}>· {s}</li>)}</ul>}
          </div>
        )}

        <div className="card p-5">
          <div className="section-title mb-3">错题与解析</div>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {result.review?.map((r: any, i: number) => (
              <div key={r.id} className={`rounded-xl border p-3 ${r.correct ? 'border-emerald-100 bg-emerald-50/40' : 'border-rose-100 bg-rose-50/40'}`}>
                <div className="text-sm text-slate-800">{r.correct ? '✓' : '✗'} {r.stem}</div>
                <div className="text-xs text-slate-500 mt-1">正确答案：{r.correctAnswer}　{r.analysis}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 justify-center">
          <button onClick={() => start(paper.paper.id)} className="btn-ghost">再做一次</button>
          <button onClick={() => nav('/plan')} className="btn-soft">生成学习计划</button>
          <button onClick={() => { setView('list'); loadList(exam, false) }} className="btn-primary">返回题库</button>
        </div>
      </div>
    )
  }

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex items-end justify-between">
        <div><h1 className="text-2xl font-extrabold text-slate-900">模考与题库</h1><p className="muted mt-0.5">原创模拟卷 · 自动判分 · 分数预测（不含官方真题）</p></div>
        <button onClick={() => nav('/assessment')} className="btn-ghost !py-2 shrink-0">先做能力测评</button>
      </div>
      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {['cet4', 'cet6', 'kaoyan', 'toefl', 'ielts'].map((e) => <button key={e} onClick={() => setExam(e)} className={`chip whitespace-nowrap !px-3.5 !py-2 border ${exam === e ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>{EXAM_LABEL[e]}</button>)}
      </div>
      {loading ? <div className="py-20 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div> : (
        <div className="grid md:grid-cols-2 gap-3">
          {list.map((p) => (
            <div key={p.id} className="card p-5 flex flex-col">
              <div className="flex items-center gap-2 mb-2"><span className="chip bg-brand-50 text-brand-600">{p.level}</span>{p.bestPct != null && <span className="chip bg-emerald-50 text-emerald-600">最佳 {p.bestPct}%</span>}</div>
              <div className="font-bold text-slate-900">{p.title}</div>
              <div className="text-xs text-slate-400 mt-1 flex-1">{p.intro}</div>
              <div className="flex items-center justify-between mt-3"><span className="text-xs text-slate-400">{p.questionCount} 题 · {p.durationMin} 分钟 · {p.totalPoints} 分</span><button onClick={() => start(p.id)} disabled={busy} className="btn-primary !py-2">开始模考</button></div>
            </div>
          ))}
          {!list.length && <div className="card p-8 md:col-span-2"><Empty text="该考试暂无模拟卷" /></div>}
        </div>
      )}
    </div>
  )
}
