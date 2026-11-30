import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { Icon } from '../components/ui'

const FEATURES = [
  { icon: 'layers', title: '词连句训练', desc: '词 → 短语 → 句子 → 段落，把「背过」变成「用得出」，AI 逐步即时反馈。' },
  { icon: 'pen', title: '中译英写作 · AI 批改', desc: '先产出再对照，逐句批注语法/用词/表达，四维评分 + 提档建议。' },
  { icon: 'ear', title: '听力精听跟读', desc: '英式/美式/标准三套口音，0.75–1.2x 变速，字幕遮挡，逐句跟读评分。' },
  { icon: 'bot', title: 'AI 口语陪练', desc: '模拟雅思/托福/面试考官多轮对练，结束给出发音、流利度、内容反馈。' },
  { icon: 'target', title: 'AI 学习规划', desc: '基于你的目标与数据生成一周可执行计划，每天做什么清清楚楚。' },
  { icon: 'flame', title: '积分与激励', desc: '打卡赚积分，兑换 AI 加量包与会员体验，学习有回报、坚持有反馈。' },
]
const STEPS = [
  { n: '01', t: '设定目标', d: '选择四六级/考研/托福/雅思，设定目标分数与考试日期。' },
  { n: '02', t: 'AI 规划 + 输出训练', d: 'AI 生成每周计划，词连句 + 中译英写作，逐句批改。' },
  { n: '03', t: '看见提升', d: '能力雷达、学习趋势、模考分档，弱项自动定位。' },
]
const PRICING = {
  free: ['写作批改 5 次/月', '词连句批改 10 次/月', '口语反馈 3 次/月', 'AI 教练 20 条/月', 'AI 规划 1 次/月', '超额可用积分按次抵扣'],
  member: ['写作批改 60 次/月', '词连句批改 300 次/月', '口语反馈 60 次/月', 'AI 教练 600 条/月', 'AI 规划 20 次/月', '全部真题库 · 三套口音 · 积分加速'],
}
const FAQ = [
  ['积分怎么获得、怎么消耗？', '每日打卡、词汇复习、写作批改、词连句、口语陪练等学习行为都可获得积分（每日上限 300）。当某项 AI 功能用完当月额度后，会按次消耗积分（如写作批改 10 积分/次），页面会清晰显示剩余额度和消耗价格。'],
  ['会员是无限量吗？', '不是。会员按每种功能「一个月（约 30 天）」的配额发放，例如写作批改 60 次/月、口语反馈 60 次/月、AI 教练 600 条/月，避免资源被过度消耗；超出后同样可用积分按次抵扣。'],
  ['支持手机、平板和电脑吗？', '支持。平台是一套响应式 Web + PWA，手机可「添加到主屏幕」当 App 使用，平板与电脑自动切换为宽屏布局。'],
  ['数据安全吗？', '写作与练习数据仅用于你的个性化学习分析，账号通过邮箱验证码注册，密码加密存储。'],
]

export default function Landing() {
  const [site, setSite] = useState<any>({ announcement: [], entries: [], banners: [] })
  useEffect(() => { api.get('/site').then(setSite).catch(() => {}) }, [])
  const entries = (site.entries && site.entries.length) ? site.entries : [
    { title: '词连句', content: '词 → 句 → 段', link: '/login' },
    { title: 'AI 写作批改', content: '逐句批注', link: '/login' },
    { title: '听力精听', content: '三套口音', link: '/login' },
    { title: 'AI 口语陪练', content: '模拟考官', link: '/login' },
  ]
  return (
    <div className="bg-white text-ink">
      {/* 导航 */}
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur border-b border-slate-100">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 shrink-0 rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white grid place-items-center font-black">B</div>
            <span className="font-extrabold text-slate-900 hidden sm:inline whitespace-nowrap">British Flow Through</span>
          </div>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#features" className="hover:text-brand-600">功能</a>
            <a href="#how" className="hover:text-brand-600">如何学习</a>
            <a href="#pricing" className="hover:text-brand-600">会员价格</a>
            <a href="#faq" className="hover:text-brand-600">常见问题</a>
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            <Link to="/login" className="btn-ghost !py-2 !px-3 text-sm whitespace-nowrap">登录</Link>
            <Link to="/login" className="btn-primary !py-2 !px-3 text-sm whitespace-nowrap">免费开始</Link>
          </div>
        </div>
      </header>

      {site.announcement?.[0] && (
        <div className="bg-brand-600 text-white">
          <div className="max-w-6xl mx-auto px-5 py-2 text-center text-sm">{site.announcement[0].title}：{site.announcement[0].content}</div>
        </div>
      )}

      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-brand-50/60 to-white">
        <div className="absolute -right-24 -top-24 w-96 h-96 rounded-full bg-brand-200/40 blur-3xl" />
        <div className="absolute -left-20 top-40 w-72 h-72 rounded-full bg-indigo-200/30 blur-3xl" />
        <div className="relative max-w-6xl mx-auto px-5 pt-16 pb-20 grid lg:grid-cols-2 gap-12 items-center">
          <div className="animate-fade-up">
            <span className="chip bg-brand-100 text-brand-700 mb-4">AI Agent 驱动的英语学习平台</span>
            <h1 className="text-[26px] sm:text-4xl lg:text-[44px] font-extrabold leading-tight text-slate-900">
              告别孤立背单词<br /><span className="text-brand-600">用「词连句」真正学会输出</span>
            </h1>
            <p className="text-slate-500 mt-5 text-lg leading-relaxed max-w-xl">
              四六级 · 考研英语 · 托福 · 雅思全场景覆盖。把目标词汇串成句子、段落，AI 逐句批改，每一次练习都看得见提升。
            </p>
            <div className="flex flex-wrap gap-3 mt-7">
              <Link to="/login" className="btn-primary !px-6 !py-3 text-base">免费开始学习 <Icon name="arrow" className="w-4 h-4" /></Link>
              <a href="#pricing" className="btn-ghost !px-6 !py-3 text-base">查看会员价格</a>
            </div>
            <div className="flex items-center gap-8 mt-9">
              {[['11,504', '收录词条'], ['6 类', '考试词表'], ['4.9', '用户评分']].map(([a, b]) => (
                <div key={b}><div className="text-2xl font-extrabold text-slate-900">{a}</div><div className="text-xs text-slate-400">{b}</div></div>
              ))}
            </div>
          </div>
          <div className="relative animate-fade-up">
            <div className="rounded-3xl overflow-hidden shadow-2xl border border-slate-100 bg-white">
              <img src="/preview-dashboard.png" alt="学习看板预览" className="w-full block" />
            </div>
            <div className="absolute -left-6 -bottom-6 hidden sm:block bg-white rounded-2xl shadow-xl border border-slate-100 p-3.5 w-44">
              <div className="text-[11px] text-slate-400">AI 写作批改</div>
              <div className="text-xl font-extrabold text-emerald-600">79 <span className="text-xs text-slate-400 font-normal">/ 100 良好</span></div>
              <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full w-4/5 bg-emerald-500" /></div>
            </div>
            <div className="absolute -right-4 top-8 hidden sm:flex items-center gap-2 bg-white rounded-xl shadow-lg border border-slate-100 px-3 py-2">
              <span className="text-lg">🔥</span><div><div className="text-[10px] text-slate-400">连续打卡</div><div className="font-bold text-slate-800 text-sm">14 天</div></div>
            </div>
          </div>
        </div>
      </section>

      {/* 返回学习 / 学习入口 */}
      <section id="return" className="max-w-6xl mx-auto px-5 py-14">
        <div className="rounded-3xl border border-brand-100 bg-brand-50/50 p-7 md:p-9 grid md:grid-cols-2 gap-7 items-center">
          <div>
            <span className="chip bg-white text-brand-600 mb-3">学员专区</span>
            <h2 className="text-2xl md:text-3xl font-extrabold text-slate-900">已是学员？继续你的学习</h2>
            <p className="text-slate-500 mt-2 leading-relaxed">登录后立即回到学习台，继续上次的进度、今日任务与 AI 教练。</p>
            <div className="flex flex-wrap gap-3 mt-5">
              <Link to="/login" className="btn-primary !px-5 !py-2.5">进入学习台 <Icon name="arrow" className="w-4 h-4" /></Link>
              <a href="#features" className="btn-ghost !px-5 !py-2.5">了解功能</a>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {entries.slice(0, 4).map((e: any, i: number) => (
              <Link key={i} to={e.link || '/login'} className="card p-4 hover:shadow-md transition min-w-0">
                <div className="font-bold text-slate-800 text-sm">{e.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">{e.content}</div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 功能 */}
      <section id="features" className="max-w-6xl mx-auto px-5 py-20">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-extrabold text-slate-900">一套教学法，打通「听 · 说 · 读 · 写」</h2>
          <p className="text-slate-500 mt-3">以输出为核心，AI 全程陪伴，而不是又一个刷词工具。</p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map((f) => (
            <div key={f.title} className="card p-6 hover:-translate-y-1 hover:shadow-lg transition">
              <div className="w-12 h-12 rounded-2xl bg-brand-50 text-brand-600 grid place-items-center mb-4"><Icon name={f.icon} className="w-6 h-6" /></div>
              <div className="font-bold text-slate-900 text-lg">{f.title}</div>
              <p className="text-sm text-slate-500 mt-2 leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 如何学习 */}
      <section id="how" className="bg-slate-50 py-20">
        <div className="max-w-6xl mx-auto px-5">
          <div className="text-center mb-12"><h2 className="text-3xl font-extrabold text-slate-900">三步，走上提分正循环</h2></div>
          <div className="grid md:grid-cols-3 gap-6">
            {STEPS.map((s) => (
              <div key={s.n} className="card p-7 relative">
                <div className="text-4xl font-black text-brand-100 absolute right-5 top-4">{s.n}</div>
                <div className="font-bold text-slate-900 text-lg mb-2">{s.t}</div>
                <p className="text-sm text-slate-500 leading-relaxed">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 价格 */}
      <section id="pricing" className="max-w-5xl mx-auto px-5 py-20">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-extrabold text-slate-900">按功能月度额度，透明不浪费</h2>
          <p className="text-slate-500 mt-3">免费即可上手；会员按每月（约 30 天）配额提升各类 AI 次数，超出按积分抵扣。</p>
        </div>
        <div className="grid md:grid-cols-2 gap-6">
          <div className="card p-8">
            <div className="text-sm font-semibold text-slate-400">免费版</div>
            <div className="text-4xl font-extrabold text-slate-900 mt-2">¥0<span className="text-base font-normal text-slate-400"> / 永久</span></div>
            <Link to="/login" className="btn-ghost w-full mt-5 !py-3">免费开始</Link>
            <ul className="mt-6 space-y-2.5 text-sm text-slate-600">
              {PRICING.free.map((x) => <li key={x} className="flex gap-2"><Icon name="check" className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />{x}</li>)}
            </ul>
          </div>
          <div className="card p-8 ring-2 ring-brand-500 relative overflow-hidden">
            <div className="absolute right-0 top-0 bg-brand-600 text-white text-xs font-bold px-3 py-1 rounded-bl-xl">推荐</div>
            <div className="text-sm font-semibold text-brand-600">会员版</div>
            <div className="text-4xl font-extrabold text-slate-900 mt-2">¥29<span className="text-base font-normal text-slate-400"> / 月</span></div>
            <Link to="/login" className="btn-primary w-full mt-5 !py-3">开通会员</Link>
            <ul className="mt-6 space-y-2.5 text-sm text-slate-600">
              {PRICING.member.map((x) => <li key={x} className="flex gap-2"><Icon name="check" className="w-4 h-4 text-brand-500 mt-0.5 shrink-0" />{x}</li>)}
            </ul>
          </div>
        </div>
        <p className="text-center text-xs text-slate-400 mt-6">* 以上为演示价格与额度，正式运营以最终方案为准。会员亦非无限量，超出额度按积分消耗。</p>
      </section>

      {/* FAQ */}
      <section id="faq" className="bg-slate-50 py-20">
        <div className="max-w-3xl mx-auto px-5">
          <h2 className="text-3xl font-extrabold text-slate-900 text-center mb-10">常见问题</h2>
          <div className="space-y-3">
            {FAQ.map(([q, a]) => (
              <details key={q} className="card p-5 group">
                <summary className="font-semibold text-slate-800 cursor-pointer list-none flex justify-between items-center">
                  {q}<span className="text-brand-500 group-open:rotate-45 transition">＋</span>
                </summary>
                <p className="text-sm text-slate-500 mt-3 leading-relaxed">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="max-w-6xl mx-auto px-5 py-16">
        <div className="rounded-3xl bg-gradient-to-br from-brand-600 to-indigo-800 text-white p-10 md:p-14 text-center relative overflow-hidden">
          <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-white/10 blur-2xl" />
          <h2 className="text-3xl font-extrabold relative">今天就开始，把英语学成能用的能力</h2>
          <p className="text-white/70 mt-3 relative">注册即送免费额度，AI 教练带你一步步进阶。</p>
          <Link to="/login" className="btn bg-white text-brand-700 hover:bg-white/90 !px-7 !py-3 text-base mt-6 relative">免费注册体验 <Icon name="arrow" className="w-4 h-4" /></Link>
        </div>
      </section>

      <footer className="border-t border-slate-100 py-10">
        <div className="max-w-6xl mx-auto px-5 flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-slate-400">
          <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-brand-600 text-white grid place-items-center font-black text-sm">B</div>British Flow Through</div>
          <div>词库来源：ECDICT (MIT) · Word Atlas (CC BY 4.0) · 本地真题词表加工</div>
          <div>© 2026 British Flow Through · 多端自适应 (手机/平板/PC)</div>
        </div>
      </footer>
    </div>
  )
}
