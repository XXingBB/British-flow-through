# RAG（检索增强）实施手册

> 面向对象：本文档可直接交给 AI 编程助手（Claude Code / Kiro / Codex 等）或开发者执行，
> 包含目标、架构、环境迁移步骤、数据模型、文件改动清单、验收标准。
> 项目路径：`D:\Git_Ku\British-flow-through`

---

## 1. 目标与范围

**目标**：为现有的「写作 AI 批改」（`server/src/ai.js`）和「AI 教练对话」（`server/src/agent.js`）
接入检索增强（RAG），在调用 LLM（DeepSeek）之前先检索相关资料片段并注入 prompt，
目的是减少模型幻觉、让批改/回答有据可查，并在结果中展示引用来源。

**不在本次范围内**：
- 不做面向学员的独立检索问答入口（后续可复用同一套 retrieve 能力再扩展）。
- 不改变现有词库（`data/vocab/*.json`）与 SM-2 记忆系统。
- 线上 `geowiki-postgres` 容器暂不改动，待本地验证通过后再单独评估。

**关键决策（已与用户确认）**：

| 决策项 | 结论 |
|---|---|
| RAG 用途 | AI 批改 / AI 教练增强，减少幻觉 |
| 资料来源 | 用户后续提供的新资料（范文、评分细则、语法讲解、典型错例等），格式待定（PDF/MD/docx/txt） |
| Embedding | **本地推理**，不走任何云端 API，零调用成本 |
| 向量存储 | **PostgreSQL + pgvector**（复用现有数据库，不引入新基础设施） |
| 引用展示 | 批改/对话结果中**要展示**参考了哪些资料片段（来源文件 + 片段摘要） |
| 降级策略 | 检索环节任何一步失败（模型未加载/DB无数据/查询出错），直接跳过检索，走原有批改/对话逻辑，不影响现有功能可用性 |

---

## 2. 整体架构

```
新资料 (PDF / MD / docx / txt，用户后续提供，放入 data/rag_sources/)
        │
   ① 解析 + 分块
      scripts/build_rag_index.mjs（或拆成 extract + chunk 两步）
      - PDF：复用 pypdf / pdfplumber 思路（可直接调用 Python 脚本，或改用 Node 的 pdf-parse）
      - MD/txt：直接按标题/字数分块
      - 分块策略：按语义段落优先，否则固定 300–500 字，重叠 50–100 字
        │
   ② 本地 Embedding
      server/src/embedding.js
      - 使用 @xenova/transformers 加载 Xenova/bge-small-zh-v1.5（ONNX，CPU 推理）
      - embed(text: string) => number[]  (512维)
      - 模型首次调用自动下载到本地缓存（约 95MB），此后离线可用
        │
   ③ 向量存储（PostgreSQL + pgvector）
      新表 rag_chunks（见第4节 schema）
        │
   ④ 检索模块
      server/src/rag.js
      - retrieve(query: string, topK = 5, opts?) => Array<{content, source_file, score}>
      - 内部：embed(query) → pgvector 余弦距离 ORDER BY ... LIMIT topK
      - try/catch 包裹，任何异常返回空数组（降级）
        │
   ⑤ 接入现有 AI 功能
      - server/src/ai.js   写作批改 prompt 组装前调用 retrieve()
      - server/src/agent.js AI 教练对话 prompt 组装前调用 retrieve()
      - 检索结果拼入 system/user prompt 的"参考资料"区块
        │
   ⑥ 结果展示引用来源
      - 批改/对话接口返回结构中增加 references 字段：[{source_file, snippet}]
      - 前端（web/src/pages/Writing 等）展示"参考依据"标签/列表
```

---

## 3. 前置环境迁移：本机 PostgreSQL 容器加装 pgvector

**现状确认**（已排查）：本机 Docker 容器 `bft-postgres` 使用 `postgres:15-alpine` 镜像，
**不含** pgvector 扩展（`pg_available_extensions` 查询为 0 行）。必须换成带 pgvector 的镜像重建容器。

### 3.1 执行步骤（Windows PowerShell）

```powershell
# 1. 备份现有数据库（必须先做，防止数据丢失）
docker exec bft-postgres pg_dump -U bft -d bft > bft_backup.sql

# 2. 停止并删除旧容器（仅删容器，不影响数据卷/备份文件）
docker stop bft-postgres
docker rm bft-postgres

# 3. 用预装 pgvector 的镜像重建容器
#    用户名/密码/库名/端口须与 .env 中 DATABASE_URL 保持一致
docker run -d --name bft-postgres `
  -e POSTGRES_USER=bft `
  -e POSTGRES_PASSWORD=<与原密码一致，见.env DATABASE_URL> `
  -e POSTGRES_DB=bft `
  -p 5433:5432 `
  pgvector/pgvector:pg15

# 4. 等待容器完全启动（约5-10秒）后恢复数据
Get-Content bft_backup.sql | docker exec -i bft-postgres psql -U bft -d bft

# 5. 启用 pgvector 扩展
docker exec -it bft-postgres psql -U bft -d bft -c "CREATE EXTENSION IF NOT EXISTS vector;"

# 6. 验证扩展已启用
docker exec -it bft-postgres psql -U bft -d bft -c "SELECT * FROM pg_extension WHERE extname = 'vector';"
# 期望：返回 1 行，extname = vector
```

### 3.2 验收标准
- [ ] `docker ps` 显示 `bft-postgres` 容器状态为 `Up`
- [ ] 上面第6步查询返回 1 行记录
- [ ] 原有业务表数据完整（抽查 `users`、`words` 等表行数与迁移前一致）
- [ ] 应用正常启动（`pnpm dev` 或 `start.ps1`），登录、词汇复习等核心功能不受影响

### 3.3 线上环境（暂不执行，留档供后续参考）
线上复用的 `geowiki-postgres` 容器服务于其他项目，不建议直接替换镜像。后续二选一：
1. 单独起一个带 pgvector 的小容器，只给 `bft` 库使用（风险隔离，推荐）
2. 确认 `geowiki-postgres` 基础镜像（Debian/Ubuntu 系）能否 `apt install postgresql-15-pgvector` 原地装扩展

---

## 4. 数据库 Schema

在 `server/src/db.js` 的 `initDb()` 中追加（或新建迁移脚本 `server/src/migrate_rag.mjs`）：

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS rag_chunks (
  id          SERIAL PRIMARY KEY,
  source_file TEXT NOT NULL,         -- 原始资料文件名
  chunk_index INTEGER NOT NULL,      -- 该文件内的分块序号
  content     TEXT NOT NULL,         -- 分块原文
  embedding   vector(512) NOT NULL,  -- bge-small-zh-v1.5 输出维度
  created_at  TIMESTAMP DEFAULT now()
);

-- 数据量较小时可不建索引，直接精确检索；
-- 数据量增长后（例如 > 5万条）再建近似索引：
-- CREATE INDEX IF NOT EXISTS rag_chunks_embedding_idx
--   ON rag_chunks USING hnsw (embedding vector_cosine_ops);
```

查询示例（余弦距离，`<=>` 为 pgvector 操作符，值越小越相似）：

```sql
SELECT content, source_file, embedding <=> $1 AS distance
FROM rag_chunks
ORDER BY embedding <=> $1
LIMIT $2;
```

---

## 5. 新增/修改文件清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `data/rag_sources/` | 新目录 | 存放用户后续提供的原始资料（PDF/MD/docx/txt） |
| `scripts/build_rag_index.mjs` | 新文件 | 批量：解析资料 → 分块 → 本地embedding → 写入 `rag_chunks` 表。供手动执行，资料更新后重跑 |
| `server/src/embedding.js` | 新文件 | 封装 `@xenova/transformers`，导出 `embed(text) => Promise<number[]>`，内部做模型单例加载 |
| `server/src/rag.js` | 新文件 | 导出 `retrieve(query, topK=5) => Promise<Array<{content, source_file, score}>>`，内部调用 `embedding.js` + pg 查询，全程 try/catch 降级 |
| `server/src/ai.js` | 修改 | 写作批改函数内，组装 prompt 前调用 `rag.retrieve()`，结果拼入 prompt 的"参考资料"区块；返回结构增加 `references` 字段 |
| `server/src/agent.js` | 修改 | AI 教练对话同理接入 `rag.retrieve()` |
| `server/package.json` | 修改 | 新增依赖 `@xenova/transformers`、`pdf-parse`（或继续用 Python 脚本解析 PDF） |
| `docs/RAG实施手册.md` | 本文档 | 实施记录与操作手册 |

---

## 6. 实施步骤顺序（建议）

1. **环境迁移**：完成第3节的 pgvector 容器迁移，验收通过
2. **建表**：执行第4节 SQL，确认 `rag_chunks` 表存在
3. **安装依赖**：`pnpm -C server add @xenova/transformers`
4. **实现 `embedding.js`**：本地跑通 `embed("测试文本")`，确认输出 512 维向量
5. **实现建索引脚本**：用 1-2 份测试资料跑通"解析→分块→embedding→入库"全流程，人工抽查 `rag_chunks` 表内容
6. **实现 `rag.js`**：对若干测试 query 验证 `retrieve()` 返回结果的相关性是否合理
7. **接入 `ai.js`**：写作批改时附加检索结果，人工检查批改输出质量变化
8. **接入 `agent.js`**：教练对话同理
9. **前端展示引用**：批改/对话结果页面增加"参考依据"展示
10. **回归测试**：跑 `pnpm test:backend-regressions`，确认未破坏现有功能

---

## 7. 验收 Checklist

- [ ] pgvector 扩展在本机容器启用成功，原数据无损
- [ ] `rag_chunks` 表建表成功
- [ ] 本地 embedding 模型可离线运行（断网情况下第二次调用仍正常，验证缓存生效）
- [ ] 建索引脚本可重复执行（重新导入同一资料不产生脏数据，建议按 `source_file` 先删后插）
- [ ] `retrieve()` 在无匹配资料/数据库异常时返回空数组，不抛出未捕获异常
- [ ] 写作批改接口返回结果包含 `references` 字段，内容为实际检索到的片段来源
- [ ] AI 教练对话同理
- [ ] 前端能正常展示引用来源，不展示时不报错（即 `references` 为空数组时的兼容处理）
- [ ] 现有核心功能（登录、词汇复习、写作批改基础流程、教练对话）在接入 RAG 后无回归

---

## 8. 待用户补充/决策的事项

- [ ] **新资料本体**：文件格式、数量、是否已整理好标题结构（影响分块策略细节）
- [ ] **线上 pgvector 方案**：第3.3节两个选项二选一，待本地验证通过后再定
