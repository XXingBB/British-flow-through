// 主线程 async RPC 桥（DEC-1）
// 提供一个不阻塞主线程的 call(op,args) 接口：spawn 同步 Worker 线程，
// 通过 postMessage / Promise 通信；等待数据库期间主线程事件循环保持自由。
import { Worker } from 'node:worker_threads'
import config from '../config.js'

export function createSyncRpc({ connectionString = config.databaseUrl, poolMax = 4 } = {}) {
  const worker = new Worker(new URL('./sync-worker.mjs', import.meta.url), {
    workerData: { connectionString, poolMax },
  })
  let seq = 0
  const pending = new Map()

  worker.on('message', (m) => {
    const p = pending.get(m.id)
    if (!p) return
    pending.delete(m.id)
    if (p.timer) clearTimeout(p.timer)
    if (m.ok) p.resolve(m.result)
    else p.reject(Object.assign(new Error(m.error?.message || 'sync worker error'), { code: m.error?.code, status: m.error?.status, details: m.error?.details }))
  })
  const failAll = (e) => {
    for (const [, p] of pending) { if (p.timer) clearTimeout(p.timer); p.reject(e) }
    pending.clear()
  }
  worker.on('error', failAll)
  worker.on('exit', (code) => { if (code !== 0) failAll(new Error('sync worker exited ' + code)) })

  function call(op, args = {}, { timeoutMs = 30000 } = {}) {
    const id = ++seq
    return new Promise((resolve, reject) => {
      const timer = timeoutMs
        ? setTimeout(() => { pending.delete(id); reject(new Error('rpc timeout: ' + op)) }, timeoutMs)
        : null
      pending.set(id, { resolve, reject, timer })
      worker.postMessage({ id, op, args })
    })
  }

  async function close() {
    try { worker.postMessage({ id: ++seq, op: '__close' }) } catch {}
    await new Promise((r) => setTimeout(r, 20))
    await worker.terminate().catch(() => {})
  }

  return { call, close, worker }
}

let singleton = null
export function getSyncRpc() {
  if (!singleton) singleton = createSyncRpc()
  return singleton
}
