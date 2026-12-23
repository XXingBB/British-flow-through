// 题库/词库结构化数据 Schema（与 BFT-题库切片入库方案.md 对齐）
// 所有时间字段沿用项目的 TEXT（to_char）风格，JSON 字段用 TEXT 存 JSON 字符串。
export const EXAM_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS source_documents (
    id TEXT PRIMARY KEY,
    exam_code TEXT NOT NULL,
    year INTEGER,
    month INTEGER,
    set_no INTEGER,
    doc_role TEXT NOT NULL DEFAULT 'paper',
    title TEXT,
    file_path TEXT,
    file_sha256 TEXT,
    page_count INTEGER,
    source_url TEXT,
    source_group TEXT,
    parse_status TEXT DEFAULT 'pending',
    parse_version TEXT,
    parse_meta TEXT,
    parsed_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS'),
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS')
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ux_source_documents_sha256 ON source_documents(file_sha256) WHERE file_sha256 IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_source_documents_exam ON source_documents(exam_code, year, month, set_no, doc_role);

  CREATE TABLE IF NOT EXISTS exam_papers (
    id TEXT PRIMARY KEY,
    exam_code TEXT NOT NULL,
    year INTEGER,
    month INTEGER,
    set_no INTEGER,
    title TEXT,
    duration_min INTEGER,
    total_score REAL,
    paper_document_id TEXT,
    answer_document_id TEXT,
    blueprint_id TEXT,
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS')
  );
  CREATE INDEX IF NOT EXISTS idx_exam_papers_exam ON exam_papers(exam_code, year, month, set_no);

  CREATE TABLE IF NOT EXISTS question_groups (
    id TEXT PRIMARY KEY,
    paper_id TEXT NOT NULL,
    source_document_id TEXT,
    part_code TEXT,
    section_code TEXT,
    group_type TEXT NOT NULL,
    seq INTEGER DEFAULT 0,
    title TEXT,
    material_text TEXT,
    material_lang TEXT DEFAULT 'en',
    word_bank_json TEXT,
    transcript_text TEXT,
    audio_status TEXT DEFAULT 'missing',
    audio_url TEXT,
    page_from INTEGER,
    page_to INTEGER,
    sub_type TEXT,
    required_context INTEGER DEFAULT 0,
    review_status TEXT DEFAULT 'draft',
    content_hash TEXT,
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS')
  );
  CREATE INDEX IF NOT EXISTS idx_question_groups_paper ON question_groups(paper_id, section_code, group_type, seq);

  CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    group_id TEXT,
    paper_id TEXT,
    source_document_id TEXT,
    question_no INTEGER,
    task_no TEXT,
    ord INTEGER DEFAULT 0,
    qtype TEXT NOT NULL,
    sub_type TEXT,
    stem TEXT,
    options_json TEXT,
    answer_key TEXT,
    answer_text TEXT,
    answer_explained TEXT,
    analysis_json TEXT,
    analysis_raw TEXT,
    points REAL,
    difficulty TEXT,
    tags_json TEXT,
    source_page INTEGER,
    content_hash TEXT,
    review_status TEXT DEFAULT 'draft',
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS')
  );
  CREATE INDEX IF NOT EXISTS idx_questions_group ON questions(group_id, question_no, ord);
  CREATE INDEX IF NOT EXISTS idx_questions_paper ON questions(paper_id, question_no);
  CREATE INDEX IF NOT EXISTS idx_questions_draw ON questions(qtype, review_status);

  CREATE TABLE IF NOT EXISTS exam_blueprints (
    id TEXT PRIMARY KEY,
    exam_code TEXT NOT NULL,
    version TEXT DEFAULT 'v1',
    total_score REAL NOT NULL,
    scale REAL NOT NULL,
    duration_min INTEGER,
    is_active INTEGER DEFAULT 1,
    config_json TEXT,
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS')
  );

  CREATE TABLE IF NOT EXISTS blueprint_slots (
    id TEXT PRIMARY KEY,
    blueprint_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    part_code TEXT,
    section_code TEXT,
    name TEXT,
    qtype TEXT,
    question_count INTEGER NOT NULL,
    per_score REAL,
    raw_weight REAL,
    score_total REAL,
    group_type TEXT,
    group_count INTEGER DEFAULT 1,
    allowed_group_sizes_json TEXT,
    required INTEGER DEFAULT 1
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ux_blueprint_slots_seq ON blueprint_slots(blueprint_id, seq);

  CREATE TABLE IF NOT EXISTS exam_instances (
    id TEXT PRIMARY KEY,
    blueprint_id TEXT,
    exam_code TEXT,
    user_id INTEGER NOT NULL,
    title TEXT,
    seed TEXT,
    status TEXT DEFAULT 'created',
    total_score REAL,
    time_limit_sec INTEGER,
    options_json TEXT,
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS'),
    submitted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_exam_instances_user ON exam_instances(user_id, created_at);

  CREATE TABLE IF NOT EXISTS exam_instance_questions (
    id SERIAL PRIMARY KEY,
    instance_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    group_id TEXT,
    seq INTEGER NOT NULL,
    points REAL,
    snapshot_json TEXT,
    UNIQUE(instance_id, seq)
  );
  CREATE INDEX IF NOT EXISTS idx_eiq_instance ON exam_instance_questions(instance_id, seq);

  CREATE TABLE IF NOT EXISTS question_usage (
    user_id INTEGER NOT NULL,
    question_id TEXT NOT NULL,
    last_used_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS'),
    times_used INTEGER DEFAULT 0,
    PRIMARY KEY (user_id, question_id)
  );

  CREATE TABLE IF NOT EXISTS exam_attempts (
    id SERIAL PRIMARY KEY,
    instance_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    started_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS'),
    submitted_at TEXT,
    duration_sec INTEGER DEFAULT 0,
    score REAL DEFAULT 0,
    total_score REAL DEFAULT 0,
    answers_json TEXT,
    section_json TEXT,
    weak_json TEXT,
    writing_text TEXT,
    band TEXT,
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS')
  );
  CREATE INDEX IF NOT EXISTS idx_exam_attempts_user ON exam_attempts(user_id, created_at);

  CREATE TABLE IF NOT EXISTS exam_answers (
    id SERIAL PRIMARY KEY,
    attempt_id INTEGER NOT NULL,
    question_id TEXT NOT NULL,
    answer_json TEXT,
    is_correct INTEGER,
    score REAL DEFAULT 0,
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS'),
    UNIQUE(attempt_id, question_id)
  );

  CREATE TABLE IF NOT EXISTS vocab_lists (
    id TEXT PRIMARY KEY,
    name TEXT,
    source_document_id TEXT,
    entry_count INTEGER DEFAULT 0,
    note TEXT,
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS')
  );

  CREATE TABLE IF NOT EXISTS vocab_source_items (
    id SERIAL PRIMARY KEY,
    list_code TEXT NOT NULL,
    row_no INTEGER,
    raw TEXT,
    word TEXT,
    phonetic TEXT,
    pos TEXT,
    meanings_json TEXT,
    difficulty TEXT,
    total_count INTEGER,
    set_count INTEGER,
    exam_point_count INTEGER,
    is_rare INTEGER DEFAULT 0,
    related_json TEXT,
    extra_json TEXT,
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS'),
    UNIQUE(list_code, row_no)
  );
  CREATE INDEX IF NOT EXISTS idx_vocab_source_word ON vocab_source_items(word);
  CREATE INDEX IF NOT EXISTS idx_vocab_source_list ON vocab_source_items(list_code, row_no);

  CREATE TABLE IF NOT EXISTS vocab_words (
    word_key TEXT PRIMARY KEY,
    word TEXT NOT NULL,
    phonetic TEXT,
    pos TEXT,
    common_meaning TEXT,
    difficulty TEXT,
    exam_tags_json TEXT,
    created_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS'),
    updated_at TEXT DEFAULT to_char(now(),'YYYY-MM-DD HH24:MI:SS')
  );
  CREATE INDEX IF NOT EXISTS idx_vocab_words_word ON vocab_words(word);

  CREATE TABLE IF NOT EXISTS vocab_word_links (
    word_key TEXT NOT NULL,
    list_code TEXT NOT NULL,
    row_no INTEGER NOT NULL,
    frequency INTEGER,
    exam_point_count INTEGER,
    is_rare INTEGER DEFAULT 0,
    PRIMARY KEY (word_key, list_code, row_no)
  );
`

export const EXAM_SCHEMA_TABLES = [
  'source_documents','exam_papers','question_groups','questions',
  'exam_blueprints','blueprint_slots','exam_instances','exam_instance_questions',
  'question_usage','exam_attempts','exam_answers',
  'vocab_lists','vocab_source_items','vocab_words','vocab_word_links',
]

export function ensureExamSchema(db) {
  db.exec(EXAM_SCHEMA_SQL)
  return true
}
