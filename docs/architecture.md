# 架构设计说明 · 五个参考项目的「取长补短」

本项目在动手前检索并核对了 5 个 GitHub 上同类/相关开源项目，直接借鉴其成熟架构与做法，同时规避其短板。

## 一、参考项目与取舍

| # | 项目 | 值得借鉴的长处（已采用） | 需要规避的短处 | 本项目落地 |
|---|---|---|---|---|
| 1 | **qwerty-learner**（~24k★） | 词卡交互打磨、静态词库 JSON 结构、多端打包与一键部署思路 | 纯前端、无账号体系/SRS | 采用「词库 JSON → 灌库」结构；补全账号与 SRS |
| 2 | **TypeWords**（~12k★） | 记忆曲线排词、**文章/句子逐句背诵（即"词连句"）**、PWA 响应式、i18n 思路 | 纯前端、无服务端云同步 | 采用 SM-2 记忆调度 + 三阶「词连句」；服务端持久化 |
| 3 | **XIAOJUSURVEY**（~3.8k★） | 前后端分离的分层部署、**题目/物料协议化**、组卷与判分流程 | 偏问卷、MongoDB 不适强关系成绩 | 采用前后端分层与「题库分级（句子/段落/作文）」结构 |
| 4 | **FreeLingo**（~329★） | ★**最贴近目标**：monorepo 前后端分层、**JWT + HttpOnly Refresh 轮换**、**SMTP 邮件验证/找回**、LLM 统一抽象（可切 Ollama/OpenAI/DeepSeek）、**SM-2 闪卡** | 体量重（Next+FastAPI+PG+Redis）、AGPL、依赖 GPU/云 | **整体骨架照搬其思想**：monorepo、鉴权+邮件验证、LLM 抽象、SM-2 全部落地；因本机无 Docker/PG/Redis，改用 Node+SQLite 零依赖实现 |
| 5 | **考公私塾**（~189★） | **AI 批改流水线**：rubric + JSON 结构化输出 + 规则兜底；多端复用同一 API | **无登录鉴权、单用户、只适本机** | 采用「rubric/JSON/规则兜底」批改范式；补足完整鉴权与多用户 |

## 二、整体架构（照搬 FreeLingo 主线，叠加考公私塾批改范式）

```
┌──────────────────────── 前端 React SPA + PWA (responsive) ────────────────────────┐
│  Login / Onboarding / Dashboard / Vocab / WordSentence / Writing / Stats / Settings │
│  全局 AI 教练 Drawer   ·   Tailwind 响应式(手机/平板/PC)   ·   Service Worker 离线壳   │
└───────────────────────────────────┬────────────────────────────────────────────────┘
                                    │  REST /api  (JWT Bearer + HttpOnly Refresh Cookie)
┌───────────────────────────────────▼────────────────────────────────────────────────┐
│  Express (server/src)                                                               │
│  routes(auth/core) → services(ai / srs / mailer) → db(node:sqlite)                  │
│  · auth.js  JWT 访问令牌 + Refresh 轮换(DB 版本化)     · mailer.js  QQ SMTP 验证码      │
│  · ai.js    LLM 抽象(DeepSeek) + 写作批改(rubric→JSON) + 规则兜底 + 教练对话            │
│  · srs.js   SM-2 间隔重复调度                                                         │
└───────────────────────────────────┬────────────────────────────────────────────────┘
                                    │
                         SQLite(data/app.db)  ◀── scripts/extract_vocab.py(6 PDF→JSON) + seed_db.mjs
```

## 三、关键设计决策

1. **鉴权**：Access Token（2h，Bearer）+ Refresh Token（30d，HttpOnly Cookie，DB 存哈希、每次刷新轮换并吊销旧值），对齐 FreeLingo 的"JWT + 不透明 Refresh 轮换"安全模型。
2. **AI 批改**：`ai.js` 统一 `chatCompletion`，批改要求模型返回**固定 JSON（score/level/dimensions/sentences/strengths/improvements）**；无 Key 或调用失败时回落到**启发式规则批改**，保证功能永远可用、成本可控——即考公私塾的「rubric + JSON + 规则兜底」。
3. **SRS**：标准 SM-2（ease/interval/repetitions），四档评分（again/hard/good/easy），到期词与生词混合出队。
4. **数据零依赖**：用 Node 24 内置 `node:sqlite`，无需额外数据库进程；`initDb()` 自带轻量迁移（`ensureColumn`），升级不丢数据。
5. **可平滑扩展**：数据访问集中在 `db.js`，AI 集中在 `ai.js`，未来切 PG/Redis 或换模型只改这两层。

## 四、规避的"短处"清单

- 规避「纯前端无账号」（qwerty/TypeWords）：本项目建设了完整用户体系与云端进度。
- 规避「无鉴权单用户」（考公私塾）：全站接口 `requireAuth`，多用户隔离。
- 规避「MongoDB 存强关系成绩」（XIAOJUSURVEY）：采用关系型 SQLite，便于成绩/进度聚合统计。
- 规避「体量过重、重依赖」（FreeLingo）：以轻量 Node+SQLite 换取本机可一键运行，架构分层保持一致，便于后续升级。
