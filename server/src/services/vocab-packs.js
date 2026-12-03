// 词包接口（FR-005）——异步、连接无关（由 Worker 只读连接执行）
// 词包按 exam 生成不可变 manifest / 分片；分片为规范 UTF-8 JSON，sha256 与 manifest 一致。
// 说明：M0 不持久化词包版本存储，packVersion/sha256 由 (exam,kind,词数,catalogEpoch) 确定性推导，
//       内容或 epoch 不变则版本稳定；真正"发布版本冻结"需后续加 pack 存储表（记为遗留项）。
import crypto from 'node:crypto'

export class PackError extends Error {
  constructor(code, status, message) { super(message || code); this.code = code; this.status = status || 400 }
}
const CHUNK = 500
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex') }
function examOf(packId) { const s = String(packId || ''); return s.endsWith('-core') ? s.slice(0, -5) : s }
function mapItem(w) {
  let tags = []
  try { tags = JSON.parse(w.tags || '[]') } catch {}
  return { id: w.id, word: w.word, phonetic: w.phonetic, pos: w.pos, meaning: w.meaning, exam: w.exam, kind: w.kind, difficulty: w.difficulty, freq: w.freq, tags }
}
async function getEpoch(client) { return Number((await client.query('SELECT epoch FROM mobile_catalog_state WHERE singleton=TRUE')).rows[0]?.epoch || 1) }
async function fetchItems(client, ids) {
  if (!ids.length) return []
  const rows = (await client.query('SELECT id, word, phonetic, pos, meaning, exam, kind, difficulty, freq, tags FROM words WHERE id = ANY($1) ORDER BY id', [ids])).rows
  return rows.map(mapItem)
}
async function examIds(client, exam, kind) {
  return (await client.query('SELECT id FROM words WHERE exam=$1 AND kind=$2 ORDER BY id', [exam, kind])).rows.map(r => r.id)
}

export async function listPacks(client, { exam, kind = 'word' }) {
  const exams = exam ? [exam] : ['cet4', 'cet6', 'kaoyan']
  const packs = []
  for (const ex of exams) {
    const ids = await examIds(client, ex, kind)
    if (!ids.length) continue
    const man = await buildManifestFromIds(client, ex, kind, ids, null)
    packs.push({ packId: ex + '-core', packVersion: man.packVersion, schemaVersion: 1, exam: ex, kind, wordCount: man.wordCount, totalBytes: man.totalBytes, licenseNotice: man.licenseNotice, manifestPath: `/api/mobile/v1/packs/${ex}-core/manifest` })
  }
  return { catalogEpoch: String(await getEpoch(client)), packs, generatedAt: new Date().toISOString() }
}

async function buildManifestFromIds(client, exam, kind, ids, reqVersion) {
  const ep = await getEpoch(client)
  const packVersion = 'sha256:' + sha256(`${exam}:${kind}:${ids.length}:${ep}`).slice(0, 16)
  if (reqVersion && reqVersion !== packVersion) throw new PackError('PACK_NOT_FOUND', 404, '该词包版本不存在')
  const chunks = []
  for (let i = 0; i < ids.length; i += CHUNK) {
    const items = await fetchItems(client, ids.slice(i, i + CHUNK))
    const json = JSON.stringify(items)
    chunks.push({ chunkId: String(i / CHUNK), bytes: Buffer.byteLength(json, 'utf8'), sha256: sha256(json), wordCount: items.length })
  }
  return {
    packId: exam + '-core', packVersion, catalogEpoch: String(ep), schemaVersion: 1, exam, kind,
    wordCount: ids.length, totalBytes: chunks.reduce((a, c) => a + c.bytes, 0),
    licenseNotice: '平台自有/授权词表', audio: { mode: 'native-tts', bundled: false },
    chunks, publishedAt: new Date().toISOString(),
  }
}

export async function packManifest(client, { packId, version, kind = 'word' }) {
  const exam = examOf(packId)
  const ids = await examIds(client, exam, kind)
  if (!ids.length) throw new PackError('PACK_NOT_FOUND', 404, '词包不存在')
  return buildManifestFromIds(client, exam, kind, ids, version || null)
}

export async function packChunk(client, { packId, chunkId, version, kind = 'word' }) {
  const exam = examOf(packId)
  const ids = await examIds(client, exam, kind)
  if (!ids.length) throw new PackError('PACK_NOT_FOUND', 404, '词包不存在')
  const ep = await getEpoch(client)
  const packVersion = 'sha256:' + sha256(`${exam}:${kind}:${ids.length}:${ep}`).slice(0, 16)
  if (version && version !== packVersion) throw new PackError('PACK_NOT_FOUND', 404, '该词包版本不存在')
  const off = Number(chunkId) * CHUNK
  if (!Number.isInteger(off) || off < 0) throw new PackError('INVALID_REQUEST', 400, 'chunkId 非法')
  const items = await fetchItems(client, ids.slice(off, off + CHUNK))
  const json = JSON.stringify(items)
  return { chunkId: String(chunkId), json, etag: '"' + sha256(json).slice(0, 32) + '"', wordCount: items.length }
}
