import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../store'
import { api, EXAM_LABEL } from '../api'
import { isNativeApp } from '../platform'
import { Icon, BrandMark } from './ui'
import CoachDrawer from './CoachDrawer'
import UpgradeModal from './UpgradeModal'
import NotificationBell from './NotificationBell'

const NAV = [
  { to: '/home', label: '首页', icon: 'home' },
  { to: '/vocab', label: '词汇', icon: 'book' },
  { to: '/assessment', label: '能力测评', icon: 'target' },
  { to: '/mock', label: '模考', icon: 'chart' },
  { to: '/grammar', label: '语法图谱', icon: 'layers' },
  { to: '/wrong', label: '错题本', icon: 'book' },
  { to: '/translation', label: '英译汉', icon: 'pen' },
  { to: '/corpus', label: '语料库', icon: 'layers' },
  { to: '/community', label: '社区', icon: 'users' },
  { to: '/packs', label: '行业词包', icon: 'book' },
  { to: '/word-sentence', label: '词连句', icon: 'layers' },
  { to: '/writing', label: '写作', icon: 'pen' },
  { to: '/listening', label: '听力', icon: 'ear' },
  { to: '/speaking', label: '口语', icon: 'bot' },
  { to: '/plan', label: '学习规划', icon: 'target' },
  { to: '/rewards', label: '积分激励', icon: 'flame' },
  { to: '/stats', label: '数据', icon: 'chart' },
  { to: '/settings', label: '设置', icon: 'settings' },
]
const MOBILE_NAV = [
  { to: '/home', label: '首页', icon: 'home' },
  { to: '/vocab', label: '词汇', icon: 'book' },
  { to: '/writing', label: '写作', icon: 'pen' },
  { to: '/stats', label: '数据', icon: 'chart' },
  { to: '/settings', label: '我的', icon: 'user' },
]

function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark size={36} className="shrink-0" />
      {!compact && (
        <div className="leading-tight">
          <div className="font-extrabold text-slate-900 text-[15px]">British Flow Through</div>
          <div className="text-[10.5px] text-slate-400 tracking-wide">英语学习平台 · AI-BFT</div>
        </div>
      )}
    </div>
  )
}

export default function Layout() {
  const { user, logout, offline, authError, refresh } = useAuth()
  const [coachOpen, setCoachOpen] = useState(false)
  const [points, setPoints] = useState(0)
  const [updateReady, setUpdateReady] = useState(false)
  const nav = useNavigate()
  const loc = useLocation()

  useEffect(() => {
    let active = true
    let requestId = 0
    const load = () => {
      const id = ++requestId
      api.get('/rewards/summary').then((d) => {
        if (active && id === requestId) setPoints(d.points?.balance ?? 0)
      }).catch(() => {})
    }
    load()
    window.addEventListener('bft:points-changed', load)
    window.addEventListener('online', load)
    return () => {
      active = false
      window.removeEventListener('bft:points-changed', load)
      window.removeEventListener('online', load)
    }
  }, [loc.pathname, user?.id])

  useEffect(() => {
    const h = () => setCoachOpen(true)
    window.addEventListener('bft:open-coach', h)
    return () => window.removeEventListener('bft:open-coach', h)
  }, [])

  useEffect(() => {
    if (isNativeApp) return
    const ready = () => setUpdateReady(true)
    window.addEventListener('bft:update-ready', ready)
    if (navigator.serviceWorker) void navigator.serviceWorker.getRegistration().then(r => { if (r?.waiting) ready() })
    return () => window.removeEventListener('bft:update-ready', ready)
  }, [])

  return (
    <div className="min-h-full bg-gradient-to-b from-slate-50 to-brand-50/30">
      {/* 桌面侧边栏 */}
      <aside className="hidden md:flex fixed inset-y-0 left-0 w-64 flex-col bg-white border-r border-slate-100 z-30">
        <div className="px-5 h-16 flex items-center justify-between"><Logo /><NotificationBell /></div>
        <nav className="px-3 mt-2 space-y-1 flex-1 overflow-y-auto">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/home'}
              className={({ isActive }) => `nav-item ${isActive ? 'nav-item-active' : ''}`}>
              <Icon name={n.icon} /> <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="p-3 border-t border-slate-100">
          <div className="flex items-center gap-3 px-2 py-2 rounded-xl bg-slate-50">
            <div className="w-9 h-9 rounded-full bg-brand-100 text-brand-700 grid place-items-center font-bold">{(user?.nickname || 'U').slice(0, 1).toUpperCase()}</div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-slate-800 truncate">{user?.nickname || '同学'}</div>
              <div className="text-[11px] text-slate-400 truncate">{user?.examGoal ? EXAM_LABEL[user.examGoal] : '未设置目标'} · {points} 积分</div>
            </div>
            <button onClick={async () => { await logout(); if (!isNativeApp) nav('/login') }} className="p-2 text-slate-400 hover:text-rose-500" title="退出登录"><Icon name="logout" className="w-[18px] h-[18px]" /></button>
          </div>
        </div>
      </aside>

      {/* 移动端顶部栏 */}
      <header className="md:hidden sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-100 safe-top">
        <div className="h-14 px-4 flex items-center justify-between">
          <Logo compact />
          <div className="flex items-center gap-2">
            <span className="chip bg-orange-50 text-orange-500"><Icon name="flame" className="w-3.5 h-3.5" />坚持</span>
            <NotificationBell />
            <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 grid place-items-center text-sm font-bold">{(user?.nickname || 'U').slice(0, 1).toUpperCase()}</div>
          </div>
        </div>
      </header>

      {/* 主内容 */}
      <main className="md:pl-64 min-w-0">
        <div className="max-w-6xl mx-auto px-4 md:px-8 py-5 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-10 w-full min-w-0">
          {(offline || authError) && (
            <div role="status" className="rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm p-3 mb-4 flex items-center flex-wrap gap-2">
              <span className="flex-1 min-w-0">{offline ? '当前离线，已保留登录状态。学习数据和提交功能需联网后使用。' : authError}</span>
              {!offline && <button onClick={() => void refresh()} className="btn-ghost !py-1.5">重新连接</button>}
            </div>
          )}
          {updateReady && (
            <div role="status" className="rounded-xl bg-brand-50 text-brand-800 text-sm p-3 mb-4 flex items-center flex-wrap gap-2">
              <span className="flex-1 min-w-0">新版本已就绪，请先保存或提交当前练习。</span>
              <button className="btn-soft !py-1.5" onClick={() => window.dispatchEvent(new Event('bft:apply-update'))}>刷新更新</button>
            </div>
          )}
          <Outlet />
        </div>
      </main>

      {/* 移动端底部导航 */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-100 safe-bottom">
        <div className="grid grid-cols-5">
          {MOBILE_NAV.map((n) => {
            const active = n.to === '/home' ? loc.pathname === '/home' : loc.pathname.startsWith(n.to)
            return (
              <NavLink key={n.to} to={n.to} className={`flex flex-col items-center gap-0.5 py-2 ${active ? 'text-brand-600' : 'text-slate-400'}`}>
                <Icon name={n.icon} className="w-[22px] h-[22px]" />
                <span className="text-[10.5px] font-medium">{n.label}</span>
              </NavLink>
            )
          })}
        </div>
      </nav>

      {/* AI-BFT悬浮入口 */}
      <button onClick={() => setCoachOpen(true)} aria-label="打开 AI-BFT 教练" aria-haspopup="dialog" aria-controls="bft-coach-dialog" aria-expanded={coachOpen}
        className="fixed z-40 right-4 md:right-6 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] md:bottom-6 w-14 h-14 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-600/30 grid place-items-center animate-floaty active:scale-95">
        <Icon name="bot" className="w-7 h-7" />
      </button>

      <CoachDrawer open={coachOpen} onClose={() => setCoachOpen(false)} />
      <UpgradeModal />
    </div>
  )
}
