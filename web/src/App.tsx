import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ReactNode } from 'react'
import { useAuth } from './store'
import { isMobileApp, isNativeApp } from './platform'
import { BrandMark } from './components/ui'
import Layout from './components/Layout'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Onboarding from './pages/Onboarding'
import Dashboard from './pages/Dashboard'
import Vocab from './pages/Vocab'
import WordSentence from './pages/WordSentence'
import Writing from './pages/Writing'
import Stats from './pages/Stats'
import Settings from './pages/Settings'
import Listening from './pages/Listening'
import Speaking from './pages/Speaking'
import Plan from './pages/Plan'
import Rewards from './pages/Rewards'
import Admin from './pages/Admin'
import Assessment from './pages/Assessment'
import Mock from './pages/Mock'
import Grammar from './pages/Grammar'
import Wrong from './pages/Wrong'
import Etoc from './pages/Etoc'
import Corpus from './pages/Corpus'
import Community from './pages/Community'
import Packs from './pages/Packs'

const websiteRoutesEnabled = import.meta.env.MODE !== 'mobile' && !isNativeApp

function Splash() {
  return (
    <div className="min-h-screen grid place-items-center bg-gradient-to-br from-brand-600 to-brand-800 text-white">
      <div className="text-center animate-pop">
        <div className="w-16 h-16 rounded-2xl bg-white/15 backdrop-blur grid place-items-center mx-auto mb-4"><BrandMark size={44} /></div>
        <div className="text-xl font-extrabold tracking-tight">British Flow Through</div>
        <div className="text-white/60 text-sm mt-1">正在加载…</div>
      </div>
    </div>
  )
}

function Guard({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const loc = useLocation()
  if (!user) return <Navigate to="/login" replace />
  if (!user.onboarded && loc.pathname !== '/onboarding') return <Navigate to="/onboarding" replace />
  return <>{children}</>
}

function AdminGuard({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (user.role !== 'admin') return <Navigate to="/home" replace />
  return <>{children}</>
}

export default function App() {
  const { user, loading, authError, refresh, logout } = useAuth()
  if (!isMobileApp && loading) return <Splash />
  if (!isMobileApp && !user && authError) return (
    <div className="min-h-screen grid place-items-center p-5">
      <div className="card p-6 max-w-md" role="alert">
        <h1 className="text-xl font-bold text-slate-900">暂时无法连接学习平台</h1>
        <p className="text-sm text-slate-600 my-4">{authError}。你的登录凭据仍保留，请联网后重试。</p>
        <div className="flex gap-2">
          <button className="btn-primary" onClick={() => void refresh()}>重试连接</button>
          <button className="btn-ghost" onClick={() => void logout()}>返回登录</button>
        </div>
      </div>
    </div>
  )

  const startPath = user ? '/home' : websiteRoutesEnabled ? '/' : '/login'
  return (
    <Routes>
      <Route path="/" element={websiteRoutesEnabled && !user ? <Landing /> : <Navigate to={startPath} replace />} />
      <Route path="/login" element={user ? <Navigate to="/home" replace /> : <Login />} />
      <Route path="/onboarding" element={user && (!isMobileApp || !user.onboarded) ? <Onboarding /> : <Navigate to={user ? '/home' : '/login'} replace />} />
      {websiteRoutesEnabled && <Route path="/admin" element={<AdminGuard><Admin /></AdminGuard>} />}
      <Route element={<Guard><Layout /></Guard>}>
        <Route path="/home" element={<Dashboard />} />
        <Route path="/vocab" element={<Vocab />} />
        <Route path="/assessment" element={<Assessment />} />
        <Route path="/mock" element={<Mock />} />
        <Route path="/grammar" element={<Grammar />} />
        <Route path="/grammar/:id" element={<Grammar />} />
        <Route path="/wrong" element={<Wrong />} />
        <Route path="/translation" element={<Etoc />} />
        <Route path="/corpus" element={<Corpus />} />
        <Route path="/community" element={<Community />} />
        <Route path="/packs" element={<Packs />} />
        <Route path="/word-sentence" element={<WordSentence />} />
        <Route path="/writing" element={<Writing />} />
        <Route path="/listening" element={<Listening />} />
        <Route path="/speaking" element={<Speaking />} />
        <Route path="/plan" element={<Plan />} />
        <Route path="/rewards" element={<Rewards />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to={startPath} replace />} />
    </Routes>
  )
}
