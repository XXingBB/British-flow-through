import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast, BrandMark } from '../components/ui'
import { isNativeApp } from '../platform'

const EXAMS = [
  { key: 'cet4', desc: '词汇量要求适中，冲刺 425+' },
  { key: 'cet6', desc: '难度升级，目标 500+' },
  { key: 'kaoyan', desc: '长难句 + 翻译写作，考研党首选' },
  { key: 'toefl', desc: '留学美式英语，目标 90+' },
  { key: 'ielts', desc: '留学英式英语，目标 6.5+' },
]
const ACCENTS = [
  { key: 'british', name: '英式发音', desc: 'RP / British English', emoji: '🇬🇧' },
  { key: 'american', name: '美式发音', desc: 'General American', emoji: '🇺🇸' },
  { key: 'standard', name: '标准英语', desc: 'International / Neutral', emoji: '🌐' },
]
const defaultAccent = (exam: string) => exam === 'ielts' ? 'british' : exam === 'toefl' ? 'american' : 'standard'

export default function Onboarding() {
  const { user, setUser } = useAuth()
  const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [exam, setExam] = useState(user?.examGoal || 'cet4')
  const [target, setTarget] = useState(user?.targetScore || '')
  const [date, setDate] = useState(user?.examDate || '')
  const [accent, setAccent] = useState(user?.examGoal ? user.accent : defaultAccent(user?.examGoal || 'cet4'))
  const [accentChosen, setAccentChosen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function finish() {
    if (busy) return
    setBusy(true)
    try {
      const d = await api.post('/user/onboarding', { examGoal: exam, targetScore: target, examDate: date, accent })
      setUser(d.user)
      toast('目标已设定，开始学习吧！')
      nav('/home', { replace: isNativeApp })
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-50 to-slate-50 flex items-center justify-center p-4 py-10">
      <div className="w-full max-w-2xl">
        <div className="text-center mb-6">
          <div className="mb-3 flex justify-center"><BrandMark size={48} /></div>
          <h1 className="text-2xl font-extrabold text-slate-900">设置你的学习目标</h1>
          <p className="muted mt-1">只需 3 步，为你生成个性化学习路径</p>
        </div>

        <div className="flex items-center justify-center gap-2 mb-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`h-1.5 rounded-full transition-all ${i <= step ? 'bg-brand-600 w-10' : 'bg-slate-200 w-6'}`} />
          ))}
        </div>

        <div className="card p-6 sm:p-8 animate-fade-up">
          {step === 0 && (
            <div>
              <h2 className="section-title mb-1">你主要准备哪类考试？</h2>
              <p className="muted mb-5">系统会据此推荐默认词库与口音。</p>
              <div className="grid sm:grid-cols-2 gap-3">
                {EXAMS.map((e) => (
                  <button key={e.key} onClick={() => { setExam(e.key); if (!accentChosen) setAccent(defaultAccent(e.key)) }}
                    className={`text-left rounded-2xl border-2 p-4 transition ${exam === e.key ? 'border-brand-500 bg-brand-50/60' : 'border-slate-100 hover:border-slate-200'}`}>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{EXAM_LABEL[e.key]}</span>
                      <span className={`w-5 h-5 rounded-full border-2 grid place-items-center ${exam === e.key ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300'}`}>{exam === e.key && <Icon name="check" className="w-3 h-3" />}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">{e.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h2 className="section-title mb-1">目标分数与考试日期</h2>
              <p className="muted mb-5">用于估算学习周期与每日任务量（可随时修改）。</p>
              <div className="space-y-4">
                <div>
                  <label htmlFor="onboarding-target" className="label">目标分数</label>
                  <input id="onboarding-target" className="input" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="如：六级 500 / 考研 70 / 雅思 6.5" />
                </div>
                <div>
                  <label htmlFor="onboarding-date" className="label">考试日期</label>
                  <input id="onboarding-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
                <div className="rounded-xl bg-brand-50 text-brand-700 text-sm p-4 flex items-start gap-2">
                  <Icon name="sparkles" className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>AI-BFT会结合你的目标与当前词汇掌握度，动态调整每日学习任务。</span>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <h2 className="section-title mb-1">偏好哪种口音？</h2>
              <p className="muted mb-5">影响听力与跟读素材。可随时切换。</p>
              <div className="grid sm:grid-cols-3 gap-3">
                {ACCENTS.map((a) => (
                  <button key={a.key} onClick={() => { setAccent(a.key); setAccentChosen(true) }}
                    className={`rounded-2xl border-2 p-4 text-center transition ${accent === a.key ? 'border-brand-500 bg-brand-50/60' : 'border-slate-100 hover:border-slate-200'}`}>
                    <div className="text-3xl mb-1">{a.emoji}</div>
                    <div className="font-bold text-slate-900 text-sm">{a.name}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{a.desc}</div>
                  </button>
                ))}
              </div>
              <div className="mt-5 rounded-xl bg-slate-50 text-slate-500 text-xs p-3">雅思默认英式、托福默认美式；四六级/考研默认标准英语。</div>
            </div>
          )}

          <div className="flex items-center justify-between mt-7">
            <button onClick={() => (step === 0 ? finish() : setStep(step - 1))} disabled={busy} className="btn-ghost">
              {step === 0 ? '稍后再说' : '上一步'}
            </button>
            {step < 2 ? (
              <button onClick={() => setStep(step + 1)} className="btn-primary">下一步 <Icon name="arrow" className="w-4 h-4" /></button>
            ) : (
              <button onClick={finish} disabled={busy} className="btn-primary">{busy ? <Spinner className="w-5 h-5" /> : <>完成，开始学习 <Icon name="check" className="w-4 h-4" /></>}</button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
