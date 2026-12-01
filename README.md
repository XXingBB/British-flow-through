# British Flow Through · 英语学习平台

> 多端自适应（手机 / 平板 / PC）的英语学习平台，核心教学法为 **「词连句」 + 「中译英对照写作」 + 「AI 逐句批改」**，由 AI 教练贯穿全程。
> 覆盖 四六级 / 考研英语（可扩展到托福、雅思）备考场景。基于本地真题词表加工出 **13,333 条**结构化词条。

---

## ✨ 已实现功能（MVP）

| 模块 | 能力 |
|---|---|
| 账户 | 邮箱验证码 **注册 / 登录**（QQ 邮箱 SMTP 真实发信）、JWT 鉴权、**HttpOnly Refresh Token 轮换**、找回/退出登录 |
| 目标设定 | 引导式选择目标考试 / 目标分数 / 考试日期 / 偏好口音 |
| 词汇学习 | 语境化词卡、翻转看释义、**SM-2 间隔重复**（重来/模糊/认识/很简单）、按考试切换词库 |
| 能力测评 | 首次能力测评：15 题词汇选择 + 写作简版，生成 **CEFR / 词汇量估计 / 弱项诊断** |
| 模考题库 | 按考试的**原创模拟卷**（词汇+阅读+写作，非官方真题）：自动判分 + **AI 写作评分** + 错题解析 + 薄弱分项 |
| 分数预测 | 结合测评基线 / 模考均分 / 写作均分 **预测目标考试分数与差距**，联动学习计划 |
| 词连句 | **词 → 短语 → 句子 → 段落** 三阶训练，每步 AI/规则即时反馈（语法问题、修改建议、参考表达） |
| 中译英写作 | 分级题库（句子/段落/作文）、提交后 **AI 逐句批注**（语法/用词/表达三类标签）+ 四维评分 + 亮点与提档建议 + 参考译文 |
| 学习数据 | 六维能力雷达图、词汇掌握度、近 14 天趋势、连续打卡、写作水平 |
| 听力精听 | 多口音（英式/美式/标准）TTS 朗读、0.75x–1.2x 变速、字幕遮挡、逐句跟读与相似度评分（浏览器语音识别） |
| 口语陪练 | 模拟雅思/托福/英文面试/日常场景的 **AI 考官**多轮对练，结束后给出流利度/连贯度/词汇/语法/发音反馈与参考分档 |
| AI 学习规划 | 基于画像与学习数据 **生成 7 天可执行计划**（AI/规则兜底），任务可跳转对应模块，首页联动展示本周目标 |
| 积分激励 | **每日打卡**（连续 7/30 天奖励）+ 学习行为积分（每日封顶 300）+ **积分商城**（AI 加量包/会员体验/头像框）+ **会员分层**与 AI 配额联动 |
| 额度与计费 | 每种 AI 功能按「**每月免费/会员额度**」计次；额度用尽后按次消耗积分；**积分不足时该功能不可使用**，弹窗提示「积分不足，请开通会员」（写作 10、词连句 3、口语 8、教练 2、规划 5 积分/次） |
| 后台管理平台 | **独立端口 `:4100/admin`** 的管理平台：运营总览、**词汇管理（增删改查 + 批量导入）**、**官网内容管理（增删改）**、用户管理（搜索/设管理员） |
| 宣传官网 | 未登录访问 `/`：Hero、**后台可维护的公告与「学员返回学习」入口**、功能、会员价格、FAQ、CTA，移动端自适应 |
| AI 教练 | 全局悬浮入口，多轮对话答疑 + 学习规划建议（DeepSeek，未配 Key 时规则兜底） |
| 多端适配 | 一套响应式 UI 自适应手机 / 平板 / PC：移动端底部 Tab + 悬浮教练，桌面端左侧导航；**PWA**（可"添加到主屏幕"当 App） |

演示账号：`demo@bft.com` / `demo123456`（已预置学习数据）。

---

## 🧱 技术栈

- **前端**：React 18 + Vite 5 + TypeScript + TailwindCSS 3 + React Router 6 + PWA（自建 Service Worker）
- **后端**：Node.js（Express 4，ESM）+ **PostgreSQL 15**（`pg` / node-postgres，同步门面封装，业务代码零改动）
- **鉴权**：JWT Access Token + **HttpOnly Refresh Token 轮换**（DB 版本化，对应 Redis 轮换的轻量落地）
- **邮件**：Nodemailer + QQ 邮箱 SMTP（SSL 465）
- **AI**：DeepSeek（OpenAI 兼容接口），可插拔 `provider` 抽象 + **规则兜底**（无 Key 也能跑）
- **数据**：Python（pypdf + pdfplumber）把 6 份 PDF 词表抽取为 JSON，再由 Node 灌入 **PostgreSQL**

> 为什么不是 Next.js + FastAPI + PostgreSQL + Redis？
> 参考项目 FreeLingo 的 **架构思想**（monorepo 分层、JWT+Refresh 轮换、SMTP 邮件验证、LLM 抽象、SM-2）已完整照搬；但由于本机为纯 Windows、无 Docker/PG/Redis，改用 **Node + SQLite** 落地，做到 `一键启动、零外部依赖`。规模化时可平滑迁移 PG/Redis（接口与分层已解耦）。

---

## 🗂 目录结构

```
British-flow-through/
├─ data/
│  ├─ sources/            # 原始 6 份 PDF 词表
│  ├─ vocab/              # 抽取的结构化词库 JSON（cet4 / cet6 / kaoyan_* 6 份）
│  ├─ app.db              # SQLite 运行库（首次启动自动灌入）
│  └─ shots/              # 多端界面截图
├─ scripts/
│  ├─ extract_vocab.py    # PDF → JSON 抽取脚本
│  └─ seed_db.mjs         # JSON → SQLite 灌库
├─ server/
│  └─ src/
│     ├─ index.js         # Express 入口（含 SPA 静态托管）
│     ├─ config.js db.js  # 配置 / SQLite Schema
│     ├─ auth.js          # JWT + Refresh 轮换 + 鉴权中间件
│     ├─ mailer.js        # QQ SMTP 验证码邮件
│     ├─ ai.js            # DeepSeek 抽象 + 写作/词连句批改 + 规则兜底
│     ├─ srs.js           # SM-2 调度
│     ├─ seed.js          # 词库/题库灌入
│     └─ routes/          # auth.routes / core.routes
├─ web/
│  └─ src/
│     ├─ App.tsx store.tsx api.ts
│     ├─ components/      # Layout / CoachDrawer / ui
│     └─ pages/           # Login Onboarding Dashboard Vocab WordSentence Writing Stats Settings
├─ start.ps1              # Windows 一键启动
├─ .env / .env.example    # 环境变量（SMTP / JWT / AI）
└─ pnpm-workspace.yaml
```

---

## 🚀 快速开始

**前置**：Node.js 20+（推荐 22/24）；**PostgreSQL 15**（可用 Docker 一键起）。本机若未装 Node，`start.ps1` 会自动回退到内置运行时。

```powershell
# 0. 启动本地 PostgreSQL（Docker，端口 5433）
docker run -d --name bft-postgres -e POSTGRES_USER=bft -e POSTGRES_PASSWORD=bft2026 -e POSTGRES_DB=bft -p 5433:5432 postgres:15-alpine
# 首次：迁移/初始化数据（建表 + 从 data/app.db 迁移；或直接运行 seed 灌词库）
node server/src/migrate_pg.mjs data/app.db
```

```powershell
# 方式一：一键启动（Windows）
.\start.ps1
# → 自动安装依赖、构建前端、灌词库、打开 http://localhost:4000

# 方式二：手动（开发热更新）
pnpm install
pnpm dev            # 同时启动 学习平台(4000) + 后台管理(4100) + Vite(5173)

# 生产模式（两个进程）
pnpm build          # 构建 web/dist
pnpm start          # 学习平台 :4000（官网 + 学员端）
pnpm start:admin    # 后台管理平台 :4100 （另开一个终端）
```
- 学习平台：http://localhost:4000 （官网 `/`，登录后 `/home`）
- 后台管理：http://localhost:4100/admin （管理员账号 `admin@bft.com` / `admin123456`）

### 环境变量（`.env`）

已在 `.env` 中预置 QQ 邮箱 SMTP（发件账号 `768335866@qq.com` + 授权码）与 JWT 密钥。
**若要启用真正的 DeepSeek 大模型批改**，只需补一行：

```
DEEPSEEK_API_KEY=sk-你的DeepSeek密钥
```

未配置时，写作批改 / AI 教练使用内置**规则引擎兜底**，功能照常可用。

---

## 👤 演示账号与后台

| 角色 | 账号 | 密码 | 入口 |
|---|---|---|---|
| 学员（已预置数据） | `demo@bft.com` | `demo123456` | 线上 https://eng.ynova.xyz （登录后 `/home`） |
| 学员（0 积分演示拦截） | `poor@bft.com` | `poor123456` | 写作提交会触发「积分不足·开通会员」 |
| 管理员 | `admin@bft.com` | `admin123456` | 线上后台 **https://eng.ynova.xyz/admin** |

> 平台分两个进程：学习平台 `:4000`（含官网 `/` 与学员端），后台管理平台 `:4100`（独立端口，仅管理员）。

## 💳 额度与会员（按功能 · 月度）

每种 AI 功能都有独立的月度额度（约 30 天）；免费/会员额度不同，用尽后按次消耗积分。

| 功能 | 免费/月 | 会员/月 | 超出后 |
|---|---|---|---|
| 写作 AI 批改 | 5 | 60 | 10 积分/次 |
| 词连句 AI 批改 | 10 | 300 | 3 积分/次 |
| 口语陪练反馈 | 3 | 60 | 8 积分/次 |
| AI 教练对话 | 20 | 600 | 2 积分/条 |
| AI 学习规划 | 1 | 20 | 5 积分/次 |

> 会员并非"无限量"，而是更高的月度配额，避免资源被滥用；超出后与免费用户一样按积分抵扣。**当超出额度且积分不足时，该功能被禁用并提示「积分不足，请开通会员」**。价格与额度为演示值，可调整 `server/src/features.js`。

---

## 🌐 线上部署（已上线）

| 项 | 值 |
|---|---|
| 学习平台 + 官网 | **https://eng.ynova.xyz** |
| 后台管理平台 | **https://eng.ynova.xyz/admin**（后端独立进程 :4100，经 Nginx `/admin` 反代） |
| 服务器 | `38.76.187.24`（Ubuntu 20.04，SSH 端口 19464） |
| 运行时 | 便携版 **Node 24** `/opt/bft/node`（系统 Node20 无 `node:sqlite`，故自带） |
| 数据库 | **PostgreSQL 15**（复用服务器 `geowiki-postgres` 容器内的独立库 `bft`，端口 127.0.0.1:5432） |
| 应用目录 | `/opt/bft/app`；数据 `/opt/bft/app/data/app.db` |
| 进程管理 | systemd：`bft-api`（127.0.0.1:4000）、`bft-admin`（127.0.0.1:4100），`Restart=always` |
| 反向代理 | 宝塔 Nginx vhost：`/www/server/panel/vhost/nginx/eng.ynova.xyz.conf`（80→443，`/admin`→4100，其余→4000） |
| HTTPS | Let's Encrypt（acme.sh 签发，自动续期；证书 `/www/server/panel/vhost/cert/eng.ynova.xyz/`） |

**更新部署步骤**（本地改完后）：
```powershell
# 1. 本地构建前端
pnpm -C web build
# 2. 打包（含 web/dist 与 data/vocab）并上传
tar -czf .deploy/app.tar.gz --exclude=node_modules --exclude=.git --exclude=.deploy --exclude=docs --exclude=data/sources --exclude=data/app.db .
scp -i .deploy/deploy_key -P 19464 .deploy/app.tar.gz root@38.76.187.24:/opt/bft/app.tar.gz
# 3. 服务器解压并重启
ssh -i .deploy/deploy_key -p 19464 root@38.76.187.24 "cd /opt/bft && tar -xzf app.tar.gz -C app && cd app/server && /opt/bft/node/bin/npm install --omit=dev && systemctl restart bft-api bft-admin"
```

---

## 🧪 数据加工

```bash
python scripts/extract_vocab.py     # 需 pypdf、pdfplumber
node scripts/seed_db.mjs --force    # 重新灌库
```

| 词表 | 条数 | 说明 |
|---|---|---|
| 大学英语四级（带音标） | 4,368 | 序号/单词/音标/释义 |
| 大学英语六级 | 2,078 | 单词/词性/释义 |
| 考研英语大纲考频 | 3,988 | 词频/套数/考点/真题义/难度 |
| 考研熟词僻义 | 308 | 僻义标注 |
| 考研考点词 | 1,525 | 当考点次数 |
| 考研词组短语 | 1,066 | 句型/习语 |

> 各表条数与官方口径一致（如考研大纲 3,988、考点词 1,525、词组 1,066、熟词僻义 308）。

---

## 🔌 主要 API

```
POST /api/auth/send-code   发送邮箱验证码
POST /api/auth/register    注册
POST /api/auth/login       登录
POST /api/auth/refresh     刷新令牌（HttpOnly Cookie）
GET  /api/auth/me          当前用户

PUT  /api/user/profile     更新资料/目标
POST /api/user/onboarding  首次目标设定

GET  /api/vocab/due        今日待学（到期复习 + 新词）
POST /api/vocab/:id/review SM-2 复习评分
GET  /api/vocab/list       词库浏览/搜索

GET  /api/practice/writing/prompts   写作题库
POST /api/practice/writing/grade     写作 AI 批改
POST /api/practice/sentence          词连句批改

GET  /api/stats/overview   数据看板
POST /api/coach/chat       AI 教练对话
GET  /api/system/status    平台状态（AI/词库）

GET  /api/listening/list              听力精听语料（按考试）
POST /api/practice/speaking/reply     口语陪练：AI 考官回复
POST /api/practice/speaking/feedback  口语陪练：生成反馈
POST /api/plan/generate               AI 生成一周学习计划
GET  /api/plan/current                当前学习计划

GET  /api/rewards/summary             积分/打卡/会员/配额概览
POST /api/rewards/checkin             每日打卡
GET  /api/rewards/mall                积分商城
POST /api/rewards/redeem              兑换商品
POST /api/member/upgrade              开通/续费会员（演示）

GET  /api/usage/summary               各功能本月额度与单价

GET  /api/assessment/start            开始首次能力测评
POST /api/assessment/submit           提交测评生成画像
GET  /api/mock/list                   模考/模拟卷列表
GET  /api/mock/:id                    试卷详情（题干/选项/阅读原文）
POST /api/mock/:id/submit             提交模考（自动判分+AI写作评分）
GET  /api/mock/attempts               模考记录
GET  /api/predict                     分数预测
GET  /api/profile/summary             能力画像与预测概览

GET  /api/admin/overview              后台：运营总览（需管理员）
GET  /api/admin/users                 后台：用户列表
POST /api/admin/users/:id/role        后台：设置/取消管理员
GET  /api/admin/content               后台：内容统计
GET  /api/admin/words                 后台：词汇列表
POST /api/admin/words                 后台：新增词条
PUT  /api/admin/words/:id             后台：编辑词条
DELETE /api/admin/words/:id           后台：删除词条
POST /api/admin/words/import          后台：批量导入词条
GET/POST/PUT/DELETE /api/admin/site   后台：官网内容增删改
GET  /api/site                        官网公开内容（公告/学习入口）
```

---

## 📱 多端适配说明

- **断点**：移动端（<768）底部 5 Tab + 悬浮 AI 教练；平板/桌面（≥768）左侧固定导航 + 内容区。
- **触控优化**：`active:scale`、`safe-area-inset`、横向 Tab 隐藏滚动条。
- **PWA**：`manifest.webmanifest` + `sw.js`，支持"添加到主屏幕"、离线壳缓存。

---

## ⚠️ 已知边界与后续

- 语音/听力/口语评分模块（PRD V1.5）尚未实现，音频与 ASR/发音评测可接云服务。
- iOS 原生打包需 macOS（当前为响应式 Web/PWA，可直接在各端浏览器使用）。
- AI 批改质量取决于所配模型；规则兜底仅作演示与成本控制。
- 内容版权：真题原文版权归主办方，当前仅用于词汇/词频维度，正式运营前需法务确认。

---

## 🙏 开源与参考

架构参考 5 个优秀开源项目，取长补短（详见 `docs/architecture.md`）：
qwerty-learner、TypeWords、XIAOJUSURVEY、FreeLingo、考公私塾。
词库思路致敬 ECDICT（MIT）、Word Atlas（CC BY 4.0）。
