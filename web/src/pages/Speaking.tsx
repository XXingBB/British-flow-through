import { costSuffix } from '../featureCosts'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { Icon, Spinner, toast } from '../components/ui'
import { getBrowserSpeechRecognition } from '../mobileSpeech'
import type { BrowserSpeechRecognition } from '../mobileSpeech'
import { isNativeApp } from '../platform'

const SCENARIOS = [
  { key: 'ielts', name: '雅思口语', emoji: '🎓', desc: 'Part 2/3 考官问答',
    opener: "Good morning. Let's begin. First, could you tell me your full name and where you're from?" },
  { key: 'toefl', name: '托福口语', emoji: '📝', desc: '校园/学术话题',
    opener: 'Let\'s start the TOEFL speaking practice. Do you prefer studying alone or in a group? Please answer in about 45 seconds.' },
  { key: 'interview', name: '英文面试', emoji: '💼', desc: 'IT 技术面试',
    opener: 'Hi, thanks for coming. Let\'s start — could you briefly introduce yourself and walk me through your most recent project?' },
  { key: 'daily', name: '日常口语', emoji: '💬', desc: '轻松自由对话',
    opener: "Hey! Nice to meet you. Let's chat in English. What did you do this afternoon?" },
]

interface Msg { role: 'assistant' | 'user'; content: string }

export default function Speaking() {
  const [scenario, setScenario] = useState('ielts')
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [started, setStarted] = useState(false)
  const [feedback, setFeedback] = useState<any>(null)
  const [recog, setRecog] = useState(false)
  const recRef = useRef<BrowserSpeechRecognition | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const sessionVersion = useRef(0)
  const requestLock = useRef(false)
  const Recognition = getBrowserSpeechRecognition()

  function stopDictation() {
    const rec = recRef.current; recRef.current = null
    if (rec) { rec.onresult = null; rec.onend = null; rec.onerror = null; try { rec.abort() } catch {} }
    setRecog(false)
  }
  useEffect(() => () => { ++sessionVersion.current; stopDictation() }, [])
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }) }, [msgs, busy])

  function start(sc = scenario) {
    const cfg = SCENARIOS.find((s) => s.key === sc)!
    ++sessionVersion.current
    stopDictation(); setInput(''); setBusy(false); requestLock.current = false
    setScenario(sc); setStarted(true); setFeedback(null)
    setMsgs([{ role: 'assistant', content: cfg.opener }])
  }

  async function send(text?: string) {
    const content = (text ?? input).trim()
    if (!content || requestLock.current) return
    stopDictation()
    requestLock.current = true
    const version = sessionVersion.current
    const next: Msg[] = [...msgs, { role: 'user', content }]
    setMsgs(next); setInput(''); setBusy(true); setFeedback(null)
    try {
      const d = await api.post('/practice/speaking/reply', { scenario, messages: next })
      if (version !== sessionVersion.current) return
      setMsgs([...next, { role: 'assistant', content: d.reply }])
    } catch (e: any) { if (version === sessionVersion.current) { setMsgs(msgs); setInput(content); toast(e.message, 'err') } } finally { if (version === sessionVersion.current) { requestLock.current = false; setBusy(false) } }
  }

  async function getFeedback() {
    if (!msgs.some((m) => m.role === 'user') || requestLock.current) return
    requestLock.current = true
    const version = sessionVersion.current
    setBusy(true)
    try {
      const d = await api.post('/practice/speaking/feedback', { scenario, messages: msgs })
      if (version === sessionVersion.current) setFeedback(d.feedback)
    } catch (e: any) { if (version === sessionVersion.current) toast(e.message, 'err') } finally { if (version === sessionVersion.current) { requestLock.current = false; setBusy(false) } }
  }

  function dictate() {
    if (!Recognition || recRef.current || busy) return
    const r = new Recognition(); r.lang = 'en-US'; r.interimResults = true; r.continuous = false
    const version = sessionVersion.current
    let finalText = ''
    const isActive = () => version === sessionVersion.current && recRef.current === r
    r.onresult = (e) => {
      if (!isActive()) return
      finalText = Array.from(e.results, (result) => result[0].transcript).join(' ')
      setInput(finalText)
    }
    r.onerror = () => {
      if (!isActive()) return
      recRef.current = null
      setRecog(false)
      toast('语音输入失败，请检查权限或用键盘输入', 'err')
    }
    r.onend = () => {
      if (!isActive()) return
      recRef.current = null
      setRecog(false)
      if (finalText) setInput(finalText)
    }
    recRef.current = r; setRecog(true); try { r.start() } catch { recRef.current = null; setRecog(false); toast('无法启动语音输入', 'err') }
  }

  const cur = SCENARIOS.find((s) => s.key === scenario)!

  return (
    <div className="animate-fade-up space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">口语陪练 · AI 考官</h1>
        <p className="muted mt-0.5">{Recognition
          ? '模拟雅思/托福/面试场景多轮对话，结束可获取口语反馈'
          : '模拟雅思、托福和面试场景。用键盘输入英文回答，获取表达建议。'}</p>
      </div>

      {/* 场景选择 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {SCENARIOS.map((s) => (
          <button key={s.key} onClick={() => start(s.key)}
            className={`card p-3.5 text-left border-2 transition min-w-0 ${scenario === s.key && started ? 'border-brand-500 bg-brand-50/40' : 'border-transparent hover:shadow-md'}`}>
            <div className="text-2xl mb-1">{s.emoji}</div>
            <div className="font-bold text-slate-900 text-sm">{s.name}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">{s.desc}</div>
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        {/* 对话区 */}
        <div className="lg:col-span-2 card flex flex-col" style={{ height: 'min(64vh, 620px)' }}>
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
            <div className="w-8 h-8 rounded-lg bg-brand-600 text-white grid place-items-center"><Icon name="bot" className="w-4 h-4" /></div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-slate-900 text-sm">{cur.emoji} {cur.name} · AI 考官</div>
              <div className="text-[11px] text-emerald-500">● 在线 · 全程英文</div>
            </div>
            {started && <button onClick={getFeedback} disabled={busy || !msgs.some((m) => m.role === 'user')} className="btn-soft !py-1.5 !px-3 text-xs">结束并反馈{costSuffix('speaking')}</button>}
          </div>
          <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-slate-50/60">
            {!started ? (
              <div className="h-full grid place-items-center text-center">
                <div>
                  <div className="text-4xl mb-2">🎤</div>
                  <div className="font-semibold text-slate-700">选择一个场景，开始口语对练</div>
                  <button onClick={() => start()} className="btn-primary mt-3">开始对练</button>
                </div>
              </div>
            ) : (
              <>
                {msgs.map((m, i) => (
                  <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap ${m.role === 'user' ? 'bg-brand-600 text-white rounded-br-md' : 'bg-white text-slate-700 border border-slate-100 rounded-bl-md shadow-sm'}`}>{m.content}</div>
                  </div>
                ))}
                {busy && <div className="flex justify-start"><div className="bg-white border border-slate-100 rounded-2xl px-4 py-2.5 text-slate-400 flex items-center gap-2"><Spinner className="w-4 h-4" />考官思考中…</div></div>}
              </>
            )}
          </div>
          {started && (
            <div className="p-3 border-t border-slate-100">
              <div className="flex items-end gap-2">
                <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={1} aria-label="英文回答"
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
                  placeholder={Recognition ? '用英文回答…（可点🎤语音输入）' : '输入英文回答…'} className="input resize-none max-h-24 py-2.5" />
                {Recognition && <button onClick={dictate} disabled={recog || busy} aria-label="语音输入" className={`btn !px-3 !py-3 ${recog ? 'bg-rose-500 text-white' : 'btn-ghost'}`}>🎤</button>}
                <button onClick={() => send()} aria-label="发送回答" disabled={busy || !input.trim()} className="btn-primary !px-3.5 !py-3"><Icon name="send" className="w-5 h-5" /></button>
              </div>
              {!Recognition && <p className="mt-2 text-xs text-slate-500">{isNativeApp ? '当前 App 版本支持键盘作答。' : '当前浏览器支持键盘作答。'}</p>}
            </div>
          )}
        </div>

        {/* 反馈区 */}
        <div className="lg:col-span-1">
          <div className="card p-5 lg:sticky lg:top-6">
            <div className="section-title mb-3">{Recognition ? '口语反馈' : '文字反馈'}</div>
            {!feedback ? (
              <div className="text-sm text-slate-400 leading-relaxed">
                对练若干轮后点击「结束并反馈」，AI 会从<b>{Recognition ? '流利度、连贯度、词汇、语法' : '连贯度、词汇、语法'}</b>等维度给出评分与改进建议。
                <div className="mt-3 text-xs bg-brand-50 text-brand-600 rounded-lg p-2.5">建议每个问题展开 2–3 句，多用连接词组织逻辑。</div>
              </div>
            ) : (
              <div className="space-y-3 animate-fade-up">
                {Recognition && <div className="flex items-center gap-3">
                  <div className="w-16 h-16 rounded-2xl bg-brand-50 text-brand-600 grid place-items-center font-extrabold text-lg">{feedback.band?.match(/\d+(\.\d+)?/)?.[0] || '—'}</div>
                  <div className="text-sm"><div className="font-bold text-slate-800">{feedback.band || '参考分档'}</div><div className="text-xs text-slate-400">{feedback.source === 'ai' ? 'AI 评估' : '规则评估'}</div></div>
                </div>}
                <p className="text-sm text-slate-600 leading-relaxed">{feedback.overall}</p>
                <div className="space-y-1.5">
                  {[
                    ...(Recognition ? [['流利度', feedback.fluency], ['发音', feedback.pronunciation]] : []),
                    ['连贯度', feedback.coherence], ['词汇', feedback.vocabulary], ['语法', feedback.grammar],
                  ].map(([k, v]: any) => (
                    <div key={k}><div className="flex justify-between text-xs mb-0.5"><span className="text-slate-500">{k}</span><span className="font-bold text-slate-700">{v ?? '-'}</span></div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-brand-500" style={{ width: `${v || 0}%` }} /></div></div>
                  ))}
                </div>
                {feedback.highlights?.length > 0 && <div className="text-xs text-emerald-600 bg-emerald-50 rounded-lg p-2.5">✓ {feedback.highlights.join('；')}</div>}
                {feedback.suggestions?.length > 0 && (
                  <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2.5 space-y-1">{feedback.suggestions.map((s: string, i: number) => <div key={i}>· {s}</div>)}</div>
                )}
                <button onClick={() => start(scenario)} className="btn-ghost w-full !py-2">再来一轮</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
