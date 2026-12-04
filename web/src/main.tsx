import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, useNavigate } from 'react-router-dom'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import App from './App'
import { closeTopDialog } from './components/Dialog'
import { isMobileApp, isNativeApp } from './platform'
import { AuthProvider } from './store'
import './index.css'

function AndroidBackButton() {
  const navigate = useNavigate()
  const navigateRef = React.useRef(navigate)
  React.useLayoutEffect(() => { navigateRef.current = navigate }, [navigate])

  React.useEffect(() => {
    if (!isNativeApp || Capacitor.getPlatform() !== 'android') return
    let active = true
    // Android dismisses the keyboard before delivering this event.
    const listener = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (!active || closeTopDialog()) return
      const atEntryScreen = ['/', '/home', '/login', '/onboarding'].includes(window.location.pathname)
      if (atEntryScreen) {
        void CapacitorApp.minimizeApp().catch(() => {})
        return
      }

      // React Router tracks its pushState entries even when WebView.canGoBack is false.
      const index = window.history.state?.idx
      const hasPreviousRoute = typeof index === 'number' ? index > 0 : canGoBack
      if (hasPreviousRoute) navigateRef.current(-1)
      else navigateRef.current('/home', { replace: true })
    })
    void listener.catch(console.warn)
    return () => {
      active = false
      void listener.then(handle => handle.remove()).catch(() => {})
    }
  }, [])

  return null
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AndroidBackButton />
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)

// PWA service worker
if (!isMobileApp && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    let reloadRequested = false
    let reloaded = false
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      const announce = () => window.dispatchEvent(new Event('bft:update-ready'))
      if (reg.waiting) announce()
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) announce()
        })
      })
      window.addEventListener('bft:apply-update', () => {
        reloadRequested = true
        if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' })
        else window.location.reload()
      })
      void reg.update().catch(() => {})
    }).catch(() => {})
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!reloadRequested || reloaded) return
      reloaded = true
      window.location.reload()
    })
  })
}
