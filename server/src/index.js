import path from 'node:path'
import fs from 'node:fs'
import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import config from './config.js'
import { initDb } from './db.js'
import { ensureSeed } from './seed.js'
import authRoutes from './routes/auth.routes.js'
import coreRoutes from './routes/core.routes.js'
import adminRoutes from './routes/admin.routes.js'
import { hasKey } from './ai.js'
import { smtpConfigured } from './mailer.js'

initDb()
const seed = ensureSeed()

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e))
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e))

const app = express()
app.use(cors({ origin: [config.webOrigin, 'http://localhost:5173', 'http://127.0.0.1:5173'], credentials: true }))
app.use(express.json({ limit: '1mb' }))
app.use(cookieParser())

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'british-flow-through', aiEnabled: hasKey(), smtp: smtpConfigured(), seed })
})

app.use('/api/auth', authRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api', coreRoutes)

// 生产：托管前端构建产物
const dist = path.join(config.root, 'web', 'dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')))
}

app.use((err, req, res, next) => {
  console.error('[error]', err)
  res.status(500).json({ error: '服务器内部错误' })
})

const server = app.listen(config.port, () => {
  console.log(`\n  British Flow Through API  ▸  http://localhost:${config.port}`)
  console.log(`  AI: ${hasKey() ? 'DeepSeek 已启用' : '未配置 Key（规则兜底）'}  |  SMTP: ${smtpConfigured() ? '已配置' : '未配置'}`)
  console.log(`  words in db: ${seed?.words?.count ?? seed?.words?.count === 0 ? seed.words.count : '已有'}\n`)
})
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`端口 ${config.port} 被占用，请在 .env 修改 PORT`)
  else console.error(e)
})
