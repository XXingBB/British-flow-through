import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import dotenv from 'dotenv'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(__dirname, '../..')

dotenv.config({ path: path.join(ROOT, '.env') })

const env = process.env

export const config = {
  root: ROOT,
  port: Number(env.PORT || 4000),
  adminPort: Number(env.ADMIN_PORT || 4100),
  host: env.HOST || '127.0.0.1',
  databaseUrl: env.DATABASE_URL || 'postgres://bft:bft2026@127.0.0.1:5433/bft',
  webOrigin: env.WEB_ORIGIN || 'http://localhost:5173',
  dbPath: path.join(ROOT, 'data', 'app.db'),
  devShowCode: String(env.DEV_SHOW_CODE ?? 'true') !== 'false',

  jwt: {
    secret: env.JWT_SECRET || 'dev-access-secret',
    refreshSecret: env.JWT_REFRESH_SECRET || 'dev-refresh-secret',
    expiresIn: env.JWT_EXPIRES_IN || '2h',
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN || '30d',
    refreshDays: 30,
  },

  smtp: {
    host: env.SMTP_HOST || 'smtp.qq.com',
    port: Number(env.SMTP_PORT || 465),
    secure: String(env.SMTP_SECURE ?? 'true') !== 'false',
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    fromName: env.SMTP_FROM_NAME || 'British Flow Through',
  },

  ai: {
    provider: env.AI_PROVIDER || 'deepseek',
    baseUrl: env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
    model: env.DEEPSEEK_MODEL || 'deepseek-chat',
    apiKey: env.DEEPSEEK_API_KEY || '',
  },
}

// 确保数据目录存在
const dataDir = path.join(ROOT, 'data')
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })

export default config
