import config from './config.js'
import { createApp } from './app.js'
import { hasKey } from './ai.js'
import { smtpConfigured } from './mailer.js'

const app = createApp()
app.listen(config.port, config.host, () => {
  console.log(`\n  British Flow Through 学习平台  ▸  http://${config.host}:${config.port}`)
  console.log(`  AI: ${hasKey() ? 'DeepSeek 已启用' : '未配置 Key（规则兜底）'}  |  SMTP: ${smtpConfigured() ? '已配置' : '未配置'}\n`)
}).on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`端口 ${config.port} 被占用，请在 .env 修改 PORT`)
  else console.error(e)
})
