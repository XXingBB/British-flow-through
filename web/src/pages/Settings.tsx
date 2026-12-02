import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast } from '../components/ui'
import { getReminder, enableReminder, disableReminder } from '../platform/notifications'

const EXAMS = ['cet4', 'cet6', 'kaoyan', 'toefl', 'ielts']
const ACCENTS = [
  { key: 'british', name: '英式发音' }, { key: 'american', name: '美式发音' }, { key: 'standard', name: '标准英语' },
]

export default function Settings() {
  const { user, setUser, logout } = useAuth()
  const nav = useNavigate()
  const [nickname, setNickname] = useState(user?.nickname || '')
  const [examGoal, setExamGoal] = useState(user?.examGoal || 'cet4')
  const [targetScore, setTargetScore] = useState(user?.targetScore || '')
  const [examDate, setExamDate] = useState(user?.examDate || '')
  const [accent, setAccent] = useState(user?.accent || 'standard')
  const [busy, setBusy] = useState(false)
  const [sys, setSys] = useState<any>(null)
  const [rem, setRem] = useState<any>(getReminder())
  const [remBusy, setRemBusy] = useState(false)

  useEffect(() => { api.get('/system/status').then(setSys).catch(() => {}) }, [])

  async function save() {
    setBusy(true)
    try {
      const d = await api.put('/user/profile', { nickname, examGoal, targetScore, examDate, accent })
      setUser(d.user)
      toast('已保存')
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }

  async function saveReminder() {
    setRemBusy(true)
    try {
      if (rem.enabled) {
        const r = await enableReminder(Number(rem.hour), Number(rem.minute))
        if (!r.ok) toast(r.reason === 'permission' ? '未获得通知权限' : '当前环境不支持本地提醒', 'err')
        else toast(r.webFallback ? '已保存偏好（网页不能后台定时，安装 App 后生效）' : '每日提醒已开启')
      } else {
        await disableReminder(); toast('已关闭提醒')
      }
      setRem(getReminder())
    } finally { setRemBusy(false) }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5 animate-fade-up">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">设置</h1>
        <p className="muted mt-0.5">个人资料 · 学习目标 · 口音偏好</p>
      </div>

      {/* 账号 */}
      <div className="card p-5">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-brand-100 text-brand-700 grid place-items-center text-2xl font-extrabold">{(user?.nickname || 'U').slice(0, 1).toUpperCase()}</div>
          <div className="flex-1">
            <div className="text-lg font-bold text-slate-900">{user?.nickname || '同学'}</div>
            <div className="text-sm text-slate-400">{user?.email}</div>
            <div className="flex gap-2 mt-1.5">
              <span className="chip bg-emerald-50 text-emerald-600"><Icon name="check" className="w-3 h-3" />邮箱已验证</span>
              <span className="chip bg-brand-50 text-brand-600">{user?.examGoal ? EXAM_LABEL[user.examGoal] : '未设目标'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 学习目标 */}
      <div className="card p-5 space-y-4">
        <div className="section-title">学习目标与偏好</div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="settings-nickname" className="label">昵称</label>
            <input id="settings-nickname" name="nickname" autoComplete="nickname" maxLength={80} className="input" value={nickname} onChange={(e) => setNickname(e.target.value)} />
          </div>
          <div>
            <label htmlFor="settings-exam" className="label">目标考试</label>
            <select id="settings-exam" className="input" value={examGoal} onChange={(e) => setExamGoal(e.target.value)}>
              {EXAMS.map((e) => <option key={e} value={e}>{EXAM_LABEL[e]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="settings-target" className="label">目标分数</label>
            <input id="settings-target" inputMode="decimal" className="input" value={targetScore} onChange={(e) => setTargetScore(e.target.value)} placeholder="如：六级 500 / 雅思 6.5" />
          </div>
          <div>
            <label htmlFor="settings-date" className="label">考试日期</label>
            <input id="settings-date" className="input" type="date" value={examDate || ''} onChange={(e) => setExamDate(e.target.value)} />
          </div>
        </div>
        <fieldset>
          <legend className="label">偏好口音</legend>
          <div className="grid grid-cols-3 gap-2">
            {ACCENTS.map((a) => (
              <button type="button" key={a.key} aria-pressed={accent === a.key} onClick={() => setAccent(a.key)} className={`rounded-xl border py-2.5 text-sm font-semibold transition ${accent === a.key ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-500'}`}>{a.name}</button>
            ))}
          </div>
        </fieldset>
        <button onClick={save} disabled={busy} className="btn-primary">{busy ? <Spinner className="w-4 h-4" /> : '保存设置'}</button>
      </div>

      {/* 全部功能 */}
      <div className="card p-5">
        <div className="section-title mb-3">全部功能</div>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {[['/assessment', '能力测评'], ['/mock', '模考'], ['/grammar', '语法图谱'], ['/wrong', '错题本'], ['/translation', '英译汉'], ['/corpus', '语料库'], ['/community', '社区'], ['/packs', '行业词包'], ['/offline-vocab', '离线背词'], ['/word-sentence', '词连句'], ['/listening', '听力'], ['/speaking', '口语'], ['/plan', '学习规划'], ['/rewards', '积分中心'], ['/stats', '数据']].map(([to, label]) => (
            <button key={to} onClick={() => nav(to)} className="rounded-xl bg-slate-50 hover:bg-slate-100 p-3 text-xs font-medium text-slate-600 min-h-[44px]">{label}</button>
          ))}
        </div>
      </div>

      {/* 每日提醒 */}
      <div className="card p-5">
        <div className="section-title mb-1">每日学习提醒（App）</div>
        <p className="text-xs text-slate-400 mb-3">默认关闭，由你主动开启；授权后每天按设备本地时间提醒。网页版仅保存偏好，安装 App 后生效。</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={!!rem.enabled} onChange={(e) => setRem({ ...rem, enabled: e.target.checked })} /> 启用
          </label>
          <input type="time" className="input !w-32 !py-2" value={`${String(rem.hour).padStart(2, '0')}:${String(rem.minute).padStart(2, '0')}`} onChange={(e) => { const [h, m] = e.target.value.split(':').map(Number); setRem({ ...rem, hour: h, minute: m }) }} />
          <button onClick={saveReminder} disabled={remBusy} className="btn-soft !py-2">{remBusy ? <Spinner className="w-4 h-4" /> : '保存提醒设置'}</button>
          {rem.enabled && <span className="chip bg-emerald-50 text-emerald-600">已开启 {String(rem.hour).padStart(2, '0')}:{String(rem.minute).padStart(2, '0')}</span>}
        </div>
      </div>

      {/* 系统状态 */}
      <div className="card p-5">
        <div className="section-title mb-3">平台状态</div>
        <div className="grid sm:grid-cols-2 gap-2 text-sm">
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
            <span className="text-slate-500">AI 批改模型</span>
            <span className={`chip ${sys?.aiEnabled ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>{sys?.aiEnabled ? 'DeepSeek 已启用' : '规则兜底（未配 Key）'}</span>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
            <span className="text-slate-500">词库总量</span>
            <span className="font-bold text-slate-700">{sys?.words?.toLocaleString() || '-'} 条</span>
          </div>
        </div>
        {!sys?.aiEnabled && (
          <p className="text-xs text-slate-400 mt-3">提示：在 <code className="bg-slate-100 px-1 rounded">.env</code> 中配置 <code className="bg-slate-100 px-1 rounded">DEEPSEEK_API_KEY</code> 后，写作批改与 AI-BFT将切换为真正的 DeepSeek 大模型。</p>
        )}
      </div>

      {/* 关于 */}
      <div className="card p-5">
        <div className="section-title mb-2">关于 British Flow Through</div>
        <p className="text-sm text-slate-500 leading-relaxed">
          多端自适应（手机 / 平板 / PC）英语学习平台，核心教学法为「词连句」+「中译英对照写作」+「AI 逐句批改」。
          词库数据来源：四六级/考研英语真题词表（本地 PDF 加工）；致敬 ECDICT（MIT）、Word Atlas（CC BY 4.0）等开源词库。
        </p>
      </div>

      {user?.role === 'admin' && (
        <button onClick={() => nav('/admin')} className="btn-ghost w-full"><Icon name="settings" className="w-4 h-4" />进入后台管理面板</button>
      )}
      <button onClick={async () => { await logout(); nav('/login') }} className="btn-danger w-full"><Icon name="logout" className="w-4 h-4" />退出登录</button>
      <div className="h-4" />
    </div>
  )
}
