// 构建 RAG 索引：解析资料 -> 分块 -> 本地 embedding -> 写入 rag_chunks
//
// 用法：
//   node scripts/build_rag_index.mjs                 # 索引 data/rag_sources 下全部 .md/.txt/.pdf
//   node scripts/build_rag_index.mjs --dir <目录>     # 指定资料目录
//   node scripts/build_rag_index.mjs --limit 20      # 只处理前 N 个文件（试跑）
//   node scripts/build_rag_index.mjs --exam cet4     # 给分块打考试标签（可用于检索过滤）
//   node scripts/build_rag_index.mjs --dry-run       # 只解析+分块，不 embedding、不入库
//   node scripts/build_rag_index.mjs --chunk 450 --overlap 60
//
// 幂等：按 source_file 先删后插；重复导入同一文件不会产生脏数据。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { Pool } from '../server/src/pg.js'
import config from '../server/src/config.js'
import { embed, EMBED_DIM } from '../server/src/embedding.js'

const require = createRequire(new URL('../server/src/_rag_resolver.js', import.meta.url))

function parseArgs(argv) {
  const out = { dir: path.join(config.root, 'data', 'rag_sources'), limit: 0, exam: null, dryRun: false, chunk: 450, overlap: 60, minChars: 40 }
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dir') out.dir = path.resolve(argv[++i])
    else if (a === '--limit') out.limit = Number(argv[++i]) || 0
    else if (a === '--exam') out.exam = argv[++i] || null
    else if (a === '--dry-run') out.dryRun = true
    else if (a === '--chunk') out.chunk = Number(argv[++i]) || 450
    else if (a === '--overlap') out.overlap = Number(argv[++i]) || 60
  }
  return out
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return []
  const out = []
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name)
      if (ent.isDirectory()) walk(p)
      else if (/\.(md|txt|markdown)$/i.test(ent.name) || /\.pdf$/i.test(ent.name)) out.push(p)
    }
  }
  walk(dir)
  return out.sort()
}

async function extractText(file) {
  if (/\.pdf$/i.test(file)) {
    const pdfParse = require('pdf-parse')
    const buf = fs.readFileSync(file)
    const data = await pdfParse(buf)
    return data.text || ''
  }
  return fs.readFileSync(file, 'utf8')
}

// 按段落切分，再按字符预算打包；保留重叠，减少跨段截断。
function chunkText(text, { size = 450, overlap = 60, minChars = 40 } = {}) {
  let t = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (!t) return []
  const paras = t.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const chunks = []
  let buf = ''
  const flush = () => {
    const s = buf.trim()
    if (s.length >= minChars) chunks.push(s)
    buf = ''
  }
  for (const p of paras) {
    if (p.length >= size) {
      flush()
      // 超长段落按 size 硬切，带重叠
      for (let i = 0; i < p.length; i += size - overlap) {
        const seg = p.slice(i, i + size).trim()
        if (seg.length >= minChars) chunks.push(seg)
        if (i + size >= p.length) break
      }
      continue
    }
    if ((buf + '\n' + p).length > size) {
      flush()
      // 用上一段尾部做重叠
      const tail = chunks.length ? chunks[chunks.length - 1].slice(-overlap) : ''
      buf = tail + (tail ? ' ' : '') + p
    } else {
      buf = buf ? buf + '\n' + p : p
    }
  }
  flush()
  return chunks
}

function hashText(s) {
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 16)
}

async function main() {
  const args = parseArgs(process.argv)
  const files = listFiles(args.dir)
  const picked = args.limit > 0 ? files.slice(0, args.limit) : files
  console.log(`[rag-index] dir=${args.dir} files=${files.length} picked=${picked.length} dryRun=${args.dryRun}`)

  // 先离线解析+分块，便于 dry-run 与统计
  const docs = []
  for (const file of picked) {
    try {
      const text = await extractText(file)
      const chunks = chunkText(text, { size: args.chunk, overlap: args.overlap, minChars: args.minChars })
      const sourceFile = path.basename(file)
      docs.push({ file, sourceFile, docHash: hashText(text), chunks })
      console.log(`  - ${sourceFile}: ${chunks.length} chunks`)
    } catch (e) {
      console.warn(`  ! skip ${path.basename(file)}: ${e.message}`)
    }
  }
  const total = docs.reduce((s, d) => s + d.chunks.length, 0)
  console.log(`[rag-index] parsed ${docs.length} docs, ${total} chunks`)

  if (args.dryRun) {
    const sample = docs.flatMap((d) => d.chunks.slice(0, 1)).slice(0, 3)
    sample.forEach((s, i) => console.log(`\n--- sample chunk ${i + 1} ---\n${s.slice(0, 240)}`))
    return { docs: docs.length, chunks: total, dryRun: true }
  }

  const table = process.env.RAG_TABLE || 'rag_chunks'
  const pool = new Pool({ connectionString: config.databaseUrl })
  let written = 0
  try {
    await pool.query('CREATE EXTENSION IF NOT EXISTS vector')
    await pool.query(`CREATE TABLE IF NOT EXISTS ${table} (
      id SERIAL PRIMARY KEY, source_file TEXT NOT NULL, doc_hash TEXT, exam TEXT,
      chunk_index INTEGER NOT NULL, content TEXT NOT NULL, token_count INTEGER,
      embedding vector(${EMBED_DIM}) NOT NULL, created_at TIMESTAMP DEFAULT now())`)

    for (const doc of docs) {
      if (!doc.chunks.length) continue
      const vectors = []
      for (let i = 0; i < doc.chunks.length; i++) {
        const v = await embed(doc.chunks[i])
        if (!v) throw new Error('embedding 返回空')
        vectors.push(v)
        if ((i + 1) % 20 === 0) console.log(`    embedded ${i + 1}/${doc.chunks.length}`)
      }
      // 幂等：同一 source_file 先删后插（事务内）
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(`DELETE FROM ${table} WHERE source_file = $1`, [doc.sourceFile])
        for (let i = 0; i < doc.chunks.length; i++) {
          await client.query(
            `INSERT INTO ${table} (source_file, doc_hash, exam, chunk_index, content, token_count, embedding)
             VALUES ($1,$2,$3,$4,$5,$6,$7::vector)`,
            [doc.sourceFile, doc.docHash, args.exam, i, doc.chunks[i], Math.ceil(doc.chunks[i].length / 2), '[' + vectors[i].join(',') + ']']
          )
          written++
        }
        await client.query('COMMIT')
        console.log(`  ✓ ${doc.sourceFile}: ${doc.chunks.length} chunks written`)
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {})
        throw e
      } finally {
        client.release()
      }
    }
    const cnt = await pool.query(`SELECT COUNT(*)::int AS c FROM ${table}`)
    console.log(`[rag-index] done. written=${written}, total_in_table=${cnt.rows[0].c}`)
    return { docs: docs.length, chunks: total, written, totalInTable: cnt.rows[0].c }
  } finally {
    await pool.end()
  }
}

main()
  .then((r) => { console.log('[rag-index]', JSON.stringify(r)) })
  .catch((e) => { console.error('[rag-index] failed:', e); process.exit(1) })
