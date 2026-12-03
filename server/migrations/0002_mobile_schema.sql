-- M0-A3: 移动端终态 schema（对齐 数据与接口 Spec §8）
-- 全部 IF NOT EXISTS，幂等可重入；事务由调用方包裹。
-- 注意：本文件把数据附录 §8 的裸 ALTER ... ADD COLUMN 改为 ADD COLUMN IF NOT EXISTS，
--       以免旧库已存在同名列时报错。

CREATE TABLE IF NOT EXISTS mobile_catalog_state (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton),
  epoch BIGINT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS mobile_catalog_word_ids (
  word_id TEXT PRIMARY KEY,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  retired_at TIMESTAMPTZ
);
INSERT INTO mobile_catalog_word_ids(word_id)
  SELECT id FROM words ON CONFLICT(word_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS mobile_sync_heads (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL DEFAULT 0,
  min_retained_revision BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS mobile_clients (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id UUID NOT NULL,
  last_terminal_seq BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, client_id)
);

CREATE TABLE IF NOT EXISTS mobile_review_events (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id UUID NOT NULL,
  client_id UUID NOT NULL,
  client_seq BIGINT NOT NULL CHECK(client_seq > 0),
  word_id TEXT NOT NULL,
  canonical_hash TEXT NOT NULL,
  immutable_payload JSONB NOT NULL,
  outcome TEXT NOT NULL,
  receipt_revision BIGINT NOT NULL,
  receipt JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY(user_id, event_id),
  UNIQUE(user_id, client_id, client_seq),
  FOREIGN KEY(user_id, client_id)
    REFERENCES mobile_clients(user_id, client_id) ON DELETE CASCADE
);

ALTER TABLE user_word_progress ADD COLUMN IF NOT EXISTS progress_version BIGINT NOT NULL DEFAULT 0;
ALTER TABLE user_word_progress ADD COLUMN IF NOT EXISTS last_applied_event_id UUID;

CREATE TABLE IF NOT EXISTS mobile_vocab_changes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL,
  delta JSONB NOT NULL,
  committed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, revision)
);

CREATE TABLE IF NOT EXISTS mobile_sessions (
  id UUID PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id UUID NOT NULL,
  current_refresh_hash TEXT NOT NULL,
  idle_expires_at TIMESTAMPTZ NOT NULL,
  absolute_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS mobile_refresh_operations (
  session_id UUID NOT NULL REFERENCES mobile_sessions(id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  old_refresh_hash TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  encrypted_response TEXT,
  response_key_version TEXT,
  replay_until TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(session_id, operation_id)
);

CREATE TABLE IF NOT EXISTS mobile_snapshots (
  id UUID PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  epoch BIGINT NOT NULL,
  at_revision BIGINT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mobile_snapshot_rows (
  snapshot_id UUID NOT NULL REFERENCES mobile_snapshots(id) ON DELETE CASCADE,
  word_id TEXT NOT NULL,
  body JSONB NOT NULL,
  PRIMARY KEY(snapshot_id, word_id)
);
