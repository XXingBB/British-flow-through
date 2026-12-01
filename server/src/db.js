import { DatabaseSync } from 'node:sqlite'
import config from './config.js'

export const db = new DatabaseSync(config.dbPath)
// 多进程（api/admin 共用同一 SQLite）并发保护
try { db.exec('PRAGMA busy_timeout = 8000;') } catch {}
try {
  const m = db.prepare('PRAGMA journal_mode').get()
  const mode = m ? String(m.journal_mode || '').toLowerCase() : ''
  if (mode !== 'wal') db.exec('PRAGMA journal_mode = WAL;')
} catch (e) { console.warn('[db] set WAL skipped:', e.message) }
try { db.exec('PRAGMA foreign_keys = ON;') } catch {}

export function initDb() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    nickname TEXT,
    email_verified INTEGER DEFAULT 0,
    exam_goal TEXT,
    target_score TEXT,
    exam_date TEXT,
    accent TEXT DEFAULT 'standard',
    onboarded INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS email_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL,
    code TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'register',
    expires_at INTEGER NOT NULL,
    used INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS refresh_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, word_id)
  );
  CREATE INDEX IF NOT EXISTS idx_uwp_user_due ON user_word_progress(user_id, due_at);

  CREATE TABLE IF NOT EXISTS review_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    word_id TEXT NOT NULL,
    rating INTEGER,
    prev_interval REAL,
    new_interval REAL,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS daily_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    prompt_id TEXT,
    prompt_text TEXT,
    user_text TEXT,
    ai_raw TEXT,
    score REAL,
    level TEXT,
    labels_json TEXT,
    source TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sentence_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    word_id TEXT,
    word TEXT,
    step TEXT,
    user_text TEXT,
    ai_raw TEXT,
    score REAL,
    feedback_json TEXT,
    source TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS coach_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    content_json TEXT NOT NULL,
    source TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS speaking_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    scenario TEXT,
    messages_json TEXT,
    feedback_json TEXT,
    source TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS user_points (
    user_id INTEGER PRIMARY KEY,
    balance INTEGER DEFAULT 0,
    total_earned INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS point_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    action TEXT,
    points INTEGER,
    note TEXT,
    date TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS checkins (
    user_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    streak INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY(user_id, date)
  );

  CREATE TABLE IF NOT EXISTS memberships (
    user_id INTEGER PRIMARY KEY,
    tier TEXT DEFAULT 'free',
    expires_at TEXT,
    avatar TEXT
  );

  CREATE TABLE IF NOT EXISTS redeem_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    item_id TEXT,
    cost INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot TEXT DEFAULT 'announcement',
    title TEXT,
    content TEXT,
    link TEXT,
    sort INTEGER DEFAULT 0,
    active INTEGER DEFAULT 1,
    updated_at TEXT DEFAULT (datetime('now'))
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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    exam TEXT,
    questions_json TEXT,
    submitted INTEGER DEFAULT 0,
    result_json TEXT,
    created_at TEXT DEFAULT (datetime('now'))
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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    paper_id TEXT,
    answers_json TEXT,
    writing_text TEXT,
    score REAL,
    total REAL,
    section_json TEXT,
    band TEXT,
    weak_json TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  `)

  // 轻量迁移：为旧库补齐后加的列
  const ensureColumn = (table, col, type) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`)
  }
  ensureColumn('sentence_submissions', 'source', 'TEXT')
  ensureColumn('users', 'role', "TEXT DEFAULT 'user'")
  ensureColumn('mock_papers', 'reading_passage', 'TEXT')

  return db
}

/** 首次启动若词库为空则自动灌数据 */
export function wordsCount() {
  try {
    return db.prepare('SELECT COUNT(*) c FROM words').get().c
  } catch {
    return 0
  }
}

export function getWordById(id) {
  return db.prepare('SELECT * FROM words WHERE id = ?').get(id)
}

export default db
