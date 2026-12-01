// pg worker: holds a single pg Client, executes queries posted from main thread,
// returns result through a SharedArrayBuffer (main thread blocks via Atomics.wait).
import { parentPort, workerData } from 'node:worker_threads'
import pg from 'pg'
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)))    // int8 (COUNT/SUM)
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v))) // numeric (AVG)

const { connectionString, sab, readySab } = workerData
const ctrl = new Int32Array(sab, 0, 2)   // [0]=status(0 wait,1 ok,2 err), [1]=byteLength
const dataView = new Uint8Array(sab, 8)
const rctrl = new Int32Array(readySab, 0, 2)
const rdata = new Uint8Array(readySab, 8)
const enc = new TextEncoder()

function writeOut(state, text, c, d) {
  const b = enc.encode(text)
  const cap = d.length
  if (b.length > cap) {
    const msg = enc.encode(JSON.stringify({ error: 'result too large (' + b.length + ' bytes)' }))
    d.set(msg.subarray(0, cap), 0)
    Atomics.store(c, 1, Math.min(msg.length, cap))
  } else {
    d.set(b, 0)
    Atomics.store(c, 1, b.length)
  }
  Atomics.store(c, 0, state)
  Atomics.notify(c, 0)
}

const client = new pg.Client({ connectionString })
client.connect()
  .then(() => {
    Atomics.store(rctrl, 1, 0)
    Atomics.store(rctrl, 0, 1)
    Atomics.notify(rctrl, 0)
  })
  .catch((e) => writeOut2(2, String(e && e.message || e)))

function writeOut2(state, text) {
  const b = enc.encode(text)
  rdata.set(b.subarray(0, rdata.length), 0)
  Atomics.store(rctrl, 1, Math.min(b.length, rdata.length))
  Atomics.store(rctrl, 0, state)
  Atomics.notify(rctrl, 0)
}

parentPort.on('message', async (msg) => {
  const { sql, params } = msg
  try {
    const r = params && params.length ? await client.query(sql, params) : await client.query(sql)
    let payload
    if (Array.isArray(r)) {
      const last = r[r.length - 1] || {}
      payload = { rows: last.rows || [], rowCount: last.rowCount || 0 }
    } else {
      payload = { rows: r.rows || [], rowCount: r.rowCount || 0 }
    }
    writeOut(1, JSON.stringify(payload), ctrl, dataView)
  } catch (e) {
    writeOut(2, JSON.stringify({ error: String(e && e.message || e), code: e && e.code }), ctrl, dataView)
  }
})
