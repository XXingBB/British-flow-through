// 独立后台管理平台（独立端口）
import config from './config.js'
import { createApp } from './app.js'

const app = createApp({ adminMode: true })
app.listen(config.adminPort, config.host, () => {
  console.log(`\n  British Flow Through 后台管理平台  ▸  http://${config.host}:${config.adminPort}/admin`)
  console.log(`  管理员账号：admin@bft.com / admin123456（演示）\n`)
}).on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`后台端口 ${config.adminPort} 被占用，请在 .env 修改 ADMIN_PORT`)
  else console.error(e)
})
