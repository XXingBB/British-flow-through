// B1 smoke：验证 Worker RPC 基础能力（非阻塞主线程 + 多连接并发）
import { createSyncRpc } from './sync-client.mjs'

const rpc = createSyncRpc()
let beats = 0
const iv = setInterval(() => { beats++ }, 10)
try {
  const p = await rpc.call('ping')
  console.log('PING=' + JSON.stringify(p))

  // 3 个并发 500ms sleep：单连接会 ≈1500ms；Pool 多连接应 ≈500ms
  beats = 0
  const t0 = Date.now()
  await Promise.all([
    rpc.call('sleep', { ms: 500 }),
    rpc.call('sleep', { ms: 500 }),
    rpc.call('sleep', { ms: 500 }),
  ])
  const dt = Date.now() - t0
  console.log('CONCURRENCY 3x sleep(500) wall_ms=' + dt + ' (≈500 => pool parallel; ≈1500 => single conn)')

  // 主线程心跳：等待 400ms DB 期间心跳应持续增加 => 主线程未被阻塞
  beats = 0
  const t1 = Date.now()
  await rpc.call('sleep', { ms: 400 })
  const beatsDuring = beats
  const elapsed = Date.now() - t1
  console.log('HEARTBEATS during 400ms DB sleep = ' + beatsDuring + ' over ' + elapsed + 'ms')
  console.log('NON_BLOCKING=' + (beatsDuring > 5))

  const tx = await rpc.call('pingTx')
  console.log('TX=' + JSON.stringify(tx))
} catch (e) {
  console.log('SMOKE_ERROR=' + String(e.message || e))
  process.exitCode = 1
} finally {
  clearInterval(iv)
  await rpc.close()
}
