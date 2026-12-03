// 独立同步 Worker（DEC-1 路线 B）
// 自带 pg.Pool（多连接），所有 push/快照事务在本 Worker 自己的连接上执行到 COMMIT；
// 主线程只 await RPC 结果，不经过 db.js 的 Atomics.wait 同步门面，因此不会被阻塞。
import { parentPort, workerData } from 'node:worker_threads'
import pg from 'pg'
import { pushEvents, syncState, changes, createSnapshot, snapshotPage, applyWebReview } from '../services/vocab-sync.js'
import { listPacks, packManifest, packChunk } from '../services/vocab-packs.js'

const pool = new pg.Pool({
  connectionString: workerData.connectionString,
  max: workerData.poolMax || 4,
})

// 在 Worker 自身连接上运行一个异步事务；锁在 COMMIT/ROLLBACK 时释放。
async function withTx(fn) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const r = await fn(client)
    await client.query('COMMIT')
    return r
  } catch (e) {
    try { await client.query('ROLLBACK') } catch {}
    throw e
  } finally {
    client.release()
  }
}

const ops = {
  async ping() {
    const r = await pool.query('select now() as now, current_database() as db')
    return { pong: true, now: r.rows[0].now, db: r.rows[0].db }
  },
  async sleep({ ms = 100 } = {}) {
    await pool.query('select pg_sleep($1)', [Math.max(0, Number(ms)) / 1000])
    return { sleptMs: ms }
  },
  // 事务示例：证明同一事务在 Worker 连接上执行到 COMMIT
  async pingTx() {
    return withTx(async (c) => {
      const r = await c.query('select 1 as one')
      return { one: r.rows[0].one }
    })
  },
  // ---- B4 同步（全部在 Worker 自身连接的事务内执行）----
  async applyBatch({ userId, clientId, events }) {
    return withTx((c) => pushEvents(c, { userId, clientId, events }))
  },
  async applyWebReview({ userId, wordId, rating }) {
    return withTx((c) => applyWebReview(c, { userId, wordId, rating }))
  },
  async getState({ userId, clientId }) {
    const c = await pool.connect()
    try { return await syncState(c, { userId, clientId }) } finally { c.release() }
  },
  async getChanges({ userId, cursor }) {
    return withTx((c) => changes(c, { userId, cursor }))
  },
  async makeSnapshot({ userId }) {
    return withTx((c) => createSnapshot(c, { userId }))
  },
  async getSnapshotPage({ userId, snapshotId, cursor }) {
    return withTx((c) => snapshotPage(c, { userId, snapshotId, cursor }))
  },
  // ---- FR-005 词包（只读）----
  async listPacks({ exam, kind }) {
    const c = await pool.connect(); try { return await listPacks(c, { exam, kind }) } finally { c.release() }
  },
  async packManifest({ packId, version, kind }) {
    const c = await pool.connect(); try { return await packManifest(c, { packId, version, kind }) } finally { c.release() }
  },
  async packChunk({ packId, chunkId, version, kind }) {
    const c = await pool.connect(); try { return await packChunk(c, { packId, chunkId, version, kind }) } finally { c.release() }
  },
}

parentPort.on('message', async (msg) => {
  const { id, op, args } = msg || {}
  if (op === '__close') {
    await pool.end().catch(() => {})
    parentPort.close()
    return
  }
  const handler = ops[op]
  if (!handler) {
    parentPort.postMessage({ id, ok: false, error: { message: `unknown op ${op}` } })
    return
  }
  try {
    const result = await handler(args || {})
    parentPort.postMessage({ id, ok: true, result })
  } catch (e) {
    parentPort.postMessage({ id, ok: false, error: { message: String(e.message || e), code: e.code, status: e.status, details: e.details } })
  }
})

export { withTx }
