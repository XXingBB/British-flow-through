import { Worker } from 'node:worker_threads'
import config from './config.js'

// ---------------------------------------------------------------------------
// 同步门面：底层用 worker 承载 async 的 pg Client，主线程用 Atomics.wait 取结果。
// 这样业务代码（db.prepare(...).get/all/run、db.exec）无需改成 async。
// ---------------------------------------------------------------------------
const SAB_SIZE = 64 * 1024 * 1024
const sab = new SharedArrayBuffer(SAB_SIZE)
const ctrl = new Int32Array(sab, 0, 2)      // [0]=status(0 wait,1 ok,2 err), [1]=len
const out = new Uint8Array(sab, 8)

const readySab = new SharedArrayBuffer(8192)
const rctrl = new Int32Array(readySab, 0, 2)
const rout = new Uint8Array(readySab, 8)
const dec = new TextDecoder()
const enc = new TextEncoder()

const worker = new Worker(new URL('./pg-worker.mjs', import.meta.url), {
  workerData: { connectionString: config.databaseUrl, sab, readySab },
})
worker.unref()

// 同步等待连接就绪
;(function waitReady() {
  const r = Atomics.wait(rctrl, 0, 0, 30000)
  if (Atomics.load(rctrl, 0) === 0) throw new Error('PostgreSQL 连接超时：' + config.databaseUrl)
  if (Atomics.load(rctrl, 0) === 2) {
    const len = Atomics.load(rctrl, 1)
    throw new Error('PostgreSQL 连接失败：' + dec.decode(rout.subarray(0, len)))
  }
})()

function toPg(sql) {
  let s = '', n = 0, inStr = false
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]
    if (ch === "'") { inStr = !inStr; s += ch; continue }
    if (ch === '?' && !inStr) { n++; s += '$' + n; continue }
    s += ch
  }
  return s
}

function query(sql, params = []) {
  const isPragma = /^\s*PRAGMA/i.test(sql)
  if (isPragma) return { rows: [], rowCount: 0 }
  const pgSql = toPg(sql)
  const cleanParams = params.map((p) => (p === undefined ? null : p))
  Atomics.store(ctrl, 0, 0); Atomics.store(ctrl, 1, 0)
  worker.postMessage({ sql: pgSql, params: cleanParams })
  for (;;) {
    const r = Atomics.wait(ctrl, 0, 0, 60000)
    if (r === 'timed-out' && Atomics.load(ctrl, 0) === 0) throw new Error('PostgreSQL 查询超时')
    if (Atomics.load(ctrl, 0) !== 0) break
  }
  const status = Atomics.load(ctrl, 0)
  const len = Atomics.load(ctrl, 1)
  const payload = JSON.parse(dec.decode(out.subarray(0, len)))
  if (status === 2) { const e = new Error(payload.error || 'PostgreSQL error'); e.code = payload.code; throw e }
  return payload
}

function prepare(sql) {
  return {
    run(...args) {
      let s = sql
      if (/^\s*INSERT/i.test(s) && !/RETURNING/i.test(s)) s += ' RETURNING *'
      const r = query(s, args)
      return { changes: r.rowCount || 0, lastInsertRowid: r.rows && r.rows[0] ? r.rows[0].id : undefined }
    },
    get(...args) {
      const r = query(sql, args)
      return r.rows && r.rows.length ? r.rows[0] : undefined
    },
    all(...args) {
      const r = query(sql, args)
      return r.rows || []
    },
  }
}

function exec(sql) {
  if (/^\s*PRAGMA/i.test(sql)) return
  query(sql, [])
}

let transactionDepth = 0
let savepointId = 0

// The synchronous facade shares one PG connection. Never hold a transaction
// across await: other HTTP handlers would otherwise join the same transaction.
function transaction(fn) {
  if (fn?.constructor?.name === 'AsyncFunction') throw new TypeError('Database transactions must be synchronous')
  const outer = transactionDepth === 0
  const savepoint = `bft_sp_${++savepointId}`
  exec(outer ? 'BEGIN' : `SAVEPOINT ${savepoint}`)
  transactionDepth++
  try {
    const result = fn()
    if (result && typeof result.then === 'function') throw new TypeError('Database transactions must not return a Promise')
    exec(outer ? 'COMMIT' : `RELEASE SAVEPOINT ${savepoint}`)
    return result
  } catch (error) {
    exec(outer ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${savepoint}`)
    if (!outer) exec(`RELEASE SAVEPOINT ${savepoint}`)
    throw error
  } finally {
    transactionDepth--
  }
}

export const db = { prepare, exec, transaction }

const DEF = "to_char(now(),'YYYY-MM-DD HH24:MI:SS')"

export function initDb() {
  exec(`
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    nickname TEXT,
    email_verified INTEGER DEFAULT 0,
    exam_goal TEXT,
    target_score TEXT,
    exam_date TEXT,
    accent TEXT DEFAULT 'standard',
    onboarded INTEGER DEFAULT 0,
    role TEXT DEFAULT 'user',
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS email_codes (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL,
    code TEXT NOT NULL,
    purpose TEXT DEFAULT 'register',
    expires_at BIGINT NOT NULL,
    used INTEGER DEFAULT 0,
    created_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS refresh_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    revoked INTEGER DEFAULT 0,
    created_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS words (
    id TEXT PRIMARY KEY,
    word TEXT NOT NULL,
    phonetic TEXT,
    pos TEXT,
    meaning TEXT,
    exam TEXT NOT NULL,
    kind TEXT DEFAULT 'word',
    difficulty TEXT,
    freq INTEGER,
    sets INTEGER,
    exam_hits INTEGER DEFAULT 0,
    type TEXT,
    source_table TEXT,
    related TEXT,
    tags TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_words_exam ON words(exam, kind);
  CREATE INDEX IF NOT EXISTS idx_words_word ON words(word);

  CREATE TABLE IF NOT EXISTS user_word_progress (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    word_id TEXT NOT NULL,
    status TEXT DEFAULT 'new',
    ease REAL DEFAULT 2.5,
    interval_days REAL DEFAULT 0,
    repetitions INTEGER DEFAULT 0,
    due_at TEXT,
    last_reviewed_at TEXT,
    correct_count INTEGER DEFAULT 0,
    wrong_count INTEGER DEFAULT 0,
    created_at TEXT DEFAULT ${DEF},
    UNIQUE(user_id, word_id)
  );
  CREATE INDEX IF NOT EXISTS idx_uwp_user_due ON user_word_progress(user_id, due_at);

  CREATE TABLE IF NOT EXISTS review_logs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    word_id TEXT NOT NULL,
    rating INTEGER,
    prev_interval REAL,
    new_interval REAL,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS daily_stats (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    minutes INTEGER DEFAULT 0,
    words_learned INTEGER DEFAULT 0,
    writings INTEGER DEFAULT 0,
    sentences INTEGER DEFAULT 0,
    ai_calls INTEGER DEFAULT 0,
    UNIQUE(user_id, date)
  );

  CREATE TABLE IF NOT EXISTS writing_prompts (
    id TEXT PRIMARY KEY,
    exam TEXT NOT NULL,
    level TEXT,
    chinese TEXT NOT NULL,
    reference TEXT,
    hint TEXT
  );

  CREATE TABLE IF NOT EXISTS writing_submissions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    prompt_id TEXT,
    prompt_text TEXT,
    user_text TEXT,
    ai_raw TEXT,
    score REAL,
    level TEXT,
    labels_json TEXT,
    source TEXT,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS sentence_submissions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    word_id TEXT,
    word TEXT,
    step TEXT,
    user_text TEXT,
    ai_raw TEXT,
    score REAL,
    feedback_json TEXT,
    source TEXT,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS coach_messages (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS listening_items (
    id TEXT PRIMARY KEY,
    exam TEXT,
    title TEXT,
    en TEXT NOT NULL,
    zh TEXT,
    ord INTEGER DEFAULT 0,
    tags TEXT
  );

  CREATE TABLE IF NOT EXISTS user_plans (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    content_json TEXT NOT NULL,
    source TEXT,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS speaking_sessions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    scenario TEXT,
    messages_json TEXT,
    feedback_json TEXT,
    source TEXT,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS user_points (
    user_id INTEGER PRIMARY KEY,
    balance INTEGER DEFAULT 0,
    total_earned INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS point_logs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    action TEXT,
    points INTEGER,
    note TEXT,
    date TEXT,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS checkins (
    user_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    streak INTEGER DEFAULT 1,
    created_at TEXT DEFAULT ${DEF},
    PRIMARY KEY(user_id, date)
  );

  CREATE TABLE IF NOT EXISTS memberships (
    user_id INTEGER PRIMARY KEY,
    tier TEXT DEFAULT 'free',
    expires_at TEXT,
    avatar TEXT
  );

  CREATE TABLE IF NOT EXISTS redeem_logs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    item_id TEXT,
    cost INTEGER,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS user_bonus (
    user_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    ai_bonus INTEGER DEFAULT 0,
    PRIMARY KEY(user_id, date)
  );

  CREATE TABLE IF NOT EXISTS feature_usage (
    user_id INTEGER NOT NULL,
    feature TEXT NOT NULL,
    month TEXT NOT NULL,
    count INTEGER DEFAULT 0,
    PRIMARY KEY(user_id, feature, month)
  );

  CREATE TABLE IF NOT EXISTS site_content (
    id SERIAL PRIMARY KEY,
    slot TEXT DEFAULT 'announcement',
    title TEXT,
    content TEXT,
    link TEXT,
    sort INTEGER DEFAULT 0,
    active INTEGER DEFAULT 1,
    updated_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS user_profile (
    user_id INTEGER PRIMARY KEY,
    vocab_estimate INTEGER,
    cefr TEXT,
    baseline_pct REAL,
    assessed_at TEXT,
    predicted_score REAL,
    predicted_band TEXT,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS assessment_sessions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    exam TEXT,
    questions_json TEXT,
    submitted INTEGER DEFAULT 0,
    result_json TEXT,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS mock_papers (
    id TEXT PRIMARY KEY,
    exam TEXT,
    title TEXT,
    level TEXT,
    duration_min INTEGER,
    intro TEXT,
    writing_prompt TEXT,
    writing_reference TEXT,
    reading_passage TEXT,
    total_points REAL DEFAULT 100
  );

  CREATE TABLE IF NOT EXISTS mock_questions (
    id TEXT PRIMARY KEY,
    paper_id TEXT,
    section TEXT,
    ord INTEGER,
    type TEXT,
    stem TEXT,
    options_json TEXT,
    answer INTEGER,
    analysis TEXT,
    points REAL
  );

  CREATE TABLE IF NOT EXISTS mock_attempts (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    paper_id TEXT,
    answers_json TEXT,
    writing_text TEXT,
    score REAL,
    total REAL,
    section_json TEXT,
    band TEXT,
    weak_json TEXT,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS grammar_nodes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT,
    level TEXT,
    summary TEXT,
    content TEXT,
    examples_json TEXT,
    tags TEXT,
    sort INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS grammar_edges (
    id SERIAL PRIMARY KEY,
    child_id TEXT,
    parent_id TEXT,
    relation TEXT DEFAULT 'prereq'
  );

  CREATE TABLE IF NOT EXISTS wrong_questions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    source TEXT,
    ref_id TEXT,
    section TEXT,
    knowledge_point TEXT,
    stem TEXT,
    options_json TEXT,
    answer_idx INTEGER,
    chosen_idx INTEGER,
    analysis TEXT,
    resolved INTEGER DEFAULT 0,
    retry_correct INTEGER DEFAULT 0,
    created_at TEXT DEFAULT ${DEF},
    UNIQUE(user_id, source, ref_id)
  );

  CREATE TABLE IF NOT EXISTS grammar_questions (
    id TEXT PRIMARY KEY,
    node_id TEXT,
    stem TEXT NOT NULL,
    options_json TEXT,
    answer INTEGER,
    analysis TEXT,
    level TEXT
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    type TEXT,
    title TEXT,
    content TEXT,
    link TEXT,
    read INTEGER DEFAULT 0,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS translation_prompts (
    id TEXT PRIMARY KEY,
    exam TEXT,
    level TEXT,
    source_text TEXT NOT NULL,
    reference TEXT,
    hint TEXT
  );

  CREATE TABLE IF NOT EXISTS submit_events (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    kind TEXT,
    created_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS word_meta (
    word_id TEXT PRIMARY KEY,
    phonetic_uk TEXT,
    phonetic_us TEXT,
    senses_json TEXT,
    examples_json TEXT,
    collocations_json TEXT,
    family_json TEXT,
    tip TEXT,
    cefr TEXT,
    topic TEXT
  );

  CREATE TABLE IF NOT EXISTS kb_articles (
    id TEXT PRIMARY KEY,
    category TEXT,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    keywords TEXT,
    sort INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS community_posts (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    likes INTEGER DEFAULT 0,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS post_likes (
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT ${DEF},
    PRIMARY KEY(post_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS study_groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    goal TEXT,
    sort INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS group_members (
    group_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    joined_at TEXT DEFAULT ${DEF},
    PRIMARY KEY(group_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS industry_packs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT,
    sort INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS industry_words (
    id TEXT PRIMARY KEY,
    pack_id TEXT,
    word TEXT NOT NULL,
    pos TEXT,
    meaning TEXT,
    example TEXT,
    sort INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS pack_word_status (
    user_id INTEGER NOT NULL,
    word_id TEXT NOT NULL,
    learned INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT ${DEF},
    PRIMARY KEY(user_id, word_id)
  );

  CREATE TABLE IF NOT EXISTS invite_records (
    id SERIAL PRIMARY KEY,
    inviter_id INTEGER NOT NULL,
    invitee_id INTEGER NOT NULL,
    code TEXT,
    points INTEGER DEFAULT 0,
    created_at TEXT DEFAULT ${DEF},
    UNIQUE(invitee_id)
  );

  CREATE TABLE IF NOT EXISTS word_datasets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    filename TEXT,
    format TEXT,
    exam TEXT,
    word_count INTEGER DEFAULT 0,
    note TEXT,
    created_at TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS visit_stats (
    ip TEXT PRIMARY KEY,
    country TEXT,
    region TEXT,
    hits INTEGER DEFAULT 0,
    user_id INTEGER,
    first_seen TEXT DEFAULT ${DEF},
    last_seen TEXT DEFAULT ${DEF}
  );

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    product_id TEXT,
    product_name TEXT,
    amount_cents INTEGER,
    type TEXT,
    days INTEGER,
    points INTEGER,
    provider TEXT,
    status TEXT DEFAULT 'pending',
    transaction_id TEXT,
    raw_json TEXT,
    created_at TEXT DEFAULT ${DEF},
    paid_at TEXT
  );

  CREATE TABLE IF NOT EXISTS mobile_sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    client_id TEXT,
    refresh_hash TEXT,
    idle_expires BIGINT,
    absolute_expires BIGINT,
    revoked INTEGER DEFAULT 0,
    created_at TEXT DEFAULT ${DEF},
    last_used_at TEXT DEFAULT ${DEF}
  );
  CREATE TABLE IF NOT EXISTS mobile_refresh_ops (
    session_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    old_hash TEXT,
    request_hash TEXT,
    response_enc TEXT,
    replay_until BIGINT,
    created_at TEXT DEFAULT ${DEF},
    PRIMARY KEY(session_id, operation_id)
  );
  CREATE TABLE IF NOT EXISTS mobile_clients (
    user_id INTEGER NOT NULL,
    client_id TEXT NOT NULL,
    last_terminal_seq BIGINT DEFAULT 0,
    expected_seq BIGINT DEFAULT 1,
    created_at TEXT DEFAULT ${DEF},
    PRIMARY KEY(user_id, client_id)
  );

  CREATE TABLE IF NOT EXISTS mobile_catalog_state (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton),
    epoch BIGINT NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS mobile_catalog_word_ids (
    word_id TEXT PRIMARY KEY,
    first_seen_at TEXT DEFAULT ${DEF},
    retired_at TEXT
  );
  CREATE TABLE IF NOT EXISTS mobile_sync_heads (
    user_id INTEGER PRIMARY KEY,
    revision BIGINT NOT NULL DEFAULT 0,
    min_retained_revision BIGINT NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS mobile_review_events (
    user_id INTEGER NOT NULL,
    event_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    client_seq BIGINT NOT NULL,
    word_id TEXT NOT NULL,
    canonical_hash TEXT NOT NULL,
    immutable_payload TEXT NOT NULL,
    outcome TEXT NOT NULL,
    receipt_revision BIGINT NOT NULL,
    receipt TEXT NOT NULL,
    received_at TEXT DEFAULT ${DEF},
    PRIMARY KEY(user_id, event_id),
    UNIQUE(user_id, client_id, client_seq)
  );
  CREATE TABLE IF NOT EXISTS mobile_vocab_changes (
    user_id INTEGER NOT NULL,
    revision BIGINT NOT NULL,
    delta TEXT NOT NULL,
    committed_at TEXT DEFAULT ${DEF},
    PRIMARY KEY(user_id, revision)
  );
  CREATE TABLE IF NOT EXISTS mobile_snapshots (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    epoch BIGINT NOT NULL,
    at_revision BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    created_at TEXT DEFAULT ${DEF}
  );
  CREATE TABLE IF NOT EXISTS mobile_snapshot_rows (
    snapshot_id TEXT NOT NULL,
    word_id TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY(snapshot_id, word_id)
  );
  `)

  // 轻量迁移：为旧库补齐后加的列（PG information_schema）
  const ensureColumn = (table, col, type) => {
    const rows = db.prepare("SELECT column_name FROM information_schema.columns WHERE table_name = ?").all(table)
    const cols = rows.map((r) => r.column_name)
    if (cols.length && !cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`)
  }
  ensureColumn('sentence_submissions', 'source', 'TEXT')
  ensureColumn('users', 'role', "TEXT DEFAULT 'user'")
  ensureColumn('mock_papers', 'reading_passage', 'TEXT')
  ensureColumn('users', 'invite_code', 'TEXT')
  ensureColumn('users', 'invited_by', 'INTEGER')
  ensureColumn('words', 'dataset_id', 'TEXT')
  ensureColumn('users', 'last_ip', 'TEXT')
  ensureColumn('users', 'last_login_at', 'TEXT')
  ensureColumn('users', 'register_ip', 'TEXT')
  ensureColumn('community_posts', 'hidden', 'INTEGER DEFAULT 0')
  ensureColumn('user_word_progress', 'progress_version', 'BIGINT DEFAULT 0')
  ensureColumn('user_word_progress', 'last_applied_event_id', 'TEXT')

  return db
}

export function wordsCount() {
  try { return Number(db.prepare('SELECT COUNT(*) c FROM words').get().c) } catch { return 0 }
}

export function getWordById(id) {
  return db.prepare('SELECT * FROM words WHERE id = ?').get(id)
}

export default db
