#!/usr/bin/env node
// 将 .deploy/etl_out 的 ETL 产物导入服务器 PostgreSQL 的 exam_*/vocab_* 表。
// 用法: node scripts/etl/import_exam_bank.mjs <etl_out_dir>
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { Client } from '../../server/src/pg.js'
import config from '../../server/src/config.js'

const dir = process.argv[2] || path.resolve(process.cwd(), '.deploy/etl_out')
const client = new Client({ connectionString: config.databaseUrl })
await client.connect()

function chunk(a, n) { const r=[]; for (let i=0;i<a.length;i+=n) r.push(a.slice(i,i+n)); return r }
function val(x) { if (x === undefined) return null; if (x === true) return 1; if (x === false) return 0; return x }

async function insertMany(table, cols, rows, { onConflict = '' } = {}) {
  if (!rows.length) return 0
  const cs = Math.max(1, Math.floor(2000 / cols.length))
  let n = 0
  for (const part of chunk(rows, cs)) {
    const ph = []
    const vals = []
    for (let i = 0; i < part.length; i++) {
      const row = part[i]
      ph.push('(' + cols.map((c, j) => '$' + (i * cols.length + j + 1)).join(',') + ')')
      for (const c of cols) vals.push(val(row[c]))
    }
    const sql = `INSERT INTO ${table} (${cols.join(',')}) VALUES ${ph.join(',')} ${onConflict}`
    await client.query(sql, vals)
    n += part.length
  }
  return n
}

const sources = JSON.parse(fs.readFileSync(path.join(dir, 'sources.json'), 'utf8'))

// 1) 清空并重灌（幂等）
await client.query('BEGIN')
await client.query(`TRUNCATE TABLE source_documents, exam_papers, question_groups, questions, exam_blueprints, blueprint_slots,
  exam_instances, exam_instance_questions, question_usage, exam_attempts, exam_answers,
  vocab_lists, vocab_source_items, vocab_words, vocab_word_links RESTART IDENTITY CASCADE`)

// 2) source_documents
const sCols = ['id','exam_code','year','month','set_no','doc_role','title','file_path','file_sha256','page_count','source_url','source_group','parse_status','parse_version','parse_meta']
await insertMany('source_documents', sCols, sources.map(x => Object.fromEntries(sCols.map(c => [c, x[c] ?? null]))))

// 3) papers + groups + questions
let lines = (await fs.promises.readFile(path.join(dir, 'papers.jsonl'), 'utf8')).split('\n').filter(Boolean)
const papers = lines.map(JSON.parse)
const sourceTitle = Object.fromEntries(sources.map(s => [s.id, s.title]))
const pRows = papers.map(p => ({
  id: p.paper_id, exam_code: p.exam_code, year: p.year, month: p.month, set_no: p.set_no,
  title: sourceTitle[p.paper_document_id] || p.title || p.paper_id,
  duration_min: p.duration_min, total_score: p.total_score,
  paper_document_id: p.paper_document_id, answer_document_id: p.answer_document_id,
}))
await insertMany('exam_papers', ['id','exam_code','year','month','set_no','title','duration_min','total_score','paper_document_id','answer_document_id'], pRows)

// group review_status: all its questions review ok -> ok; question review from etl
const qByGroup = {}
for (const p of papers) for (const q of p.questions) { (qByGroup[q.group_id] ||= []).push(q) }
const gRows = []
for (const p of papers) for (const g of p.groups) {
  const qs = qByGroup[g.id] || []
  const ok = qs.length > 0 && qs.every(q => q.review_status === 'ok')
  gRows.push({ ...g, review_status: ok ? 'ok' : 'needs_review' })
}
const gCols = ['id','paper_id','source_document_id','part_code','section_code','group_type','seq','title','material_text','material_lang','word_bank_json','transcript_text','audio_status','audio_url','page_from','page_to','sub_type','required_context','review_status','content_hash']
await insertMany('question_groups', gCols, gRows.map(x => Object.fromEntries(gCols.map(c => [c, x[c] ?? null]))))

const qCols = ['id','group_id','paper_id','source_document_id','question_no','task_no','ord','qtype','sub_type','stem','options_json','answer_key','answer_text','answer_explained','analysis_json','analysis_raw','points','difficulty','tags_json','source_page','content_hash','review_status']
const qRows = papers.flatMap(p => p.questions.map(q => Object.fromEntries(qCols.map(c => [c, q[c] ?? null]))))
await insertMany('questions', qCols, qRows)

// 4) blueprints
const bp = [
  { id:'cet4-v1', exam_code:'cet4', version:'v1', total_score:710, scale:710, duration_min:125, is_active:1,
    slots: [
      ['writing','I','Writing','writing','writing',1,1,106.5,.15],
      ['listening_a','II','Listening A','listening_single_choice','listening_block',3,7,7.1,.07],
      ['listening_b','II','Listening B','listening_single_choice','listening_block',2,8,7.1,.08],
      ['listening_c','II','Listening C','listening_single_choice','listening_block',3,10,14.2,.20],
      ['reading_a','III','选词填空','banked_cloze','banked_cloze',1,10,3.55,.05],
      ['reading_b','III','长篇阅读','matching','matching',1,10,7.1,.10],
      ['reading_c','III','仔细阅读','single_choice','reading_passage',2,10,14.2,.20],
      ['translation','IV','翻译','translation','translation',1,1,106.5,.15],
    ]},
  { id:'cet6-v1', exam_code:'cet6', version:'v1', total_score:710, scale:710, duration_min:125, is_active:1,
    slots: [
      ['writing','I','Writing','writing','writing',1,1,106.5,.15],
      ['listening_a','II','Listening A','listening_single_choice','listening_block',2,8,7.1,.08],
      ['listening_b','II','Listening B','listening_single_choice','listening_block',2,7,7.1,.07],
      ['listening_c','II','Listening C','listening_single_choice','listening_block',3,10,14.2,.20],
      ['reading_a','III','选词填空','banked_cloze','banked_cloze',1,10,3.55,.05],
      ['reading_b','III','长篇阅读','matching','matching',1,10,7.1,.10],
      ['reading_c','III','仔细阅读','single_choice','reading_passage',2,10,14.2,.20],
      ['translation','IV','翻译','translation','translation',1,1,106.5,.15],
    ]},
  { id:'kaoyan1-v1', exam_code:'kaoyan1', version:'v1', total_score:100, scale:100, duration_min:180, is_active:1,
    slots: [
      ['use_of_english','I','Use of English','single_choice','use_of_english',1,20,.5,.10],
      ['reading_a','II','Reading Part A','single_choice','reading_passage',4,20,2,.40],
      ['reading_b','II','Reading Part B','matching','new_type',1,5,2,.10],
      ['reading_c','II','Reading Part C','translation','translation',1,5,2,.10],
      ['writing_a','III','Writing Part A','writing','writing',1,1,10,.10],
      ['writing_b','III','Writing Part B','writing','writing',1,1,20,.20],
    ]},
  { id:'kaoyan2-v1', exam_code:'kaoyan2', version:'v1', total_score:100, scale:100, duration_min:180, is_active:1,
    slots: [
      ['use_of_english','I','Use of English','single_choice','use_of_english',1,20,.5,.10],
      ['reading_a','II','Reading Part A','single_choice','reading_passage',4,20,2,.40],
      ['reading_b','II','Reading Part B','matching','new_type',1,5,2,.10],
      ['translation','III','Translation','translation','translation',1,1,15,.15],
      ['writing_a','IV','Writing Part A','writing','writing',1,1,10,.10],
      ['writing_b','IV','Writing Part B','writing','writing',1,1,15,.15],
    ]},
]
for (const b of bp) {
  await client.query(`INSERT INTO exam_blueprints (id,exam_code,version,total_score,scale,duration_min,is_active,config_json) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [b.id,b.exam_code,b.version,b.total_score,b.scale,b.duration_min,b.is_active,JSON.stringify({source:'BFT 题库切片入库方案 2026-12-23'})])
  let seq=0
  for (const [section_code,part_code,name,qtype,group_type,group_count,qcount,per,raw] of b.slots) {
    seq++
    await client.query(`INSERT INTO blueprint_slots (id,blueprint_id,seq,part_code,section_code,name,qtype,question_count,per_score,raw_weight,score_total,group_type,group_count,allowed_group_sizes_json,required)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [`${b.id}-s${seq}`, b.id, seq, part_code, section_code, name, qtype, qcount, per, raw, Math.round(per*qcount*100)/100, group_type, group_count, null, 1])
  }
}

// 5) vocab
const vstats = JSON.parse(fs.readFileSync(path.join(dir, 'vocab_stats.json'), 'utf8'))
const vItemText = fs.readFileSync(path.join(dir, 'vocab_items.jsonl'), 'utf8')
const vitems = vItemText.split('\n').filter(Boolean).map(JSON.parse)
// 部分列表原始 row_no 有重复（粘行），导入时按列表重置为连续行号
{
  const seq = new Map()
  for (const it of vitems) { const n = (seq.get(it.list_code) || 0) + 1; seq.set(it.list_code, n); it.row_no = n }
}
await insertMany('vocab_lists', ['id','name','entry_count','note'], Object.entries(vstats).map(([code,s]) => ({
  id: code, name: s.file, entry_count: s.parsed, note: `expected ${s.expected}`,
})))
const vsCols = ['list_code','row_no','raw','word','phonetic','pos','meanings_json','difficulty','total_count','set_count','exam_point_count','is_rare','related_json','extra_json']
await insertMany('vocab_source_items', vsCols, vitems.map(it => ({
  list_code: it.list_code, row_no: it.row_no, raw: it.raw || '', word: it.word || '', phonetic: it.phonetic || '',
  pos: it.pos || '', meanings_json: JSON.stringify([it.meaning || '']), difficulty: it.difficulty || '',
  total_count: it.total_count ?? null, set_count: it.set_count ?? null, exam_point_count: it.exam_point_count ?? null,
  is_rare: it.is_rare || 0, related_json: null, extra_json: JSON.stringify({page: it.page ?? null}),
})))
// master words from items with word
const wmap = new Map()
for (const it of vitems) {
  const k = String(it.word || '').trim().toLowerCase()
  if (!k) continue
  let w = wmap.get(k)
  if (!w) { w = { word_key:k, word:String(it.word).trim(), phonetic:it.phonetic||'', pos:it.pos||'', common_meaning:it.meaning||'', difficulty:it.difficulty||'', exam_tags_json:JSON.stringify([it.list_code]) }; wmap.set(k,w) }
  else { if (!w.phonetic && it.phonetic) w.phonetic=it.phonetic; if (!w.common_meaning && it.meaning) w.common_meaning=it.meaning }
}
await insertMany('vocab_words', ['word_key','word','phonetic','pos','common_meaning','difficulty','exam_tags_json'], [...wmap.values()])
// links
const links = []
for (const it of vitems) {
  const k = String(it.word||'').trim().toLowerCase(); if(!k) continue
  links.push({ word_key:k, list_code:it.list_code, row_no:it.row_no, frequency:it.total_count??null, exam_point_count:it.exam_point_count??null, is_rare:it.is_rare||0 })
}
await insertMany('vocab_word_links', ['word_key','list_code','row_no','frequency','exam_point_count','is_rare'], links,
  { onConflict: 'ON CONFLICT (word_key, list_code, row_no) DO NOTHING' })

await client.query('COMMIT')
const counts = {}
for (const t of ['source_documents','exam_papers','question_groups','questions','exam_blueprints','blueprint_slots','vocab_lists','vocab_source_items','vocab_words','vocab_word_links']) {
  const r=await client.query(`SELECT COUNT(*)::int c FROM ${t}`); counts[t]=r.rows[0].c
}
console.log(JSON.stringify({ imported: counts, sources: sources.length, papers: papers.length, qrows: qRows.length, vitems: vitems.length }, null, 2))
await client.end()
