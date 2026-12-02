import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './store'
import { isNative } from './platform/runtime'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)

// PWA service worker
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNative()) {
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
