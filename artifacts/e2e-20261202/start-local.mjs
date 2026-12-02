// Dedicated local E2E environment. Never connects to the application's normal DB.
import { createServer } from 'node:http';
const databaseUrl = 'postgres://bft:bft2026@127.0.0.1:5433/bft_e2e_20261202';
Object.assign(process.env, {
  DATABASE_URL: databaseUrl,
  HOST: '127.0.0.1', PORT: '4400', ADMIN_PORT: '4410',
  WEB_ORIGIN: 'http://127.0.0.1:4400', DEV_SHOW_CODE: 'true',
  JWT_SECRET: 'local-e2e-access-20261202', JWT_REFRESH_SECRET: 'local-e2e-refresh-20261202',
  SMTP_USER: '', SMTP_PASS: '', SMTP_HOST: '127.0.0.1',
  DEEPSEEK_API_KEY: '', WXPAY_APPID: '', WXPAY_MCHID: '',
  WXPAY_PRIVATE_KEY: '', WXPAY_APIV3_KEY: '', WXPAY_NOTIFY_URL: '',
  ALIPAY_APPID: '', ALIPAY_PRIVATE_KEY: '', ALIPAY_PUBLIC_KEY: '',
  ALIPAY_NOTIFY_URL: '', ALIPAY_RETURN_URL: '',
});
await import('./local-test-evidence.mjs');
const { createApp } = await import('../../server/src/app.js');
const { db } = await import('../../server/src/db.js');
const actualDatabase = db.prepare('SELECT current_database() AS name').get().name;
if (actualDatabase !== 'bft_e2e_20261202') throw new Error('Refusing non-E2E database');
function isolatedServer(options) {
  const app = createApp(options);
  // Test-launcher-only marker. Ordinary production entry points do not expose it.
  return createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/e2e/environment') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ kind: 'bft-isolated-e2e', database: actualDatabase,
        ai: 'fallback', smtp: 'disabled', payments: 'sandbox' }));
      return;
    }
    app(req, res);
  });
}
const learner = isolatedServer().listen(4400, '127.0.0.1');
const admin = isolatedServer({ adminMode: true }).listen(4410, '127.0.0.1');
learner.on('listening', () => console.log('E2E learner ready: http://127.0.0.1:4400'));
admin.on('listening', () => console.log('E2E admin ready: http://127.0.0.1:4410/admin'));
process.on('SIGINT', () => { learner.close(); admin.close(); process.exit(0); });
