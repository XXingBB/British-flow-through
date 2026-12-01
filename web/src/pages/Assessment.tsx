import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast } from '../components/ui'

export default function Assessment() {
  const { user } = useAuth()
  const nav = useNavigate()
  const [phase, setPhase] = useState<'loading' | 'intro' | 'quiz' | 'writing' | 'result'>('loading')
  const [data, setData] = useState<any>(null)
  const [answers, setAnswers] = useState<number[]>([])
  const [idx, setIdx] = useState(0)
  const [writingText, setWritingText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<any>(null)
  const [predict, setPredict] = useState<any>(null)

  async function load() {
    setPhase('loading')
    try {
      const d = await api.get(`/assessment/start?exam=${user?.examGoal || 'cet4'}`)
      setData(d); setAnswers(new Array(d.vocab.length).fill(-1)); setIdx(0); setResult(null); setPhase('intro')
    } catch (e: any) { toast(e.message, 'err'); setPhase('intro') }
  }
  useEffect(() => { load() /* eslint-disable-next-line */ }, [])

  const total = data?.vocab?.length || 0
  const answered = answers.filter((a) => a >= 0).length

  function pick(i: number) {
    setAnswers((a) => { const n = a.slice(); n[idx] = i; return n })
  }
  function next() { if (idx < total - 1) setIdx(idx + 1); else setPhase('writing') }

  async function submit() {
    setBusy(true)
    try {
      const d = await api.post('/assessment/submit', { sessionId: data.sessionId, answers, writingText })
      setResult(d.result); setPredict(d.predict); setPhase('result')
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }

  if (phase === 'loading') return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>

  if (phase === 'intro') return (
    <div className="max-w-2xl mx-auto animate-fade-up">
      <div className="card p-8 text-center">
        <div className="w-14 h-14 rounded-2xl bg-brand-50 text-brand-600 grid place-items-center mx-auto mb-4"><Icon name="target" /></div>
        <h1 className="text-2xl font-extrabold text-slate-900">首次能力测评</h1>
        <p className="muted mt-2">约 5–8 分钟 · 词汇 {total} 题 + 写作简版 1 题</p>
        <p className="text-sm text-slate-500 mt-4 leading-relaxed">测评结果用于生成你的能力画像（CEFR / 词汇量估计）并驱动个性化学习计划与分数预测，请认真作答。</p>
        <div className="grid grid-cols-3 gap-3 mt-6 text-left">
          {[['词汇', `${total} 题选择`], ['写作', '1 题简版'], ['出画像', 'CEFR+预测']].map(([a, b]) => (
            <div key={a} className="rounded-xl bg-slate-50 p-3"><div className="font-bold text-slate-800 text-sm">{a}</div><div className="text-[11px] text-slate-400 mt-0.5">{b}</div></div>
          ))}
        </div>
        <button onClick={() => setPhase('quiz')} disabled={!total} className="btn-primary mt-6 !px-6 !py-3">开始测评 <Icon name="arrow" className="w-4 h-4" /></button>
      </div>
    </div>
  )

  if (phase === 'quiz' && data) {
    const q = data.vocab[idx]
    return (
      <div className="max-w-2xl mx-auto animate-fade-up">
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-semibold text-slate-500">词汇理解 · {EXAM_LABEL[data.exam] || data.exam}</span>
          <span className="text-sm text-slate-400">{idx + 1} / {total}</span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mb-4"><div className="h-full bg-brand-600" style={{ width: `${((idx + 1) / total) * 100}%` }} /></div>
        <div className="card p-6">
          <div className="text-lg font-bold text-slate-900 mb-4">{q.stem}</div>
          <div className="space-y-2.5">
            {q.options.map((o: string, i: number) => (
              <button key={i} onClick={() => pick(i)} className={`w-full text-left rounded-xl border-2 p-3.5 transition ${answers[idx] === i ? 'border-brand-500 bg-brand-50/50' : 'border-slate-100 hover:border-slate-200'}`}>
                <span className="inline-block w-6 h-6 rounded-full bg-slate-100 text-slate-500 text-xs font-bold text-center leading-6 mr-2">{String.fromCharCode(65 + i)}</span>
                <span className="text-slate-700 text-sm">{o}</span>
              </button>
            ))}
          </div>
          <div className="flex justify-between mt-5">
            <button onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0} className="btn-ghost">上一题</button>
            <button onClick={next} disabled={answers[idx] < 0} className="btn-primary">{idx < total - 1 ? '下一题' : '进入写作'}</button>
          </div>
        </div>
        <div className="text-center text-xs text-slate-400 mt-3">已答 {answered}/{total}</div>
      </div>
    )
  }

  if (phase === 'writing' && data) return (
    <div className="max-w-2xl mx-auto animate-fade-up">
      <div className="card p-6">
        <div className="text-sm font-semibold text-brand-600 mb-1">写作简版</div>
        <p className="text-[15px] text-slate-800 leading-relaxed bg-slate-50 rounded-xl p-3.5">{data.writing?.chinese || '请写一段英文介绍你的学习目标。'}</p>
        <textarea value={writingText} onChange={(e) => setWritingText(e.target.value)} rows={6} placeholder="写下你的英文译文/短文（可不写，但会影响写作维度评估）" className="input resize-none mt-3 !text-[15px] leading-relaxed" />
        <div className="flex justify-between items-center mt-4">
          <span className="text-xs text-slate-400">{writingText.trim().split(/\s+/).filter(Boolean).length} 词</span>
          <div className="flex gap-2"><button onClick={() => setPhase('quiz')} className="btn-ghost">返回</button><button onClick={submit} disabled={busy} className="btn-primary">{busy ? <><Spinner className="w-4 h-4" />生成报告中…</> : '完成测评'}</button></div>
        </div>
      </div>
    </div>
  )

  if (phase === 'result' && result) return (
    <div className="max-w-3xl mx-auto space-y-4 animate-fade-up">
      <div className="card p-6 text-center bg-gradient-to-br from-brand-600 to-indigo-800 text-white border-0">
        <div className="text-white/70 text-sm">能力测评完成</div>
        <div className="text-5xl font-extrabold mt-1">{result.cefr}</div>
        <div className="text-white/80 mt-1">估计词汇量 <b>{result.vocabEstimate.toLocaleString()}</b> · 基线 {result.baselinePct}%</div>
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        <div className="card p-4 text-center"><div className="text-xs text-slate-400">词汇正确率</div><div className="text-2xl font-extrabold text-slate-900">{result.vocab.correct}/{result.vocab.total}</div><div className="text-xs text-brand-600">{result.vocab.pct}%</div></div>
        <div className="card p-4 text-center"><div className="text-xs text-slate-400">写作得分</div><div className="text-2xl font-extrabold text-slate-900">{result.writing?.score ?? '—'}</div><div className="text-xs text-emerald-600">{result.writing?.level || '未作答'}</div></div>
        <div className="card p-4 text-center"><div className="text-xs text-slate-400">预测({EXAM_LABEL[predict?.exam] || predict?.exam})</div><div className="text-2xl font-extrabold text-brand-600">{predict?.predictedScore || '—'}</div><div className="text-xs text-slate-400">信度 {predict?.confidence}</div></div>
      </div>
      <div className="card p-5">
        <div className="section-title mb-2">诊断建议</div>
        <p className="text-sm text-slate-600 leading-relaxed">{result.advice}</p>
        {result.weak?.length > 0 && <div className="flex flex-wrap gap-2 mt-3">{result.weak.map((w: any) => <button key={w.area} onClick={() => nav(w.to)} className="chip bg-rose-50 text-rose-600">{w.area} 需加强 · 去练 →</button>)}</div>}
      </div>
      <div className="flex flex-wrap gap-2 justify-center">
        <button onClick={() => nav(result.weak?.[0]?.to || '/vocab')} className="btn-primary">去补强弱项</button>
        <button onClick={() => nav('/mock')} className="btn-ghost">开始模考</button>
        <button onClick={load} className="btn-ghost">重新测评</button>
      </div>
    </div>
  )
  return null
}
