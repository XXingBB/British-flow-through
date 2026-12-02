// 移动 Web 资源构建：校验环境并注入 VITE_APP_TARGET=native
import { spawnSync } from 'node:child_process'

const env = { ...process.env }
const api = env.VITE_API_ORIGIN
const web = env.VITE_WEB_ORIGIN
const mode = env.VITE_MOBILE_ENV || 'development'
if (!api || !web) {
  console.error('[mobile] 需要 VITE_API_ORIGIN 与 VITE_WEB_ORIGIN（公开配置）')
  process.exit(1)
}
if (mode === 'production' && (!api.startsWith('https://') || !web.startsWith('https://'))) {
  console.error('[mobile] production 环境必须使用 HTTPS 的 API/WEB origin')
  process.exit(1)
}
env.VITE_APP_TARGET = 'native'
env.VITE_MOBILE_ENV = mode
env.VITE_API_ORIGIN = api
env.VITE_WEB_ORIGIN = web

const pnpm = process.env.npm_execpath
const cmd = pnpm ? process.execPath : 'pnpm'
const args = pnpm ? [pnpm, '-C', 'web', 'build'] : ['-C', 'web', 'build']
const r = spawnSync(cmd, args, { stdio: 'inherit', env })
process.exit(r.status ?? 1)
