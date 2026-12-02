import { useEffect, useState } from 'react'
import { useAuth } from '../store'
import { Icon, Spinner, toast } from '../components/ui'
import { downloadPack } from '../offline/packs'
import { status, startSession, currentWord, rate, sync } from '../offline/service'

const EXAMS = ['cet4', 'cet6', 'kaoyan']
const LABEL: Record<string, string> = { cet4: '四级', cet6: '六级', kaoyan: '考研' }
const RATINGS = [
  { r: 0, label: '不认识', cls: 'bg-rose-50 text-rose-600' },
  { r: 1, label: '模糊', cls: 'bg-amber-50 text-amber-600' },
  { r: 2, label: '认识', cls: 'bg-brand-50 text-brand-600' },
  { r: 3, label: '很简单', cls: 'bg-emerald-50 text-emerald-600' },
] as const

export default function OfflineVocab() {
  const { user } = useAuth()
  const uid = user?.id || 0
  const [exam, setExam] = useState(user?.examGoal && EXAMS.includes(user.examGoal) ? user.examGoal : 'cet4')
  const [st, setSt] = useState<any>(null)
  const [word, setWord] = useState<any>(null)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [prog, setProg] = useState('')
  const [lastSync, setLastSync] = useState<any>(null)

  function refresh(ex = exam) { const s = status(uid, ex); setSt(s); setWord(currentWord(uid, ex)) }
  useEffect(() => { refresh(exam) }, [exam, uid])

  async function download() {
    setBusy('dl'); setProg('')
    try {
      const r = await downloadPack(uid, exam, (d, t) => setProg(`${d}/${t} 分片`))
      toast(`词包已下载：${r.count} 词`); refresh()
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(null); setProg('') }
  }
  function start() {
    try { startSession(uid, exam); setShow(false); refresh(); toast('已开始离线学习（本机保存）') } catch (e: any) { toast(e.message, 'err') }
  }
  function doRate(r: number) {
    rate(uid, exam, r as any); setShow(false); refresh()
  }
  async function syncNow() {
    setBusy('sync')
    try { const r = await sync(uid); setLastSync(r); toast(r.pushed ? `已同步 ${r.pushed} 条，待同步 ${r.pending}` : '没有待同步记录'); refresh() }
    catch (e: any) { toast(e.message, 'err') } finally { setBusy(null) }
  }

  const packReady = (st?.packCount || 0) > 0
  const session = st?.session
  const done = session && session.index >= session.wordIds.length

  return (
    <div className="max-w-3xl mx-auto animate-fade-up space-y-4">
      <div><h1 className="text-2xl font-extrabold text-slate-900">离线背词（B 实验）</h1><p className="muted mt-0.5">下载词包后无网可学；评分先存本机，联网后同步到账号（当前 Web 回退实现，原生将换 SQLite）</p></div>

      <div className="flex gap-2">{EXAMS.map((e) => <button key={e} onClick={() => setExam(e)} className={`chip border ${exam === e ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>{LABEL[e]}</button>)}</div>

      <div className="card p-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <div className="section-title">离线词包</div>
            <div className="text-xs text-slate-400 mt-1">{packReady ? `已下载 ${st.packCount} 词 · ${st.packVersion}` : '尚未下载该考试词包'}</div>
            {prog && <div className="text-xs text-brand-600 mt-1">{prog}</div>}
          </div>
          <div className="flex gap-2">
            <button onClick={download} disabled={busy === 'dl'} className="btn-soft !py-2">{busy === 'dl' ? <Spinner className="w-4 h-4" /> : <Icon name="layers" className="w-4 h-4" />}下载/更新词包</button>
            <button onClick={start} disabled={!packReady} className="btn-primary !py-2">开始/继续学习</button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <span className="chip bg-slate-100 text-slate-500">待同步 {st?.pending || 0} 条</span>
          <span className="chip bg-slate-100 text-slate-500">本机已学 {st?.done || 0} 词</span>
          <button onClick={syncNow} disabled={busy === 'sync' || !st?.pending} className="chip bg-brand-50 text-brand-600">{busy === 'sync' ? '同步中…' : '立即同步'}</button>
          {lastSync && <span className="chip bg-emerald-50 text-emerald-600">上次同步 {lastSync.pushed} 条 · {lastSync.outcomes?.join(',')}</span>}
        </div>
      </div>

      {session && !done && word && (
        <div className="card p-6 text-center">
          <div className="text-xs text-slate-400">第 {session.index + 1} / {session.wordIds.length} 词</div>
          <div className="text-4xl font-extrabold text-slate-900 mt-3 break-all">{word.word}</div>
          {word.phonetic && <div className="text-slate-400 mt-2">{word.phonetic}</div>}
          <button onClick={() => setShow((v) => !v)} className="btn-ghost mt-4 !py-2">{show ? '隐藏释义' : '查看释义'}</button>
          {show && <div className="mt-3 text-slate-700">{word.pos} {word.meaning}</div>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-5">
            {RATINGS.map((x) => <button key={x.r} onClick={() => doRate(x.r)} className={`rounded-xl py-3 font-semibold ${x.cls}`}>{x.label}</button>)}
          </div>
          <p className="text-[11px] text-slate-400 mt-3">评分后本机立即翻词并显示待同步，无需等待网络</p>
        </div>
      )}
      {session && done && (
        <div className="card p-8 text-center"><div className="text-4xl mb-2">🎉</div><div className="font-extrabold text-slate-900">本轮离线学习完成</div><div className="text-sm text-slate-500 mt-1">待同步 {st?.pending || 0} 条，联网后点「立即同步」</div><button onClick={start} className="btn-primary mt-4">再来一轮</button></div>
      )}
      {!session && <div className="card p-8 text-center text-slate-400 text-sm">选择考试并下载词包后，点击「开始/继续学习」</div>}
    </div>
  )
}
