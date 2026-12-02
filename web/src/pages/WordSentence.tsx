import { costSuffix } from '../featureCosts'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { api, Word } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast } from '../components/ui'

const STEPS = [
  { key: 'phrase', title: '词 → 短语', desc: '用目标词组成高频搭配短语', ph: '例如：derive benefit from …' },
  { key: 'sentence', title: '短语 → 句子', desc: '用上面的搭配造一个完整句子', ph: 'Write a complete sentence…' },
  { key: 'paragraph', title: '句 → 段落', desc: '围绕一个主题，用该词写 3-4 句连贯的话', ph: 'Write a short paragraph of 3-4 sentences…' },
]

export default function WordSentence() {
  const [params, setParams] = useSearchParams()
  const nav = useNavigate()
  const { user } = useAuth()
  const [word, setWord] = useState<Word | null>(null)
  const [loading, setLoading] = useState(true)
  const [step, setStep] = useState(0)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<Record<string, any>>({})
  const loadVersion = useRef(0)
  const submitLock = useRef(false)
  const wordId = params.get('word')
  const stepKey = STEPS[step].key
  const text = drafts[stepKey] || ''

  async function loadWord(id: string | null = wordId) {
    const version = ++loadVersion.current
    setLoading(true); setStep(0); setDrafts({}); setResults({}); setWord(null)
    try {
      if (id) {
        const d = await api.get(`/vocab/${id}`)
        if (version === loadVersion.current) setWord(d.word)
      } else {
        const d = await api.get(`/vocab/due?exam=${user?.examGoal || 'cet4'}&limit=1`)
        if (version === loadVersion.current) setWord(d.items?.[0] || null)
      }
    } catch (e: any) { if (version === loadVersion.current) toast(e.message, 'err') } finally { if (version === loadVersion.current) setLoading(false) }
  }
  useEffect(() => { loadWord(wordId); return () => { ++loadVersion.current } /* eslint-disable-next-line */ }, [wordId, user?.examGoal])

  async function submit() {
    if (!word || !text.trim()) return toast('请先输入内容', 'err')
    if (submitLock.current) return
    submitLock.current = true
    const version = loadVersion.current
    const submittedStep = stepKey
    setBusy(true)
    try {
      const d = await api.post('/practice/sentence', { wordId: word.id, step: submittedStep, text })
      if (version !== loadVersion.current) return
      setResults((r) => ({ ...r, [submittedStep]: d.result }))
      toast('已获得 AI 反馈')
    } catch (e: any) { if (version === loadVersion.current) toast(e.message, 'err') } finally { submitLock.current = false; setBusy(false) }
  }

  function next() {
    setStep((s) => Math.min(2, s + 1))
  }
  function changeWord() { if (wordId) setParams({}); else loadWord(null) }
  function pickAnother() { changeWord() }

  const result = results[STEPS[step].key]

  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
  if (!word) return <div className="card p-10 text-center muted">暂无可用词条，请先到词汇页学习，或 <button className="text-brand-600 font-semibold" onClick={changeWord}>换一个词</button></div>

  const allDone = STEPS.every((s) => !!results[s.key])

  return (
    <div className="max-w-4xl mx-auto animate-fade-up">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold text-slate-900">词连句训练</h1>
          <p className="muted mt-0.5">词 → 短语 → 句子 → 段落，把消极词汇变成能输出的积极词汇</p>
        </div>
        <button onClick={pickAnother} disabled={busy} className="btn-ghost !py-2 whitespace-nowrap shrink-0"><Icon name="arrow" className="w-4 h-4 rotate-180" />换词</button>
      </div>

      {/* 步骤条 */}
      <div className="flex items-center gap-1.5 mb-5">
        {STEPS.map((s, i) => (
          <div key={s.key} className="flex items-center gap-1.5 flex-1 min-w-0">
            <button onClick={() => setStep(i)} disabled={busy} aria-label={`${i + 1} ${s.title}`} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold flex-1 min-w-0 transition ${i === step ? 'bg-brand-600 text-white' : results[s.key] ? 'bg-emerald-50 text-emerald-600' : 'bg-white text-slate-400 border border-slate-100'}`}>
              <span className={`w-5 h-5 rounded-full grid place-items-center text-[11px] ${i === step ? 'bg-white/20' : results[s.key] ? 'bg-emerald-100' : 'bg-slate-100'}`}>{results[s.key] ? '✓' : i + 1}</span>
              <span className="hidden sm:inline">{s.title}</span>
            </button>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-5 gap-5">
        {/* 词卡 */}
        <div className="lg:col-span-2 space-y-4">
          <div className="card p-6 bg-gradient-to-br from-brand-600 to-indigo-800 text-white border-0">
            <div className="text-white/60 text-xs mb-2">目标词</div>
            <div className="text-3xl font-extrabold break-all">{word.word}</div>
            {word.phonetic && <div className="text-white/60 mt-1">/{word.phonetic}/</div>}
            <div className="mt-4 text-white/90 text-sm leading-relaxed line-clamp-4">{word.meaning}</div>
            {word.related && <div className="mt-3 text-xs bg-white/10 rounded-lg p-2.5 text-white/80">{word.related}</div>}
          </div>
          <div className="card p-4">
            <div className="text-sm font-bold text-slate-800 mb-2">{STEPS[step].title}</div>
            <p className="text-sm text-slate-500 leading-relaxed">{STEPS[step].desc}</p>
            <div className="mt-3 text-xs text-brand-600 bg-brand-50 rounded-lg p-2.5 flex items-start gap-1.5">
              <Icon name="sparkles" className="w-3.5 h-3.5 mt-0.5 shrink-0" />提示失败会给出脚手架，而不是直接给答案。
            </div>
          </div>
        </div>

        {/* 工作区 */}
        <div className="lg:col-span-3 space-y-4 min-w-0">
          <div className="card p-5">
            <textarea value={text} disabled={busy} onChange={(e) => { setDrafts((d) => ({ ...d, [stepKey]: e.target.value })); setResults((r) => { const next = { ...r }; delete next[stepKey]; return next }) }} rows={5}
              placeholder={STEPS[step].ph}
              className="input resize-none !text-[15px] leading-relaxed" />
            <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
              <span className="text-xs text-slate-400">{text.trim().split(/\s+/).filter(Boolean).length} 词</span>
              <div className="flex flex-wrap gap-2">
                {result && step < 2 && <button onClick={next} disabled={busy} className="btn-ghost">下一步 <Icon name="arrow" className="w-4 h-4" /></button>}
                <button onClick={submit} disabled={busy || !text.trim()} className="btn-primary">{busy ? <Spinner className="w-4 h-4" /> : <><Icon name="sparkles" className="w-4 h-4" />提交批改{costSuffix('sentence')}</>}</button>
              </div>
            </div>
          </div>

          {result && (
            <div className="card p-5 animate-fade-up">
              <div className="flex items-center gap-3 mb-3">
                <div className={`w-14 h-14 rounded-2xl grid place-items-center font-extrabold text-lg ${result.score >= 80 ? 'bg-emerald-50 text-emerald-600' : result.score >= 60 ? 'bg-brand-50 text-brand-600' : 'bg-amber-50 text-amber-600'}`}>{result.score}</div>
                <div>
                  <div className="font-bold text-slate-900">{result.correct ? '表达正确 ✓' : '还有可改进的地方'}</div>
                  <div className="text-xs text-slate-400">{result.source === 'ai' ? 'AI 批改' : '规则评估'} · 地道度 {result.naturalness ?? '-'}</div>
                </div>
              </div>
              {result.grammar?.issues?.length > 0 && (
                <div className="space-y-1.5 mb-3">
                  {result.grammar.issues.map((it: string, i: number) => (
                    <div key={i} className="flex items-start gap-2 text-sm text-rose-600 bg-rose-50 rounded-lg p-2.5"><Icon name="x" className="w-4 h-4 mt-0.5 shrink-0" />{it}</div>
                  ))}
                </div>
              )}
              {result.suggestions?.length > 0 && (
                <div className="space-y-1.5">
                  {result.suggestions.map((s: string, i: number) => (
                    <div key={i} className="flex items-start gap-2 text-sm text-slate-600 bg-slate-50 rounded-lg p-2.5"><Icon name="sparkles" className="w-4 h-4 mt-0.5 text-brand-500 shrink-0" />{s}</div>
                  ))}
                </div>
              )}
              {result.revised && <div className="mt-3 text-sm"><span className="text-slate-400">参考表达：</span><span className="text-slate-800">{result.revised}</span></div>}
            </div>
          )}

          {allDone && (
            <div className="card p-5 text-center bg-emerald-50/50 border-emerald-100 animate-pop">
              <div className="text-2xl mb-1">🌟</div>
              <div className="font-bold text-slate-900">完成整套「词连句」训练！</div>
              <div className="muted mt-1">从词到段落，你已真正用出了这个单词。</div>
              <div className="flex justify-center gap-2 mt-4">
                <button onClick={pickAnother} className="btn-primary">再练一个词</button>
                <button onClick={() => nav('/writing')} className="btn-ghost">去写作</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
