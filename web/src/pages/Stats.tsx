import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Radar, StatCard, ProgressRing, Spinner } from '../components/ui'

export default function Stats() {
  const { user } = useAuth()
  const nav = useNavigate()
  const [ov, setOv] = useState<any>(null)
  const [pred, setPred] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    Promise.all([api.get('/stats/overview'), api.get('/predict')]).then(([overview, predict]) => { if (active) { setOv(overview); setPred(predict) } }).catch((e) => { if (active) setError(navigator.onLine ? (e.message || '学习数据加载失败') : '当前离线，暂时无法加载学习数据。请联网后重试。') }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [reload, user?.id])

  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
  if (!ov || error) return <div role="alert" className="card p-6 space-y-3"><h1 className="text-xl font-bold">学习数据看板</h1><p className="text-slate-600">{error || '学习数据暂不可用'}</p><button onClick={() => setReload((n) => n + 1)} className="btn-primary">重试</button></div>

  const maxMin = Math.max(10, ...ov.last14.map((d: any) => d.minutes))
  const unlearned = Math.max(0, ov.totalWords - ov.learned)
  const segments = [
    { key: '已掌握', val: ov.mastered, color: 'bg-emerald-500' },
    { key: '复习中', val: ov.review, color: 'bg-brand-500' },
    { key: '未学习', val: unlearned, color: 'bg-slate-200' },
  ]
  const totalSeg = segments.reduce((a, b) => a + b.val, 0) || 1

  return (
    <div className="space-y-5 animate-fade-up min-w-0">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">学习数据看板</h1>
        <p className="muted mt-0.5">六维能力画像 · 学习趋势 · 词汇掌握度</p>
      </div>

      <div className="card p-5 bg-gradient-to-br from-brand-600 to-indigo-800 text-white border-0 relative overflow-hidden">
        <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-white/70 text-sm">分数预测 · {EXAM_LABEL[user?.examGoal || 'cet4']}</div>
            <div className="text-4xl font-extrabold mt-1">{pred?.predictedScore ?? '待测评'}</div>
            <div className="text-white/70 text-xs mt-1">信度 {pred?.confidence || '低'}{pred?.target != null && <> · 目标 {pred.target}{pred.gap != null && <> · <b className={pred.gap >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{pred.gap >= 0 ? '超出' : '还差'} {Math.abs(pred.gap)}</b></>}</>}</div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center w-full sm:w-auto min-w-0">
            {[['词汇', pred?.factors?.vocabPct], ['模考', pred?.factors?.mockAvg], ['写作', pred?.factors?.writingAvg]].map(([k, v]: any) => (
              <div key={k} className="rounded-xl bg-white/10 px-2 py-2"><div className="text-white/60 text-[11px]">{k}</div><div className="text-lg font-extrabold">{v == null ? '—' : v}</div></div>
            ))}
          </div>
        </div>
        {!pred?.hasAssessment && <button onClick={() => nav('/assessment')} className="relative btn bg-white text-brand-700 hover:bg-white/90 !py-2 mt-4">先做能力测评 →</button>}
        {pred?.weak?.length > 0 && <div className="relative flex flex-wrap gap-2 mt-3">{pred.weak.map((w: any) => <button key={w.area} onClick={() => nav(w.to)} className="chip bg-white/15 text-white">{w.area} <span className="opacity-70">{w.pct}</span> · 去练 →</button>)}</div>}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon="flame" label="连续打卡" value={ov.streak} unit="天" tone="flame" />
        <StatCard icon="book" label="已学词汇" value={ov.learned} unit="个" tone="brand" />
        <StatCard icon="pen" label="写作练习" value={ov.writings} unit="篇" tone="green" />
        <StatCard icon="clock" label="累计学习" value={ov.minutes} unit="分" tone="violet" />
      </div>

      <div className="grid lg:grid-cols-2 gap-5 min-w-0">
        <div className="card p-5 min-w-0">
          <div className="section-title mb-1">六维能力雷达</div>
          <p className="text-xs text-slate-400 mb-2">听 / 说 / 读 / 写 / 词汇 / 语法</p>
          <Radar data={ov.radar} size={300} />
        </div>

        <div className="space-y-5 min-w-0">
          <div className="card p-5 min-w-0">
            <div className="section-title mb-4">词汇掌握度</div>
            <div className="flex flex-wrap items-center gap-4">
              <ProgressRing value={Math.round((ov.learned / Math.max(1, ov.totalWords)) * 100)} size={120} label={`${Math.round((ov.learned / Math.max(1, ov.totalWords)) * 100)}%`} sub="掌握进度" />
              <div className="flex-1 min-w-0 basis-28 space-y-2.5">
                {segments.map((s) => (
                  <div key={s.key}>
                    <div className="flex justify-between text-xs mb-1"><span className="text-slate-500">{s.key}</span><span className="font-bold text-slate-700">{s.val}</span></div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full ${s.color}`} style={{ width: `${(s.val / totalSeg) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-4 text-xs text-slate-400">共收录 {ov.totalWords} 个词汇，按 SM-2 算法动态调度复习。</div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between mb-3"><div className="section-title">写作水平</div><span className="chip bg-brand-50 text-brand-600">{EXAM_LABEL[user?.examGoal || 'cet4']}</span></div>
            <div className="flex items-end gap-3">
              <div className="text-4xl font-extrabold text-brand-600">{ov.avgWriting || 0}</div>
              <div className="text-sm text-slate-400 mb-1.5">平均批改得分 / 100</div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <span className="chip bg-slate-100 text-slate-500">写作 {ov.writings} 篇</span>
              <span className="chip bg-slate-100 text-slate-500">词连句 {ov.sentences} 次</span>
              <span className="chip bg-slate-100 text-slate-500">AI 调用 {ov.aiCalls} 次</span>
            </div>
          </div>
        </div>
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between mb-5"><div className="section-title">近 14 天学习趋势</div><span className="text-xs text-slate-400">单位：分钟</span></div>
        <div className="flex items-end justify-between gap-1 sm:gap-2 h-48 min-w-0">
          {ov.last14.map((d: any) => (
            <div key={d.date} className="flex-1 min-w-0 flex flex-col items-center gap-2 group">
              <div className="text-[10px] text-slate-400 opacity-0 group-hover:opacity-100">{d.minutes}</div>
              <div className="w-full flex items-end justify-center" style={{ height: 140 }}>
                <div className="w-full max-w-[26px] rounded-t-lg bg-gradient-to-t from-brand-600 to-brand-300 group-hover:from-brand-700 transition-all" style={{ height: `${Math.max(4, (d.minutes / maxMin) * 100)}%` }} />
              </div>
              <span className="text-[10px] text-slate-400 whitespace-nowrap [writing-mode:vertical-rl] sm:[writing-mode:horizontal-tb]">{d.date.slice(5)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card p-5 bg-gradient-to-br from-brand-50 to-white">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-600 text-white grid place-items-center shrink-0"><Icon name="sparkles" /></div>
          <div>
            <div className="font-bold text-slate-900 mb-1">AI 学习建议</div>
            <ul className="text-sm text-slate-600 space-y-1.5">
              <li>· 当前待复习 <b>{ov.dueToday}</b> 个词，建议今天优先完成词汇复习，巩固记忆曲线。</li>
              <li>· {ov.writings < 3 ? '写作练习偏少，建议每天完成 1 篇中译英并获取 AI 批改。' : '写作已保持不错节奏，可尝试更高等级的作文题。'}</li>
              <li>· {ov.streak > 0 ? `已连续打卡 ${ov.streak} 天，坚持就是最大的复利！` : '从今天开始打卡，养成学习习惯。'}</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
