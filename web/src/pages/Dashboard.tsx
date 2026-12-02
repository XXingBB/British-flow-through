import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, ProgressRing, Radar, StatCard, StatCard as _S, Spinner, toast } from '../components/ui'

interface Overview {
  learned: number; totalWords: number; dueToday: number; streak: number
  mastered: number; review: number; minutes: number; writings: number; sentences: number; aiCalls: number
  avgWriting: number; radar: Record<string, number>; last14: { date: string; minutes: number; words: number; writings: number; sentences: number }[]
  examGoal: string | null; targetScore: string | null; examDate: string | null
}

export default function Dashboard() {
  const { user } = useAuth()
  const nav = useNavigate()
  const [ov, setOv] = useState<Overview | null>(null)
  const [plan, setPlan] = useState<any>(null)
  const [assessed, setAssessed] = useState<boolean | null>(null)
  const [pred, setPred] = useState<any>(null)
  const [rec, setRec] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get<Overview>('/stats/overview').then(setOv).catch(() => {}).finally(() => setLoading(false))
    api.get('/plan/current').then((d) => setPlan(d.plan)).catch(() => {})
    api.get('/profile/summary').then((d) => { setAssessed(d.assessed); setPred(d.predict) }).catch(() => {})
    api.get('/recommend').then(setRec).catch(() => {})
  }, [])

  async function applyRec() {
    if (!rec?.items?.length) return
    try { const r = await api.post('/plan/apply-recommend', { items: rec.items }); toast('已加入学习计划，共 ' + r.added + ' 项'); nav('/plan') } catch (e: any) { toast(e.message, 'err') }
  }

  const today = ov?.last14?.[ov.last14.length - 1]
  const dayGoal = 30
  const todayPct = Math.min(100, Math.round(((today?.minutes || 0) / dayGoal) * 100))
  const maxMin = Math.max(10, ...(ov?.last14 || []).map((d) => d.minutes))

  if (loading) return <div className="py-24 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>

  const quick = [
    { icon: 'target', title: '能力测评', desc: assessed ? '已生成画像' : '快速测评', to: '/assessment', tone: 'bg-sky-50 text-sky-600' },
    { icon: 'chart', title: '模考', desc: '全真模拟 · 判分', to: '/mock', tone: 'bg-rose-50 text-rose-500' },
    { icon: 'layers', title: '语法图谱', desc: '知识点 · 前置路径', to: '/grammar', tone: 'bg-indigo-50 text-indigo-600' },
    { icon: 'book', title: '错题本', desc: '归类 · 重测', to: '/wrong', tone: 'bg-amber-50 text-amber-600' },
    { icon: 'pen', title: '英译汉', desc: '考研翻译批改', to: '/translation', tone: 'bg-rose-50 text-rose-500' },
    { icon: 'layers', title: '语料库', desc: '我的输出沉淀', to: '/corpus', tone: 'bg-slate-100 text-slate-600' },
    { icon: 'users', title: '社区', desc: '打卡排行·小组', to: '/community', tone: 'bg-teal-50 text-teal-600' },
    { icon: 'layers', title: '行业词包', desc: '商务/IT/医学…', to: '/packs', tone: 'bg-cyan-50 text-cyan-600' },
    { icon: 'book', title: '离线背词', desc: '下载词包·离线学', to: '/offline-vocab', tone: 'bg-brand-50 text-brand-600' },
    { icon: 'book', title: '词汇复习', desc: `${ov?.dueToday || 0} 个待复习`, to: '/vocab', tone: 'bg-brand-50 text-brand-600' },
    { icon: 'layers', title: '词连句', desc: '词→句→段 训练', to: '/word-sentence', tone: 'bg-violet-50 text-violet-600' },
    { icon: 'pen', title: '写作批改', desc: '中译英 + AI 批改', to: '/writing', tone: 'bg-emerald-50 text-emerald-600' },
    { icon: 'ear', title: '听力精听', desc: '多口音 · 跟读', to: '/listening', tone: 'bg-amber-50 text-amber-600' },
    { icon: 'bot', title: '口语陪练', desc: 'AI 考官对话', to: '/speaking', tone: 'bg-rose-50 text-rose-500' },
    { icon: 'target', title: '学习规划', desc: plan ? '本周计划已生成' : '生成一周计划', to: '/plan', tone: 'bg-sky-50 text-sky-600' },
    { icon: 'flame', title: '积分激励', desc: '积分 · 套餐 · 邀请', to: '/rewards', tone: 'bg-orange-50 text-orange-500' },
    { icon: 'sparkles', title: 'AI-BFT', desc: '随时答疑 · 规划', action: 'coach', tone: 'bg-indigo-50 text-indigo-600' },
  ]

  return (
    <div className="space-y-5 animate-fade-up min-w-0">
      {/* 问候 */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900">
            {greet()}，{user?.nickname || '同学'} 👋
          </h1>
          <p className="muted mt-1">
            {user?.examGoal ? <>目标：{EXAM_LABEL[user.examGoal]} {user.targetScore && `· ${user.targetScore}`}</> : '设定目标，开启你的学习之旅'}
            {user?.examDate && <span className="ml-2">· 考试日 {user.examDate}</span>}
          </p>
        </div>
        <button onClick={() => nav('/writing')} className="btn-primary hidden sm:inline-flex"><Icon name="pen" className="w-4 h-4" /> 开始今日写作</button>
      </div>

      {assessed === false && (
        <div className="card p-4 md:p-5 flex items-center gap-4 bg-gradient-to-r from-amber-50 to-white border-amber-100 animate-fade-up">
          <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-600 grid place-items-center shrink-0"><Icon name="target" /></div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-slate-900">完成首次能力测评，开启个性化学习</div>
            <div className="text-xs text-slate-500 mt-0.5">约 5–8 分钟，生成 CEFR 与词汇量估计，驱动学习计划与分数预测</div>
          </div>
          <button onClick={() => nav('/assessment')} className="btn-primary !py-2 shrink-0">开始测评</button>
        </div>
      )}
      {assessed && pred && (
        <div className="card p-3.5 flex items-center gap-3 text-sm">
          <span className="chip bg-brand-50 text-brand-600 shrink-0">分数预测</span>
          <span className="text-slate-500">当前预测 <b className="text-slate-900">{pred.predictedScore}</b> · 信度 {pred.confidence}{pred.gap != null && <> · 距目标 <b className={pred.gap >= 0 ? 'text-emerald-600' : 'text-rose-500'}>{pred.gap >= 0 ? '超出' : '还差'} {Math.abs(pred.gap)}</b></>}</span>
          <Link to="/stats" className="ml-auto text-xs text-brand-600 font-semibold shrink-0">详情</Link>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-5 min-w-0">
        {/* 左：主区 */}
        <div className="lg:col-span-2 space-y-5 min-w-0">
          {/* 今日学习 hero */}
          <div className="card p-5 md:p-6 bg-gradient-to-br from-brand-600 to-indigo-800 text-white border-0 overflow-hidden relative">
            <div className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-white/10 blur-2xl" />
            <div className="relative flex items-center gap-5 flex-wrap">
              <div className="rounded-2xl bg-white/10 backdrop-blur p-2">
                <ProgressRing value={todayPct} size={120} stroke={12} tone="green" label={`${today?.minutes || 0}′`} sub={`今日 / 目标 ${dayGoal}′`} />
              </div>
              <div className="flex-1 min-w-0 basis-44">
                <div className="text-white/70 text-sm">今日学习时长</div>
                <div className="text-2xl font-extrabold mt-0.5">{todayPct >= 100 ? '目标达成 🎉' : '继续加油 💪'}</div>
                <div className="flex flex-wrap gap-2 mt-4">
                  <button onClick={() => nav('/vocab')} className="btn bg-white text-brand-700 hover:bg-white/90 !py-2"><Icon name="book" className="w-4 h-4" />背单词</button>
                  <button onClick={() => nav('/word-sentence')} className="btn bg-white/15 text-white hover:bg-white/25 !py-2"><Icon name="layers" className="w-4 h-4" />词连句</button>
                  <button onClick={() => window.dispatchEvent(new Event('bft:open-coach'))} className="btn bg-white/15 text-white hover:bg-white/25 !py-2"><Icon name="bot" className="w-4 h-4" />问教练</button>
                </div>
              </div>
            </div>
          </div>

          {/* 统计卡 */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard icon="flame" label="连续打卡" value={ov?.streak || 0} unit="天" tone="flame" />
            <StatCard icon="book" label="已学词汇" value={ov?.learned || 0} tone="brand" />
            <StatCard icon="pen" label="写作练习" value={ov?.writings || 0} unit="篇" tone="green" />
            <StatCard icon="clock" label="累计时长" value={ov?.minutes || 0} unit="分" tone="violet" />
          </div>

          {/* 快捷入口 */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 min-w-0">
            {quick.map((q) => (
              <button key={q.title}
                onClick={() => q.action === 'coach' ? window.dispatchEvent(new Event('bft:open-coach')) : nav(q.to!)}
                className="card p-3 sm:p-4 text-left min-w-0 break-words hover:-translate-y-0.5 hover:shadow-md transition">
                <div className={`w-10 h-10 rounded-xl grid place-items-center ${q.tone}`}><Icon name={q.icon} /></div>
                <div className="font-bold text-slate-900 mt-3 text-[15px]">{q.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5 break-words">{q.desc}</div>
              </button>
            ))}
          </div>

          {/* 个性化推荐 */}
          {rec?.items?.length > 0 && (
            <div className="card p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="section-title flex items-center gap-2"><Icon name="sparkles" className="w-4 h-4 text-brand-500" />个性化推荐</div>
                <Link to="/wrong" className="text-xs text-brand-600 font-semibold">错题本</Link>
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {rec.items.map((it: any, i: number) => {
                  const label: Record<string, string> = { grammar: '语法', vocab: '词汇', mock: '模考', writing: '写作', plan: '规划' }
                  return (
                    <Link key={i} to={it.to} className="rounded-xl border border-slate-100 p-3 hover:bg-slate-50 transition min-w-0">
                      <div className="flex items-center gap-2"><span className="chip bg-brand-50 text-brand-600">{label[it.type] || it.type}</span><span className="font-semibold text-slate-800 text-sm truncate">{it.name}</span></div>
                      <div className="text-[11px] text-slate-400 mt-1 line-clamp-2">{it.reason}</div>
                    </Link>
                  )
                })}
              </div>
              <div className="mt-3 flex justify-end">
                <button onClick={applyRec} className="btn-primary !py-2">一键加入学习计划</button>
              </div>
            </div>
          )}

          {/* 近14天 */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="section-title">近 14 天学习</div>
              <span className="chip bg-slate-100 text-slate-500">总时长 {ov?.minutes || 0} 分钟</span>
            </div>
            <div className="flex items-end justify-between gap-1.5 h-32">
              {(ov?.last14 || []).map((d) => (
                <div key={d.date} className="flex-1 min-w-0 flex flex-col items-center gap-1.5 group">
                  <div className="w-full flex items-end justify-center" style={{ height: 100 }}>
                    <div className="w-full max-w-[18px] rounded-md bg-gradient-to-t from-brand-600 to-brand-300 transition-all group-hover:from-brand-700"
                      style={{ height: `${Math.max(4, (d.minutes / maxMin) * 100)}%` }} title={`${d.date} · ${d.minutes}分钟`} />
                  </div>
                  <span className="text-[9px] text-slate-400 whitespace-nowrap [writing-mode:vertical-rl] sm:[writing-mode:horizontal-tb]">{d.date.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 右：能力雷达 */}
        <div className="space-y-5 min-w-0">
          <div className="card p-5">
            <div className="flex items-center justify-between mb-2">
              <div className="section-title">能力雷达</div>
              <Link to="/stats" className="text-xs text-brand-600 font-semibold">详情</Link>
            </div>
            <Radar data={ov?.radar || {}} size={250} />
            <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
              {Object.entries({ 词汇: ov?.radar?.vocabulary, 写作: ov?.radar?.writing, 语法: ov?.radar?.grammar, 阅读: ov?.radar?.reading }).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                  <span className="text-slate-500">{k}</span><span className="font-bold text-slate-800">{v || 0}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="card p-5">
            <div className="section-title mb-3">今日任务</div>
            <div className="space-y-2.5">
              <TaskRow done={(today?.words || 0) > 0} icon="book" title="词汇复习" sub={`已完成 ${today?.words || 0} 个`} to="/vocab" />
              <TaskRow done={(today?.writings || 0) > 0} icon="pen" title="写作批改" sub={`已完成 ${today?.writings || 0} 篇`} to="/writing" />
              <TaskRow done={(today?.sentences || 0) > 0} icon="layers" title="词连句训练" sub={`今日 ${today?.sentences || 0} 次`} to="/word-sentence" />
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between mb-2">
              <div className="section-title">本周计划</div>
              <Link to="/plan" className="text-xs text-brand-600 font-semibold">详情</Link>
            </div>
            {plan ? (
              <>
                <p className="text-sm text-slate-600 leading-relaxed line-clamp-3">{plan.weekGoal}</p>
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {(plan.focus || []).slice(0, 3).map((f: string) => <span key={f} className="chip bg-brand-50 text-brand-600">{f}</span>)}
                </div>
              </>
            ) : (
              <div className="text-sm text-slate-400">还没有学习计划，<Link to="/plan" className="text-brand-600 font-semibold">去生成第一份 AI 学习计划 →</Link></div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function TaskRow({ done, icon, title, sub, to }: { done: boolean; icon: string; title: string; sub: string; to: string }) {
  return (
    <Link to={to} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3 hover:bg-slate-50 transition">
      <div className={`w-9 h-9 rounded-lg grid place-items-center ${done ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>
        {done ? <Icon name="check" className="w-4 h-4" /> : <Icon name={icon} className="w-4 h-4" />}
      </div>
      <div className="flex-1"><div className="text-sm font-semibold text-slate-800">{title}</div><div className="text-[11px] text-slate-400">{sub}</div></div>
      <Icon name="chevron" className="w-4 h-4 text-slate-300" />
    </Link>
  )
}

function greet() {
  const h = new Date().getHours()
  if (h < 6) return '夜深了'
  if (h < 12) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}
