# RAG 落地与测试报告

> 依据 `docs/RAG实施手册.md`，在 British Flow Through 上落地检索增强（RAG），并完成模块级、HTTP 集成级与后端回归测试。
> 实施日期：2026-12-04（Asia/Shanghai）。

## 1. 目标与范围

- **用途**：为「写作 AI 批改」和「AI 教练答疑」在调用 LLM 前检索相关资料片段并注入 prompt，减少幻觉、让结果有据可查，并在前端展示“参考依据”。
- **首期范围**：仅正式写作练习（`/api/practice/writing/grade`）与 AI 教练普通问答（`/api/coach/chat`）。**不**接入能力测评 / 模考的共用 `gradeWriting` 调用（显式传 `rag:false`），避免隐式扩大范围与引用被裁掉。
- **降级原则**：无 pgvector / 无表 / 模型缺失 / 超时 / 无相关资料时，检索返回空数组，原 AI 与规则兜底路径不受影响。

## 2. 环境搭建（本地试点）

采用**独立 pgvector 容器 + 新数据卷**，不动原业务库（可行性评估建议的隔离方案）：

```powershell
docker run -d --name bft-pgvector `
  -e POSTGRES_USER=bft -e POSTGRES_PASSWORD=bft2026 -e POSTGRES_DB=bft `
  -p 5433:5432 -v bft_rag_pgdata:/var/lib/postgresql/data pgvector/pgvector:pg15
docker exec bft-pgvector psql -U bft -d bft -c "CREATE EXTENSION IF NOT EXISTS vector;"
```

实测：`vector` 扩展 **0.8.7** 启用成功；业务表由 `initDb()` + `ensureSeed()` 正常建立，词库 11,504 条。

本地 embedding 依赖 `@xenova/transformers@2.17.2`（其间接依赖 `sharp` 在本机 Windows 上需补预编译二进制）：
`sharp` 0.32.6 通过 `npmmirror` 镜像安装 napi-v7 预编译包 + libvips 8.14.5 DLL 后可用；`@xenova/transformers` 可正常导入。

## 3. 代码改动清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `server/src/embedding.js` | 新增 | 单例懒加载 `@xenova/transformers`，`embed(text)` 输出 512 维、CLS 池化 + 归一化；模型缓存到 `.cache/transformers`；下载源默认 `hf-mirror.com` |
| `server/src/rag.js` | 新增 | `retrieve()`：embedding + pgvector 余弦检索（独立异步 `pg.Pool`），阈值过滤、超时与全链路降级；`buildContextBlock` / `toClientReferences` / `ragStatus` |
| `server/src/pg.js` | 新增 | 供根目录脚本复用 server 的 `pg` 依赖 |
| `scripts/migrate_rag.mjs` | 新增 | 幂等创建 `vector` 扩展与 `rag_chunks` 表（独立于 `initDb()`） |
| `scripts/build_rag_index.mjs` | 新增 | 解析 `.md/.txt/.pdf` → 分块 → embedding → 入库；按 `source_file` 先删后插，幂等；支持 `--dry-run/--limit/--exam/--chunk/--overlap` |
| `server/src/ai.js` | 修改 | `gradeWriting({..., rag})`：检索参考资料拼入 prompt，结果增加 `references`（AI 与规则路径都带） |
| `server/src/agent.js` | 修改 | `coachReply`：普通问答分支检索并注入上下文，返回 `references`；词典/语法工具分支不触发检索 |
| `server/src/routes/core.routes.js` | 修改 | 写作批改传 `rag:true`；写作/教练历史透传 `references`；`/system/status` 增加 `rag` 状态 |
| `server/src/db.js` | 修改 | 轻量迁移新增 `coach_messages.references_json`（纯 TEXT，不依赖 pgvector） |
| `web/src/api.ts` | 修改 | 新增 `Reference` 类型，`WritingResult.references?` |
| `web/src/pages/Writing.tsx` | 修改 | 批改结果新增“参考依据”卡片（来源 + 摘要 + 相关度） |
| `web/src/components/CoachDrawer.tsx` | 修改 | AI 回复下方展示“参考依据” |
| `data/rag_sources/*.md` | 新增 | 6 份可复现试点语料（四六级/考研评分标准、翻译技巧、语法、范文、高频句型） |
| `scripts/test-rag.mjs` / `scripts/test-rag-api.mjs` | 新增 | 模块级 / HTTP 集成级 RAG 测试 |
| `package.json` / `README.md` / `pnpm-workspace.yaml` / `.gitignore` | 修改 | 新增 rag 脚本与文档、原生依赖构建配置、忽略模型缓存目录 |

## 4. 数据模型与检索契约

```sql
CREATE TABLE rag_chunks (
  id SERIAL PRIMARY KEY,
  source_file TEXT NOT NULL,
  doc_hash TEXT,
  exam TEXT,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  token_count INTEGER,
  embedding vector(512) NOT NULL,
  created_at TIMESTAMP DEFAULT now()
);
```

- 检索：`SELECT ..., 1 - (embedding <=> $1::vector) AS score FROM rag_chunks ORDER BY embedding <=> $1::vector LIMIT $2`，按 `RAG_MIN_SCORE`（默认 **0.55**）过滤。
- 返回给前端：`references: [{ sourceFile, snippet, score }]`，**不含全文、不含服务器磁盘路径**。

## 5. 测试结果

### 5.1 模块级 `scripts/test-rag.mjs` — **9/9 通过**

- embedding 维度 512、数值有限
- embedding 已归一化（L2≈1）
- embedding 确定性（同文本余弦≈1）
- `rag_chunks` 表存在且已建索引
- 相关查询命中评分标准资料
- 不相关查询不硬凑结果
- 空查询返回空数组
- `toClientReferences` 不含全文、不暴露磁盘路径
- `ragStatus` 返回 pgvector 状态与块数

### 5.2 HTTP 集成 `scripts/test-rag-api.mjs` — **14/14 通过**

- `/api/health` 可用；登录后 `/api/system/status` 报告 `rag.chunks > 0`
- `/api/practice/writing/grade` 成功，`result.references` 非空、结构合法
- `/api/coach/chat` 成功，`references` 结构合法
- `/api/practice/writing/history` 与 `/api/coach/history` 均透传 `references`

### 5.3 后端回归 `server/tests/backend-regressions.mjs` — **13/13 通过**

覆盖事务/保存点回滚、并发扣分、无效分页、计划兼容等；接入 RAG 后无回归。

### 5.4 前端

- `tsc --noEmit` 类型检查通过（exit 0）
- `vite build` 生产构建成功（73 modules，dist 正常产出）

### 5.5 降级 / 幂等专项（手动验证）

| 场景 | 结果 |
|---|---|
| `RAG_TABLE` 指向不存在的表 | 返回 `[]`，仅记录警告，不抛异常 |
| `RAG_ENABLED=false` | 返回 `[]`，`ragEnabled()=false` |
| 重复执行 `rag:build` | 总数保持 27（按 source_file 先删后插，无重复） |
| 空 / 无关查询 | 返回 `[]`（阈值 0.55 生效） |

### 5.6 检索相关性校准（bge-small-zh-v1.5，cosine）

| 查询 | Top 结果相关度 |
|---|---|
| 四六级写作评分标准和提分要点 | 0.85 / 0.69 / 0.68（命中写作评分文件） |
| 中译英翻译技巧和高频搭配 | 0.83 / 0.65 / 0.64（命中翻译技巧文件） |
| 主谓一致 时态 冠词 语法 | 0.75 / 0.74（命中语法文件） |
| 量子色动力学胶子禁闭 | 无（0.38 以下，被阈值过滤） |
| 今天天气怎么样 / Python 异步编程 / 红烧肉怎么做 | 无 |

据校准将默认阈值定为 **0.55**：相关查询通常 > 0.6，无关查询 < 0.5。

## 6. 复现命令

```powershell
# 环境：已在 .env 的 DATABASE_URL 指向带 pgvector 的库（默认 127.0.0.1:5433/bft）
pnpm rag:migrate          # 建表
pnpm rag:build:dry        # 预览分块（可选）
pnpm rag:build            # 建索引
pnpm test:rag             # 模块级测试
pnpm start                # 另开终端启动 :4000
pnpm test:rag:api         # HTTP 集成测试
```

## 7. 已知限制与后续

1. **语料规模**：首期仅 6 份示例语料（27 块）。正式使用需把真题解析/范文放入 `data/rag_sources` 后重跑 `rag:build`；全量 198 套试卷建议按题面/范文/解析分类并去重后再索引。
2. **阈值与模型**：0.55 阈值基于当前小语料校准；扩量或换模型后应重新用 50–100 条标注查询评估 Recall@5 与无关引用率。可对比 multilingual-e5-small / BGE-M3。
3. **引用粒度**：当前引用为“检索到的片段”（source_file + 摘要 + 相关度），尚未记录页码/题号与 chunk_hash；也未做“模型明确引用”与“检索候选”的区分。
4. **教练历史引用**：已随消息持久化到 `coach_messages.references_json` 并透传，但前端历史面板尚未展示引用列表。
5. **生产环境**：线上未改动。后续按可行性评估建议，为 `bft` 单独起带 pgvector 的实例，再把 `DATABASE_URL` 切过去；`initDb()` 不包含 vector 依赖，避免无扩展环境启动失败。
6. **性能**：本地 CPU 推理首次加载约 6s（含模型加载与缓存），单条查询推理为毫秒级；检索独立连接池，不阻塞主线程。数据量增大后可加 HNSW 索引并评估 p95 延迟。

## 8. 结论

RAG 已按手册落地并通过全部自动化测试：**模块 9/9、HTTP 集成 14/14、后端回归 13/13**，前端类型检查与生产构建均通过；相关检索、无关过滤、降级与幂等均验证正常。可作为“有据答疑 / 写作参考增强”的本地试点，再按第 7 节扩展语料与线上部署。
