import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { Icon, Spinner } from './ui'
import Dialog from './Dialog'

interface Msg { role: 'user' | 'assistant'; content: string; references?: { sourceFile: string; snippet: string; score?: number }[] }

const QUICK = ['帮我制定本周学习计划', '考研英语作文怎么提分？', '查词典 preferable', '语法检查 She go to school yesterday']

export default function CoachDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([
    { role: 'assistant', content: '你好，我是你的 AI-BFT 👋 关于词汇、写作、口语、学习规划，都可以问我。' },
  ])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [open, msgs])

  async function send(text?: string) {
    const content = (text ?? input).trim()
    if (!content || busy) return
    const next = [...msgs, { role: 'user' as const, content }]
    setMsgs(next); setInput(''); setBusy(true)
    try {
      const d = await api.post('/coach/chat', { messages: next.map((m) => ({ role: m.role, content: m.content })) })
      setMsgs([...next, { role: 'assistant', content: d.reply, references: d.references || [] }])
    } catch (e: any) {
      setMsgs([...next, { role: 'assistant', content: '抱歉，暂时无法回答：' + e.message }])
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} id="bft-coach-dialog" labelledBy="bft-coach-title" initialFocusSelector="#bft-coach-input"
      overlayClassName="fixed inset-0 bg-black/30 z-50"
      className="absolute bg-white shadow-2xl flex flex-col animate-pop inset-x-0 bottom-0 top-14 rounded-t-3xl md:inset-auto md:right-6 md:bottom-6 md:w-[400px] md:h-[600px] md:max-h-[calc(100dvh-3rem)] md:rounded-3xl border border-slate-200">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-100">
          <div className="w-9 h-9 rounded-xl bg-brand-600 text-white grid place-items-center"><Icon name="bot" className="w-5 h-5" /></div>
          <div className="flex-1">
            <h2 id="bft-coach-title" className="font-bold text-slate-900 leading-tight">AI-BFT</h2>
            <div className="text-[11px] text-emerald-500 flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />随时为你答疑</div>
          </div>
          <button type="button" aria-label="关闭 AI-BFT 教练" onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 text-slate-400"><Icon name="x" /></button>
        </div>

        <div ref={listRef} role="log" aria-label="与 AI-BFT 的对话" aria-live="polite" aria-relevant="additions text" className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-3 bg-slate-50/60">
          {msgs.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap
                ${m.role === 'user' ? 'bg-brand-600 text-white rounded-br-md' : 'bg-white text-slate-700 border border-slate-100 rounded-bl-md shadow-sm'}`}>
                {m.content}
                {m.role === 'assistant' && m.references && m.references.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-100 space-y-1">
                    <div className="text-[10px] text-slate-400">参考依据</div>
                    {m.references.map((r, j) => (
                      <div key={j} className="text-[11px] text-slate-500 leading-snug">
                        <span className="font-medium text-brand-600">{r.sourceFile}</span> · {r.snippet}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && <div className="flex justify-start"><div className="bg-white border border-slate-100 rounded-2xl px-4 py-2.5 text-slate-400 flex items-center gap-2"><Spinner className="w-4 h-4" />思考中…</div></div>}
        </div>

        {msgs.length <= 1 && (
          <div className="px-4 pb-2 flex flex-wrap gap-2">
            {QUICK.map((q) => (
              <button key={q} onClick={() => send(q)} className="chip bg-brand-50 text-brand-700 hover:bg-brand-100">{q}</button>
            ))}
          </div>
        )}

        <div className="p-3 border-t border-slate-100 safe-bottom">
          <div className="text-[10px] text-slate-400 px-1 pb-1">每条消息消耗 2 积分</div>
          <div className="flex items-end gap-2">
            <textarea id="bft-coach-input" aria-label="向 AI-BFT 提问" value={input} onChange={(e) => setInput(e.target.value)} rows={1}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
              placeholder="输入你的问题…"
              className="input resize-none max-h-28 py-2.5" />
            <button type="button" aria-label="发送消息" onClick={() => send()} disabled={busy || !input.trim()} className="btn-primary !px-3.5 !py-3"><Icon name="send" className="w-5 h-5" /></button>
          </div>
        </div>
    </Dialog>
  )
}
