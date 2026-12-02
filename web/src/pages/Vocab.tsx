import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, Word, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast, Empty } from '../components/ui'

const EXAMS = ['cet4', 'cet6', 'kaoyan']
const RATINGS = [
  { r: 0, label: '不认识', hint: '完全不记得', cls: 'bg-rose-50 text-rose-600 hover:bg-rose-100 border-rose-100' },
  { r: 1, label: '模糊', hint: '有印象但不确定', cls: 'bg-amber-50 text-amber-600 hover:bg-amber-100 border-amber-100' },
  { r: 2, label: '认识', hint: '记得，需巩固', cls: 'bg-brand-50 text-brand-600 hover:bg-brand-100 border-brand-100' },
  { r: 3, label: '很简单', hint: '完全掌握', cls: 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100 border-emerald-100' },
]

export default function Vocab() {
  const { user } = useAuth()
  const nav = useNavigate()
  const [exam, setExam] = useState(user?.examGoal && EXAMS.includes(user.examGoal) ? user.examGoal : 'cet4')
  const [items, setItems] = useState<Word[]>([])
  const [idx, setIdx] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [loading, setLoading] = useState(true)
  const [rating, setRating] = useState(false)
  const [session, setSession] = useState({ done: 0, again: 0, good: 0 })
  const [meta, setMeta] = useState<any>(null)
  const [metaLoading, setMetaLoading] = useState(false)
  const loadVersion = useRef(0)
  const ratingLock = useRef(false)

  const load = useCallback(async (ex: string) => {
    const version = ++loadVersion.current
    setLoading(true); setIdx(0); setFlipped(false); setSession({ done: 0, again: 0, good: 0 }); setMeta(null)
    try {
      const d = await api.get(`/vocab/due?exam=${ex}&limit=20`)
      let list = d.items
      const wid = new URLSearchParams(window.location.search).get('word')
      if (wid) {
        try {
          const dd = await api.get('/words/' + wid)
          if (dd?.word) { const w: any = { id: dd.word.id, word: dd.word.word, phonetic: dd.word.phonetic, pos: dd.word.pos, meaning: dd.word.meaning, tags: dd.word.tags, freq: dd.word.freq }; list = [w, ...list.filter((x: any) => x.id !== w.id)] }
        } catch {}
      }
      if (version === loadVersion.current) setItems(list)
    } catch (e: any) { if (version === loadVersion.current) toast(e.message, 'err') } finally { if (version === loadVersion.current) setLoading(false) }
  }, [])

  useEffect(() => { load(exam) }, [exam, load])

  const cur = items[idx]

  async function rate(r: number) {
    if (!cur || ratingLock.current) return
    ratingLock.current = true
    const version = loadVersion.current
    setRating(true)
    try {
      await api.post(`/vocab/${cur.id}/review`, { rating: r })
      if (version !== loadVersion.current) return
      setSession((s) => ({ done: s.done + 1, again: s.again + (r === 0 ? 1 : 0), good: s.good + (r >= 2 ? 1 : 0) }))
      setFlipped(false)
      setMeta(null)
      setIdx((i) => i + 1)
    } catch (e: any) { toast(e.message, 'err') } finally { ratingLock.current = false; setRating(false) }
  }

  async function openMeta() {
    if (!cur || metaLoading) return
    const version = loadVersion.current
    setMetaLoading(true)
    try { const d = await api.get('/words/' + cur.id); if (version === loadVersion.current) setMeta(d) } catch (e: any) { toast(e.message, 'err') } finally { setMetaLoading(false) }
  }

  function speakWord(e: any) {
    e.stopPropagation()
    if (!('speechSynthesis' in window)) return toast('当前浏览器不支持发音', 'err')
    const u = new SpeechSynthesisUtterance(cur.word)
    const voices = window.speechSynthesis.getVoices()
    const lang = user?.accent === 'american' ? 'en-US' : user?.accent === 'british' ? 'en-GB' : 'en'
    u.lang = lang
    const v = voices.find((x) => x.lang === lang) || voices.find((x) => x.lang.startsWith('en'))
    if (v) u.voice = v
    u.rate = 0.95
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u)
  }

  const finished = !loading && items.length > 0 && idx >= items.length
  const progress = items.length ? Math.round((idx / items.length) * 100) : 0

  return (
    <div className="max-w-3xl mx-auto animate-fade-up">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">词汇学习</h1>
          <p className="muted mt-0.5">基于 SM-2 间隔重复，语境化记忆</p>
        </div>
        <button onClick={() => load(exam)} disabled={rating} className="btn-ghost !py-2 shrink-0"><Icon name="arrow" className="w-4 h-4 rotate-180" />换一批</button>
      </div>

      {/* 考试切换 */}
      <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar pb-1">
        {EXAMS.map((e) => (
          <button key={e} onClick={() => setExam(e)} disabled={rating}
            className={`chip whitespace-nowrap !px-3.5 !py-2 !text-[13px] border ${exam === e ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>
            {EXAM_LABEL[e]}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
      ) : items.length === 0 ? (
        <div className="card p-10"><Empty text={`${EXAM_LABEL[exam]} 暂无待学词条，去写作或换个词库吧`} /></div>
      ) : finished ? (
        <div className="card p-8 text-center animate-pop">
          <div className="text-5xl mb-3">🎉</div>
          <h2 className="text-xl font-extrabold text-slate-900">本轮完成！</h2>
          <p className="muted mt-1">共复习 {session.done} 个词，记得 {session.good} 个，需巩固 {session.again} 个</p>
          <div className="flex justify-center gap-2 mt-6">
            <button onClick={() => load(exam)} className="btn-primary">再来一轮</button>
            <button onClick={() => nav('/word-sentence')} className="btn-ghost">去练词连句</button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3 mb-4">
            <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-brand-400 to-brand-600 rounded-full transition-all" style={{ width: `${progress}%` }} />
            </div>
            <span className="text-xs text-slate-400 font-medium">{idx + 1} / {items.length}</span>
          </div>

          <div className="flip-card select-none" onClick={() => setFlipped((f) => !f)}>
            <div className={`flip-inner relative ${flipped ? 'flipped' : ''}`} style={{ minHeight: 320 }}>
              {/* 正面 */}
              <div className="flip-face card p-8 min-h-[320px] flex flex-col items-center justify-center cursor-pointer">
                <div className="flex gap-1.5 mb-4">
                  {cur.isReview && <span className="chip bg-amber-50 text-amber-600">复习</span>}
                  {cur.tags?.slice(0, 2).map((t) => <span key={t} className="chip bg-brand-50 text-brand-600">{t}</span>)}
                  {cur.freq != null && <span className="chip bg-slate-100 text-slate-500">真题 {cur.freq} 次</span>}
                </div>
                <div className="text-4xl md:text-5xl font-extrabold text-slate-900 tracking-tight text-center break-all">{cur.word}</div>
                {cur.phonetic && <div className="text-slate-400 mt-3 text-lg">/{cur.phonetic.replace(/^\/|\/$/g, '')}/</div>}
                {cur.pos && <div className="text-brand-500 font-semibold mt-1">{cur.pos}</div>}
                <button onClick={speakWord} className="btn-ghost mt-3 !py-1.5 !px-3 text-xs">🔊 发音</button>
                <div className="mt-8 text-xs text-slate-300 flex items-center gap-1"><Icon name="arrow" className="w-3.5 h-3.5 rotate-90" />点击卡片查看释义</div>
              </div>
              {/* 背面 */}
              <div className="flip-face flip-back card p-8 min-h-[320px] absolute inset-0 flex flex-col cursor-pointer bg-slate-50/50">
                <div className="text-2xl font-extrabold text-slate-900">{cur.word} {cur.phonetic && <span className="text-slate-400 text-base font-normal">/{cur.phonetic}/</span>}</div>
                <div className="mt-4 text-[15px] text-slate-700 leading-relaxed overflow-y-auto flex-1">
                  {cur.meaning || '（暂无释义）'}
                  {cur.related && <div className="mt-3 text-sm text-brand-600 bg-brand-50 rounded-lg p-2.5">{cur.related}</div>}
                </div>
                <button onClick={(e) => { e.stopPropagation(); nav(`/word-sentence?word=${cur.id}`) }}
                  className="btn-soft self-start mt-3 !py-2"><Icon name="layers" className="w-4 h-4" />用它造句（词连句）</button>
                <button onClick={(e) => { e.stopPropagation(); openMeta() }}
                  className="btn-ghost self-start mt-2 !py-2 text-xs">{metaLoading ? <Spinner className="w-3.5 h-3.5" /> : <Icon name="book" className="w-4 h-4" />}词典详情（音标/例句/词族）</button>
              </div>
            </div>
          </div>

          {meta?.meta && meta.word?.id === cur.id && (
            <div className="card p-5 mt-4 animate-fade-up">
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <span className="text-sm font-bold text-slate-800">词典详情</span>
                {meta.meta.cefr && <span className="chip bg-brand-50 text-brand-600">CEFR {meta.meta.cefr}</span>}
                {meta.meta.topic && <span className="chip bg-slate-100 text-slate-500">{meta.meta.topic}</span>}
                {meta.word?.exam && <span className="chip bg-violet-50 text-violet-600">{EXAM_LABEL[meta.word.exam] || meta.word.exam}</span>}
                {meta.word?.tags?.map((t: string) => <span key={t} className="chip bg-amber-50 text-amber-600">{t}</span>)}
                {meta.word?.freq != null && <span className="chip bg-slate-100 text-slate-500">真题 {meta.word.freq} 次</span>}
              </div>
              {(meta.meta.uk || meta.meta.us) && <div className="text-slate-400 text-sm mb-2">英 {meta.meta.uk} · 美 {meta.meta.us}</div>}
              {meta.meta.senses?.length > 0 && <div className="mb-2"><div className="text-xs text-slate-400 mb-1">释义</div><div className="space-y-0.5">{meta.meta.senses.map((s: any, i: number) => <div key={i} className="text-sm text-slate-700"><span className="text-brand-500 mr-1">{s.pos}</span>{s.zh}</div>)}</div></div>}
              {meta.meta.examples?.length > 0 && <div className="mb-2"><div className="text-xs text-slate-400 mb-1">例句</div><div className="space-y-1">{meta.meta.examples.map((e: any, i: number) => <div key={i} className="text-sm text-slate-700">{e.en}</div>)}</div></div>}
              {meta.meta.family?.length > 0 && <div className="mb-2"><div className="text-xs text-slate-400 mb-1">词族</div><div className="flex flex-wrap gap-1.5">{meta.meta.family.map((f: string, i: number) => <span key={i} className="chip bg-slate-100 text-slate-600">{f}</span>)}</div></div>}
              {meta.meta.collocations?.length > 0 && <div className="mb-2"><div className="text-xs text-slate-400 mb-1">搭配</div><div className="flex flex-wrap gap-1.5">{meta.meta.collocations.map((c: string, i: number) => <span key={i} className="chip bg-brand-50 text-brand-600">{c}</span>)}</div></div>}
              {meta.meta.tip && <div className="text-xs text-amber-600 bg-amber-50 rounded-lg p-2 mt-1">{meta.meta.tip}</div>}
            </div>
          )}
          {meta && !meta.meta && meta.word?.id === cur.id && (
            <div role="status" className="card p-5 mt-4 text-sm text-slate-500">
              暂无词典扩展数据。可先参考词卡释义，稍后再查看例句、词族和搭配。
            </div>
          )}

          {flipped ? (
            <div className="grid grid-cols-4 gap-2 mt-4 animate-fade-up">
              {RATINGS.map((x) => (
                <button key={x.r} disabled={rating} onClick={() => rate(x.r)}
                  className={`rounded-xl border py-3 text-center transition active:scale-95 ${x.cls}`}>
                  <div className="font-bold text-sm">{x.label}</div>
                  <div className="text-[10px] opacity-70 mt-0.5 hidden sm:block">{x.hint}</div>
                </button>
              ))}
            </div>
          ) : (
            <button onClick={() => setFlipped(true)} className="btn-primary w-full mt-4 !py-3">翻看释义</button>
          )}
        </>
      )}
    </div>
  )
}
