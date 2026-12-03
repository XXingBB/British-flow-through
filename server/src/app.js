import path from 'node:path'
import fs from 'node:fs'
import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import config from './config.js'
import { db, initDb } from './db.js'
import { ensureMobileSchema } from './mobile/schema.mjs'
import { ensureSeed } from './seed.js'
import authRoutes from './routes/auth.routes.js'
import coreRoutes from './routes/core.routes.js'
import adminRoutes from './routes/admin.routes.js'
import payRoutes from './routes/pay.routes.js'
import mobileRoutes from './routes/mobile.routes.js'
import { hasKey } from './ai.js'
import { smtpConfigured } from './mailer.js'
import { ipOf } from './geo.js'

initDb()
ensureMobileSchema()
export const seed = ensureSeed()

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e))
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e))

export function createApp({ adminMode = false } = {}) {
  const app = express()
  app.use(cors({ origin: true, credentials: true }))
  app.use(express.json({ limit: '20mb' }))
  app.use(express.urlencoded({ extended: true, limit: '2mb' }))
  app.use(cookieParser())

  // 访问统计：采集 IP（供后台地区统计）
  app.use((req, res, next) => {
    try {
      if (req.path.startsWith('/api') && req.path !== '/api/health') {
        const ip = ipOf(req)
        if (ip && ip !== 'unknown') {
          db.prepare("INSERT INTO visit_stats (ip, hits, first_seen, last_seen) VALUES (?, 1, to_char(now(),'YYYY-MM-DD HH24:MI:SS'), to_char(now(),'YYYY-MM-DD HH24:MI:SS')) ON CONFLICT (ip) DO UPDATE SET hits = visit_stats.hits + 1, last_seen = to_char(now(),'YYYY-MM-DD HH24:MI:SS')").run(ip)
        }
      }
    } catch (e) {}
    next()
  })

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'british-flow-through', aiEnabled: hasKey(), smtp: smtpConfigured(), seed })
  })

  // 官网动态内容（公开）
  app.get('/api/site', (req, res) => {
    const rows = db.prepare('SELECT * FROM site_content WHERE active=1 ORDER BY sort, id').all()
    res.json({
      announcement: rows.filter((r) => r.slot === 'announcement'),
      entries: rows.filter((r) => r.slot === 'entry'),
      banners: rows.filter((r) => r.slot === 'banner'),
    })
  })

  app.use('/api/auth', authRoutes)
  app.use('/api/admin', adminRoutes)
  app.use('/api/mobile/v1', mobileRoutes)
  app.use('/api', payRoutes)
  app.use('/api', coreRoutes)
  app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }))

  const dist = path.join(config.root, 'web', 'dist')
  if (fs.existsSync(dist)) {
    if (adminMode) app.get('/', (req, res) => res.redirect('/admin'))
    app.use(express.static(dist))
    app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')))
  }

  app.use((err, req, res, next) => {
    console.error('[error]', err)
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500
    res.status(status).json({ error: status === 500 ? '服务器内部错误' : err.message })
  })
  return app
}
