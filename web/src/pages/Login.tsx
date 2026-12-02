import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, toast, BrandMark } from '../components/ui'

export default function Login() {
  const { login } = useAuth()
  const nav = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [nickname, setNickname] = useState('')
  const [invite, setInvite] = useState('')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [countdown, setCountdown] = useState(0)

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const inv = sp.get('invite')
    if (inv) setInvite(inv.trim().toUpperCase())
    if (sp.get('mode') === 'register') setMode('register')
  }, [])

  async function sendCode() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast('请输入正确的邮箱', 'err')
    setSending(true)
    try {
      const d = await api.auth.sendCode(email, 'register')
      if (d.devCode) { setCode(d.devCode); toast('邮件发送受阻，测试验证码：' + d.devCode) }
      else toast(d.message || '验证码已发送')
      setCountdown(60)
      const t = setInterval(() => setCountdown((c) => { if (c <= 1) { clearInterval(t); return 0 } return c - 1 }), 1000)
    } catch (e: any) { toast(e.message, 'err') } finally { setSending(false) }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      if (mode === 'login') {
        const d = await api.auth.login({ email, password })
        login(d.user, d.accessToken)
        toast('欢迎回来，' + (d.user.nickname || ''))
        nav(d.user.role === 'admin' ? '/admin' : '/home')
      } else {
        const d = await api.auth.register({ email, code, password, nickname, inviteCode: invite || undefined })
        login(d.user, d.accessToken)
        toast('注册成功，开始你的学习之旅！')
        nav(d.user.onboarded ? '/home' : '/onboarding')
      }
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* 品牌区 */}
      <div className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-brand-600 via-brand-700 to-indigo-900 text-white p-12 relative overflow-hidden">
        <div className="absolute -right-20 -top-20 w-80 h-80 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute -left-10 bottom-10 w-72 h-72 rounded-full bg-brand-400/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <BrandMark size={44} className="shrink-0" />
          <div>
            <div className="font-extrabold text-lg">British Flow Through</div>
            <div className="text-white/60 text-xs tracking-wide">英语学习平台 · AI-BFT驱动</div>
          </div>
        </div>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-extrabold leading-tight">告别孤立背单词<br />用「词连句」真正学会输出</h1>
          <p className="text-white/70 mt-5 leading-relaxed">
            四六级 · 考研英语 · 托福 · 雅思 全场景覆盖。<br />
            把目标词汇串成句子、段落，AI 逐句批改，让每一次练习都看得见提升。
          </p>
          <div className="mt-8 grid grid-cols-3 gap-3 max-w-sm">
            {[['11,504', '收录词条'], ['6 类', '考试词表'], ['AI', '逐句批改']].map(([a, b]) => (
              <div key={b} className="rounded-2xl bg-white/10 backdrop-blur px-3 py-3">
                <div className="text-2xl font-extrabold">{a}</div>
                <div className="text-white/60 text-xs mt-0.5">{b}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="relative text-white/40 text-xs">© 2026 British Flow Through · 多端自适应 (手机 / 平板 / PC)</div>
      </div>

      {/* 表单区 */}
      <div className="flex items-center justify-center p-5 sm:p-8 min-h-screen lg:min-h-0">
        <div className="w-full max-w-md">
          <div className="lg:hidden flex items-center gap-3 mb-8 justify-center">
            <BrandMark size={44} className="shrink-0" />
            <div className="font-extrabold text-lg text-slate-900">British Flow Through</div>
          </div>
          <div className="card p-6 sm:p-8 animate-fade-up">
            <div className="flex gap-1 p-1 bg-slate-100 rounded-xl mb-6">
              {(['login', 'register'] as const).map((m) => (
                <button key={m} onClick={() => setMode(m)}
                  className={`flex-1 py-2 rounded-lg text-sm font-semibold transition ${mode === m ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500'}`}>
                  {m === 'login' ? '登录' : '注册'}
                </button>
              ))}
            </div>
            <form onSubmit={submit} className="space-y-4">
              <div>
                <label htmlFor="auth-email" className="label">邮箱</label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"><Icon name="mail" className="w-[18px] h-[18px]" /></span>
                  <input id="auth-email" name="email" autoComplete="email" className="input pl-11" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@qq.com" required />
                </div>
              </div>
              {mode === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-code" className="label">验证码</label>
                    <div className="flex gap-2">
                      <input id="auth-code" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="6 位验证码" maxLength={6} required />
                      <button type="button" onClick={sendCode} disabled={sending || countdown > 0}
                        className="btn-soft whitespace-nowrap min-w-[110px]">
                        {sending ? <Spinner className="w-4 h-4" /> : countdown > 0 ? `${countdown}s` : '获取验证码'}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="auth-nickname" className="label">昵称</label>
                    <input id="auth-nickname" name="nickname" autoComplete="nickname" maxLength={80} className="input" value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="给自己起个名字（可选）" />
                  </div>
                  <div>
                    <label htmlFor="auth-invite" className="label">邀请码（可选）</label>
                    <input id="auth-invite" name="inviteCode" className="input" value={invite} onChange={(e) => setInvite(e.target.value.toUpperCase())} placeholder="填写好友邀请码，双方都得积分" />
                  </div>
                </>
              )}
              <div>
                <label htmlFor="auth-password" className="label">密码</label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"><Icon name="lock" className="w-[18px] h-[18px]" /></span>
                  <input id="auth-password" name="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={6} className="input pl-11" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="至少 6 位" required />
                </div>
              </div>
              <button className="btn-primary w-full !py-3 text-[15px]" disabled={busy}>
                {busy ? <Spinner className="w-5 h-5" /> : (mode === 'login' ? '登录' : '注册并开始')}
              </button>
            </form>
            <p className="text-center text-xs text-slate-400 mt-5">
              {mode === 'login' ? '还没有账号？' : '已有账号？'}
              <button onClick={() => setMode(mode === 'login' ? 'register' : 'login')} className="text-brand-600 font-semibold ml-1">
                {mode === 'login' ? '立即注册' : '去登录'}
              </button>
            </p>
          </div>
          <p className="text-center text-[11px] text-slate-400 mt-4">注册即表示同意平台服务条款 · 验证码通过 QQ 邮箱发送</p>
        </div>
      </div>
    </div>
  )
}
