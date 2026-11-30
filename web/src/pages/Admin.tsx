import { useEffect, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, StatCard, toast } from '../components/ui'

export default function Admin() {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  const [ov, setOv] = useState<any>(null)
  const [users, setUsers] = useState<any[]>([])
  const [content, setContent] = useState<any>(null)
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)

  async function loadUsers(keyword = '') {
    const d = await api.get(`/admin/users?limit=20&q=${encodeURIComponent(keyword)}`)
    setUsers(d.items)
  }
  useEffect(() => {
    Promise.all([api.get('/admin/overview'), api.get('/admin/content'), api.get('/admin/users?limit=20')])
      .then(([o, c, u]) => { setOv(o); setContent(c); setUsers(u.items) })
      .catch(() => {}).finally(() => setLoading(false))
  }, [])

  async function toggleRole(u: any) {
    try {
      const role = u.role === 'admin' ? 'user' : 'admin'
      await api.post(`/admin/users/${u.id}/role`, { role })
      toast(`已${role === 'admin' ? '设为' : '取消'}管理员`)
      loadUsers(q)
    } catch (e: any) { toast(e.message, 'err') }
  }

  if (loading) return <div className="min-h-screen grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
  if (!ov) return null
  const maxUsage = Math.max(1, ...ov.featureUsage.map((f: any) => f.total))
  const maxAi = Math.max(1, ...ov.trend.map((t: any) => t.ai))

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-100">
        <div className="max-w-7xl mx-auto px-5 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white grid place-items-center font-black">A</div>
            <div><div className="font-extrabold text-slate-900 leading-tight">后台管理面板</div><div className="text-[10.5px] text-slate-400">British Flow Through · Admin</div></div>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/home" className="btn-ghost !py-2 text-sm">返回前台</Link>
            <button onClick={async () => { await logout(); nav('/login') }} className="btn-danger !py-2 text-sm">退出</button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-5 py-6 space-y-6">
        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard icon="user" label="注册用户" value={ov.kpi.users} unit="人" />
          <StatCard icon="flame" label="今日活跃" value={ov.kpi.activeToday} unit="人" tone="flame" />
          <StatCard icon="bot" label="本月 AI 用量" value={ov.kpi.aiMonth} unit="次" tone="violet" />
          <StatCard icon="target" label="有效会员" value={ov.kpi.members} unit="人" tone="green" />
          <StatCard icon="chart" label="今日 AI 调用" value={ov.kpi.aiToday} tone="brand" />
          <StatCard icon="sparkles" label="累计发放积分" value={ov.kpi.pointsIssued} tone="violet" />
          <StatCard icon="clock" label="用户积分余额" value={ov.kpi.pointsBalance} tone="brand" />
          <StatCard icon="layers" label="会员营收(模拟)" value={`¥${ov.kpi.revenueMock}`} tone="green" />
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          {/* 功能用量 */}
          <div className="card p-5 lg:col-span-1">
            <div className="section-title mb-4">本月功能用量（{ov.month}）</div>
            <div className="space-y-3">
              {ov.featureUsage.map((f: any) => (
                <div key={f.feature}>
                  <div className="flex justify-between text-xs mb-1"><span className="text-slate-600">{f.name}</span><span className="font-bold text-slate-800">{f.total} <span className="text-slate-400 font-normal">· 超{f.costPoints}分/次</span></span></div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-brand-500" style={{ width: `${(f.total / maxUsage) * 100}%` }} /></div>
                </div>
              ))}
            </div>
          </div>

          {/* 趋势 */}
          <div className="card p-5 lg:col-span-2">
            <div className="section-title mb-4">近 14 天 AI 调用趋势</div>
            <div className="flex items-end justify-between gap-1.5 h-40">
              {ov.trend.map((t: any) => (
                <div key={t.date} className="flex-1 flex flex-col items-center gap-1">
                  <div className="w-full flex items-end justify-center" style={{ height: 120 }}><div className="w-full max-w-[22px] rounded-t-md bg-gradient-to-t from-brand-600 to-brand-300" style={{ height: `${Math.max(3, (t.ai / maxAi) * 100)}%` }} title={`${t.date} · AI ${t.ai}`} /></div>
                  <span className="text-[9px] text-slate-300">{t.date.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 用户表 */}
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
            <div className="section-title">用户管理 <span className="text-sm font-normal text-slate-400">共 {ov.kpi.users} 人</span></div>
            <div className="flex gap-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadUsers(q)} placeholder="搜索邮箱/昵称" className="input !py-2 !w-48" />
              <button onClick={() => loadUsers(q)} className="btn-ghost !py-2">搜索</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-100">
                <th className="py-2 pr-3">ID</th><th className="py-2 pr-3">用户</th><th className="py-2 pr-3">目标</th><th className="py-2 pr-3">会员</th><th className="py-2 pr-3">积分</th><th className="py-2 pr-3">今日AI</th><th className="py-2 pr-3">已学词</th><th className="py-2 pr-3">注册</th><th className="py-2">操作</th>
              </tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-slate-50 last:border-0">
                    <td className="py-2.5 pr-3 text-slate-400">{u.id}</td>
                    <td className="py-2.5 pr-3"><div className="font-semibold text-slate-800">{u.nickname || '-'}</div><div className="text-[11px] text-slate-400">{u.email}{u.role === 'admin' && <span className="ml-1 chip bg-slate-800 text-white !py-0 !px-1.5">管理员</span>}</div></td>
                    <td className="py-2.5 pr-3 text-slate-500">{u.examGoal ? EXAM_LABEL[u.examGoal] : '-'}</td>
                    <td className="py-2.5 pr-3">{u.member === 'member' ? <span className="chip bg-amber-50 text-amber-600">会员</span> : <span className="chip bg-slate-100 text-slate-500">免费</span>}</td>
                    <td className="py-2.5 pr-3 font-semibold text-slate-700">{u.points}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{u.aiToday}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{u.learned}</td>
                    <td className="py-2.5 pr-3 text-[11px] text-slate-400">{u.createdAt}</td>
                    <td className="py-2.5"><button onClick={() => toggleRole(u)} className="text-xs text-brand-600 font-semibold">{u.role === 'admin' ? '取消管理员' : '设为管理员'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 内容 */}
        <div className="grid md:grid-cols-3 gap-4">
          <div className="card p-5"><div className="text-xs text-slate-400">词库总量</div><div className="text-3xl font-extrabold text-slate-900 mt-1">{content?.words?.toLocaleString()}</div>
            <div className="mt-3 flex flex-wrap gap-1.5">{content?.byExam?.map((e: any) => <span key={e.exam} className="chip bg-slate-100 text-slate-500">{EXAM_LABEL[e.exam] || e.exam} {e.c}</span>)}</div></div>
          <div className="card p-5"><div className="text-xs text-slate-400">听力语料</div><div className="text-3xl font-extrabold text-slate-900 mt-1">{content?.listening}</div><div className="text-xs text-slate-400 mt-3">三套口音 TTS 朗读</div></div>
          <div className="card p-5"><div className="text-xs text-slate-400">写作题库</div><div className="text-3xl font-extrabold text-slate-900 mt-1">{content?.prompts}</div><div className="text-xs text-slate-400 mt-3">句子 / 段落 / 作文分级</div></div>
        </div>
        <div className="text-center text-xs text-slate-400 pb-6">管理员：{user?.email} · 数据为实时统计</div>
      </main>
    </div>
  )
}
