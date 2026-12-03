-- M0-F3: 清理上一版 Capacitor 试验遗留（2026-12-02 实测存在于本地 dev 库 bft@127.0.0.1:5433）
-- 决策 DEC-2：不承接旧数据，DROP 后按新版终态 schema 重建。
-- 备份：调用方须先执行 m0_bak_* 逻辑备份（见 M0 执行脚本）。
-- 本文件为纯 DDL/DML，事务由调用方（BEGIN/COMMIT）包裹。
-- 旧表与旧列清单来自 information_schema 实测：
--   mobile_sessions / mobile_refresh_ops / mobile_clients / mobile_catalog_state /
--   mobile_catalog_word_ids / mobile_sync_heads / mobile_review_events /
--   mobile_vocab_changes / mobile_snapshots / mobile_snapshot_rows
--   user_word_progress.progress_version, last_applied_event_id（旧试验已加，且 5 行>0）

-- 先删子表，无外键依赖亦安全
DROP TABLE IF EXISTS mobile_snapshot_rows;
DROP TABLE IF EXISTS mobile_snapshots;
DROP TABLE IF EXISTS mobile_vocab_changes;
DROP TABLE IF EXISTS mobile_review_events;
DROP TABLE IF EXISTS mobile_sync_heads;
DROP TABLE IF EXISTS mobile_catalog_word_ids;
DROP TABLE IF EXISTS mobile_catalog_state;
DROP TABLE IF EXISTS mobile_clients;
DROP TABLE IF EXISTS mobile_refresh_ops;
DROP TABLE IF EXISTS mobile_sessions;

-- 复位旧试验写入的权威版本字段（将由 0002 以终态类型重建）
ALTER TABLE user_word_progress DROP COLUMN IF EXISTS progress_version;
ALTER TABLE user_word_progress DROP COLUMN IF EXISTS last_applied_event_id;
