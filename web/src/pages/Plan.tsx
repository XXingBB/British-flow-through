import { costSuffix } from '../featureCosts'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast } from '../components/ui'

const TYPE_META: Record<string, { icon: string; label: string; cls: string; to: string }> = {
  vocab: { icon: 'book', label: '词汇', cls: 'bg-brand-50 text-brand-600', to: '/vocab' },
  sentence: { icon: 'layers', label: '词连句', cls: 'bg-violet-50 text-violet-600', to: '/word-sentence' },
  writing: { icon: 'pen', label: '写作', cls: 'bg-emerald-50 text-emerald-600', to: '/writing' },
  listening: { icon: 'ear', label: '听力', cls: 'bg-amber-50 text-amber-600', to: '/listening' },
  speaking: { icon: 'bot', label: '口语', cls: 'bg-rose-50 text-rose-500', to: '/speaking' },
  grammar: { icon: 'layers', label: '语法', cls: 'bg-indigo-50 text-indigo-600', to: '/grammar' },
}
const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export default function Plan() {
  const { user } = useAuth()
  const nav = useNavigate()
  const [plan, setPlan] = useState<any>(null)
  const [createdAt, setCreatedAt] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.get('/plan/current').then((d) => { setPlan(d.plan); setCreatedAt(d.createdAt) }).catch(() => {}).finally(() => setLoading(false))
  }, [])

  async function generate() {
    setBusy(true)
    try {
      const d = await api.post('/plan/generate')
      setPlan(d.plan); setCreatedAt(new Date().toISOString())
      toast('已为你生成本周学习计划')
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }

  const today = WD[new Date().getDay()]

  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">AI 学习规划</h1>
          <p className="muted mt-0.5">基于你的目标与学习数据，生成一周可执行计划</p>
        </div>
        <button onClick={generate} disabled={busy} className="btn-primary shrink-0">
          {busy ? <><Spinner className="w-4 h-4" />生成中…</> : <><Icon name="sparkles" className="w-4 h-4" />{plan ? '重新生成' : '生成计划'}{costSuffix('plan')}</>}
        </button>
      </div>

      {!plan ? (
        <div className="card p-10 text-center">
          <div className="text-5xl mb-3">🗓️</div>
          <div className="text-lg font-bold text-slate-900">还没有学习计划</div>
          <p className="muted mt-1 max-w-md mx-auto">AI 会根据你的目标考试「{user?.examGoal ? EXAM_LABEL[user.examGoal] : '—'}」、词汇掌握度与写作水平，安排每天 30–60 分钟的学习任务。</p>
          <button onClick={generate} disabled={busy} className="btn-primary mt-5">{busy ? <Spinner className="w-4 h-4" /> : <>{'一键生成本周计划'}{costSuffix('plan')}</>}</button>
        </div>
      ) : (
        <>
          <div className="card p-5 bg-gradient-to-br from-brand-600 to-indigo-800 text-white border-0 relative overflow-hidden">
            <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/10 blur-2xl" />
            <div className="relative">
              <div className="flex items-center gap-2 text-white/70 text-xs mb-1"><Icon name="target" className="w-4 h-4" />本周目标 · {plan.source === 'ai' ? 'AI 生成' : '规则生成'}</div>
              <div className="text-lg font-extrabold leading-relaxed">{plan.weekGoal}</div>
              <div className="flex flex-wrap gap-2 mt-3">
                {(plan.focus || []).map((f: string) => <span key={f} className="chip bg-white/15 text-white">{f}</span>)}
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(plan.days || []).map((d: any) => {
              const isToday = d.day === today
              return (
                <div key={d.day} className={`card p-4 min-w-0 ${isToday ? 'ring-2 ring-brand-400' : ''}`}>
                  <div className="flex items-center justify-between mb-2">
                    <span className={`font-bold ${isToday ? 'text-brand-600' : 'text-slate-800'}`}>{d.day}</span>
                    {isToday && <span className="chip bg-brand-50 text-brand-600">今天</span>}
                  </div>
                  <div className="text-[11px] text-slate-400 mb-2.5">{d.focus}</div>
                  <div className="space-y-2">
                    {(d.tasks || []).map((t: any, i: number) => {
                      const meta = TYPE_META[t.type] || TYPE_META.vocab
                      return (
                        <button key={i} onClick={() => nav(t.to || meta.to)} className="w-full flex items-center gap-2 rounded-lg bg-slate-50 hover:bg-slate-100 p-2 text-left min-w-0">
                          <span className={`w-7 h-7 shrink-0 rounded-lg grid place-items-center ${meta.cls}`}><Icon name={meta.icon} className="w-4 h-4" /></span>
                          <span className="text-[12.5px] text-slate-700 leading-tight flex-1 min-w-0">{t.title}</span>
                          <span className="text-[10px] text-slate-400 shrink-0">{t.minutes}′</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>

          {plan.tips?.length > 0 && (
            <div className="card p-5">
              <div className="section-title mb-2 flex items-center gap-2"><Icon name="sparkles" className="w-4 h-4 text-brand-500" />学习建议</div>
              <ul className="text-sm text-slate-600 space-y-1.5">{plan.tips.map((t: string, i: number) => <li key={i} className="flex gap-2"><span className="text-brand-400">•</span>{t}</li>)}</ul>
            </div>
          )}
          {createdAt && <div className="text-center text-xs text-slate-400">生成时间：{createdAt}</div>}
        </>
      )}
    </div>
  )
}
