import { useEffect, useRef, useState } from 'react'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast } from '../components/ui'
import { getBrowserSpeechRecognition, useSpeechPlayback } from '../mobileSpeech'
import type { BrowserSpeechRecognition } from '../mobileSpeech'
import { isNativeApp } from '../platform'

const EXAMS = ['cet4', 'cet6', 'kaoyan', 'toefl', 'ielts']
const ACCENTS = [
  { key: 'uk', name: '英式', lang: 'en-GB', flag: '🇬🇧' },
  { key: 'us', name: '美式', lang: 'en-US', flag: '🇺🇸' },
  { key: 'au', name: '澳式', lang: 'en-AU', flag: '🇦🇺' },
  { key: 'in', name: '印度', lang: 'en-IN', flag: '🇮🇳' },
  { key: 'std', name: '标准', lang: 'en', flag: '🌐' },
]
const RATES = [0.75, 0.9, 1.0, 1.2]
const accentKey = (accent?: string) => accent === 'american' ? 'us' : accent === 'british' ? 'uk' : 'std'

export default function Listening() {
  const { user } = useAuth()
  const [exam, setExam] = useState(user?.examGoal && EXAMS.includes(user.examGoal) ? user.examGoal : 'cet4')
  const [accent, setAccent] = useState(accentKey(user?.accent))
  const [rate, setRate] = useState(0.9)
  const [hideSub, setHideSub] = useState(false)
  const [items, setItems] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [sel, setSel] = useState(0)
  const [recog, setRecog] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [result, setResult] = useState<any>(null)
  const recRef = useRef<BrowserSpeechRecognition | null>(null)
  const startRef = useRef(0)
  const { play, stop, playingText } = useSpeechPlayback()
  const Recognition = getBrowserSpeechRecognition()

  useEffect(() => {
    let active = true
    stopAudio()
    setLoading(true); setLoadError(''); setItems([])
    api.get(`/listening/list?exam=${exam}`).then((d) => { if (active) { setItems(d.items); setSel(0); setResult(null); setTranscript('') } }).catch((e) => { if (active) setLoadError(e.message || '听力语料加载失败') }).finally(() => { if (active) setLoading(false) })
    return () => { active = false; stopAudio() }
  }, [exam, reload])
  useEffect(() => { setAccent(accentKey(user?.accent)) }, [user?.accent])

  const cur = items[sel]
  const lang = ACCENTS.find((a) => a.key === accent)!.lang

  function stopAudio() {
    stop()
    const current = recRef.current
    recRef.current = null
    if (current) { current.onresult = null; current.onend = null; current.onerror = null; try { current.abort() } catch {} }
    setRecog(false)
  }

  function speak(text: string) {
    if (playingText === text) {
      stop()
      return
    }
    if (recRef.current) stopAudio()
    void play(text, lang, rate)
  }

  function startRecog() {
    if (recRef.current || !Recognition || !cur) return
    stop()
    const r = new Recognition()
    const sourceText = cur.en
    r.lang = lang
    r.interimResults = true
    r.continuous = false
    let finalText = ''
    r.onresult = (e) => {
      let txt = ''
      for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript
      finalText = txt
      setTranscript(txt)
    }
    r.onerror = () => { if (recRef.current !== r) return; recRef.current = null; setRecog(false); toast('识别失败，请重试', 'err') }
    r.onend = () => {
      if (recRef.current !== r) return
      recRef.current = null
      setRecog(false)
      if (finalText) scoreIt(sourceText, finalText, (Date.now() - startRef.current) / 1000)
    }
    recRef.current = r
    startRef.current = Date.now()
    setTranscript(''); setResult(null); setRecog(true)
    try { r.start() } catch { recRef.current = null; setRecog(false); toast('无法启动语音识别，请检查浏览器权限', 'err') }
  }

  function scoreIt(source: string, trans: string, dur = 0) {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean)
    const target = norm(source)
    const said = norm(trans)
    const n = target.length, m = said.length
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) dp[i][j] = target[i - 1] === said[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])
    const ok = new Array(n).fill(false)
    let i = n, j = m
    while (i > 0 && j > 0) {
      if (target[i - 1] === said[j - 1]) { ok[i - 1] = true; i--; j-- }
      else if (dp[i - 1][j] >= dp[i][j - 1]) i--
      else j--
    }
    const matched = ok.filter(Boolean).length
    const accuracy = n ? matched / n : 0
    const extra = Math.max(0, m - matched)
    const wpm = dur > 0 ? Math.round((m / dur) * 60) : 0
    const score = Math.max(0, Math.min(100, Math.round(accuracy * 100 - Math.min(25, extra * 6))))
    setResult({ score, matched, total: n, accuracy: Math.round(accuracy * 100), fluency: wpm, extra, words: target.map((w, k) => ({ w, ok: ok[k] })) })
  }

  return (
    <div className="animate-fade-up space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">{Recognition ? '听力精听 · 跟读' : '听力精听'}</h1>
        <p className="muted mt-0.5">{Recognition ? '五种口音 · 变速播放 · 字幕遮挡 · 逐句跟读评分' : '口音选择 · 变速播放 · 字幕遮挡'}</p>
      </div>

      {/* 控制条 */}
      <div className="card p-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1.5">
          {EXAMS.map((e) => (
            <button key={e} onClick={() => setExam(e)} className={`chip !px-3 !py-1.5 border ${exam === e ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>{EXAM_LABEL[e]}</button>
          ))}
        </div>
        <div className="h-5 w-px bg-slate-200 hidden sm:block" />
        <div className="flex flex-wrap gap-1.5">
          {ACCENTS.map((a) => (
            <button key={a.key} onClick={() => { stopAudio(); setAccent(a.key) }} className={`chip !px-2.5 !py-1.5 border ${accent === a.key ? 'bg-brand-50 text-brand-700 border-brand-300' : 'bg-white text-slate-500 border-slate-200'}`}>{a.flag} {a.name}</button>
          ))}
        </div>
        <div className="h-5 w-px bg-slate-200 hidden sm:block" />
        <div className="flex gap-1">
          {RATES.map((r) => (
            <button key={r} onClick={() => setRate(r)} className={`chip !px-2 !py-1.5 border ${rate === r ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-500 border-slate-200'}`}>{r}x</button>
          ))}
        </div>
        <button onClick={() => setHideSub(!hideSub)} className={`chip !px-3 !py-1.5 border ml-auto ${hideSub ? 'bg-amber-50 text-amber-600 border-amber-200' : 'bg-white text-slate-500 border-slate-200'}`}>
          {hideSub ? '字幕已遮挡' : '字幕显示'}
        </button>
      </div>

      {loading ? <div className="py-20 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div> : loadError ? <div role="alert" className="card p-6 text-rose-600">{loadError}<button onClick={() => setReload((n) => n + 1)} className="btn-ghost mt-3">重试</button></div> : !items.length ? <div className="card p-8 text-slate-500">{EXAM_LABEL[exam]}暂无听力语料，请选择其他考试。</div> : (
        <div className="grid lg:grid-cols-3 gap-4">
          {/* 句子列表 */}
          <div className="lg:col-span-2 space-y-2">
            {items.map((it, i) => (
              <div key={it.id} onClick={() => { stopAudio(); setSel(i); setResult(null); setTranscript('') }}
                className={`card p-3.5 cursor-pointer transition border-2 min-w-0 ${i === sel ? 'border-brand-500 bg-brand-50/40' : 'border-transparent hover:shadow-md'}`}>
                <div className="flex items-start gap-3">
                  <button onClick={(e) => { e.stopPropagation(); speak(it.en) }} aria-label={playingText === it.en ? '停止播放' : `播放${it.title}`} className="w-9 h-9 shrink-0 rounded-xl bg-brand-600 text-white grid place-items-center hover:bg-brand-700">
                    {playingText === it.en ? '■' : '▶'}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1"><span className="chip bg-slate-100 text-slate-500">{it.title}</span></div>
                    <div className="text-[15px] text-slate-800 leading-relaxed break-words">{hideSub ? '••••••••••••' : it.en}</div>
                    {!hideSub && <div className="text-xs text-slate-400 mt-1">{it.zh}</div>}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 跟读练习 */}
          <div className="lg:col-span-1">
            <div className="card p-5 lg:sticky lg:top-6">
              <div className="flex items-center gap-2 text-brand-600 font-bold mb-3"><Icon name="ear" className="w-5 h-5" />{Recognition ? '精听跟读' : '逐句精听'}</div>
              {cur ? (
                <>
                  <div className="text-[15px] text-slate-800 leading-relaxed bg-slate-50 rounded-xl p-3">{hideSub ? '原文已遮挡，请先听音频。' : cur.en}</div>
                  <div className="flex gap-2 mt-3">
                    <button onClick={() => speak(cur.en)} className="btn-primary flex-1 !py-2.5">{playingText === cur.en ? '停止播放' : '播放'}</button>
                    {Recognition && <button onClick={startRecog} disabled={recog} className={`btn flex-1 !py-2.5 ${recog ? 'bg-rose-500 text-white' : 'btn-soft'}`}>{recog ? '🎙 识别中…' : '🎤 跟读'}</button>}
                  </div>
                  {(transcript || result) && (
                    <div className="mt-3 animate-fade-up">
                      <div className="text-xs text-slate-400 mb-1">识别结果</div>
                      <div className="text-sm text-slate-700 bg-white border border-slate-100 rounded-lg p-2.5 min-h-[40px]">{transcript || '（未识别到语音）'}</div>
                      {result && (
                        <div className="mt-3">
                          <div className="flex items-center gap-3">
                            <div className={`w-14 h-14 rounded-2xl grid place-items-center font-extrabold ${result.score >= 80 ? 'bg-emerald-50 text-emerald-600' : result.score >= 60 ? 'bg-brand-50 text-brand-600' : 'bg-amber-50 text-amber-600'}`}>{result.score}</div>
                            <div className="text-sm text-slate-500">准确度 <b className="text-slate-800">{result.accuracy}%</b> · 命中 {result.matched}/{result.total}<br /><span className="text-xs text-slate-400">语速 {result.fluency} WPM · 多余词 {result.extra}</span></div>
                          </div>
                          {!hideSub && result.words?.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {result.words.map((w: any, k: number) => <span key={k} className={`text-sm px-1.5 py-0.5 rounded ${w.ok ? 'text-emerald-600 bg-emerald-50' : 'text-rose-500 bg-rose-50 line-through'}`}>{w.w}</span>)}
                            </div>
                          )}
                          <button onClick={() => speak(cur.en)} className="btn-ghost w-full mt-3 !py-2">再听一遍原句</button>
                        </div>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-slate-500 mt-3 leading-relaxed">
                    {Recognition
                      ? '跟读评分以浏览器转写为依据，仅供练习参考。'
                      : isNativeApp
                        ? '可以边听边跟读。App 暂未开放跟读评分，播放口音取决于设备已安装的英语语音。'
                        : '当前浏览器可进行听力练习。需要跟读评分时，请使用支持语音识别的浏览器。'}
                  </p>
                </>
              ) : <div className="muted">请选择左侧句子</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
