# British Flow Through 移动 App 开发 Spec：数据与接口

文档状态：Draft 1.0，实施合同草案。日期：2026-12-02（Asia/Shanghai）。

本文件是 `移动App开发Spec.md` 的数据与接口附录。本文所有 `/api/mobile/v1` 接口、移动表结构和同步规则均为**拟实现设计**，不能据此认为仓库已有这些能力。此次仅编写文档，不运行服务、不操作线上账号或数据、不修改业务代码。

## 1. 范围、基线与约束

本附录的移动认证、API适配适用于主文的 A（可用联网版）和 B（推荐日常使用版）两层交付。下文称“P0离线/同步”时，指 **B层的核心验收范围**，不是声称用户已经逐项强制要求所有离线能力；若先做A，离线词包、SQLite/outbox和同步接口可在B阶段实现，A仍需可靠登录、在线背词、发音和本机安装。

P0 离线范围仅包括：下载已有词汇、查看词卡、按设备能力发音、保存词汇评分、恢复本轮位置和同步词汇进度。写作、模考、AI 教练、口语、社区、积分购买等继续调用旧 API，在联网后使用；本轮不实现这些模块的离线提交或全量本地镜像。统计、积分和错题在同步成功后重新请求现有接口。

### 1.1 当前代码基线

| 现状 | 实际源码 | 本次必要调整 |
|---|---|---|
| 待学列表是到期词优先、新词补足 | `server/src/routes/core.routes.js:105` | 保留筛选语义，本地以已下载词包和权威进度投影执行 |
| 每次评分立即写进度、日志、错题、统计和积分 | `server/src/routes/core.routes.js:137` | 抽为统一复习事务服务，Web 和 App 共用；旧响应兼容 |
| SRS 使用 `Date.now()`，rating 为 0–3 | `server/src/srs.js:2` | 改成可注入可信 `now` 的纯计算，默认调用保持原行为 |
| `mastered` 不进入现有到期待学查询 | `core.routes.js:114` | 首版保持该语义，不顺手重设计复习算法 |
| Access Token 位于 localStorage，Refresh 从 Cookie 获取 | `web/src/api.ts:46`、`server/src/routes/auth.routes.js:109` | 网站保持现状，移动端增加独立 Bearer 会话 |
| SW 明确不缓存 API | `web/public/sw.js:35` | App 离线数据放 SQLite，不依赖 SW |
| SQLite 名称出现在旧资料中，实际后端为 PG 同步门面 | `server/src/db.js:1`、`:91` | 服务端迁移使用 PostgreSQL；客户端 SQLite 是新增本地库 |
| 数据库事务不允许跨 await | `server/src/db.js:93` | 网络、文件下载、密码哈希等先完成；短同步事务内只做数据库和内存计算 |
| 管理员删除词条会删除用户相关进度 | `server/src/routes/admin.routes.js:23` | 目录 epoch 与锁顺序必须覆盖该路径，避免增量漏删除 |
| 积分有单项、全局每日上限 | `server/src/rewards.js:34` | 继续服务端结算，不允许客户端上传余额或补发过去奖励 |

### 1.2 共享技术决策

- React + Capacitor 内置前端资源；Android/iOS 使用同一业务数据层，网站仍可运行。
- 统一目录：`web/src/platform/{runtime,http,auth,secureStorage,tts,notifications,lifecycle}` 与 `web/src/offline/{database,migrations,packs,session,outbox,sync}`。
- 服务端新增 `routes/mobile.routes.js`、`services/mobile-auth.js`、`services/vocab-sync.js`，迁移位于 `server/migrations/`。
- App Access Token 只存在内存；长期 Refresh Token 使用 Keychain/Keystore 支持的安全存储。SQLite、普通偏好设置和日志不得保存长期令牌。
- 用户业务时区 `businessTimezone` 默认 `Asia/Shanghai`。P0 不开放任意改时区；正式配置及旧用户迁移由负责人确认。
- 本文的安全存储、保留时间和默认时区属于实现建议；用户尚未确认的个人隐私策略和签名方式应记录为实施假设，不阻塞编写或评审。

## 2. 标识符、时间与不变量

### 2.1 标识符

| 名称 | 格式和作用 |
|---|---|
| `userId` | 服务端账号 ID，只取认证结果，禁止信任请求体里的用户 ID |
| `clientId` | 客户端安装实例 UUIDv4；本地库与序号必须一起保存，卸载重装或清空库后重新生成 |
| `sessionId` | 移动刷新会话 UUID；一台设备重新登录可生成新 session，但有待同步事件时沿用原 clientId |
| `eventId` | 每次真实评分创建的 UUIDv4；落盘后不可更换或修改 payload |
| `clientSeq` | 每个 `(userId, clientId)` 从 1 开始递增的正整数，JSON 用十进制字符串避免 JS BIGINT 精度损失 |
| `progressVersion` | 某用户某词的服务端版本，初始 `"0"`；每次真正 APPLIED 增加 1 |
| `revision` | 每用户学习提交序号，事务持锁后分配；覆盖 Web 与 App，作为增量变更水位 |
| `catalogEpoch` | 词库目录代数；词条增删改、可下载内容或词 ID 失效时变更，触发目录与全量进度重新对齐 |
| `packId/packVersion` | 词包 ID 和不可变内容版本；相同版本内容不得原地更换 |

不使用手机硬件 ID、广告 ID 或 IMEI 作为 clientId。一次安装可登录多个账号，各自维护 seq；用户目录通过 `(environmentId, userId)` 隔离。安全存储留有旧 clientId 而数据库丢失时，必须生成新 clientId，不可从服务器水位猜测下一序号后复用身份。

### 2.2 时间

- `occurredAtClaimed`：用户设备声称的学习时刻，ISO 8601 UTC，仅用于诊断和历史展示，明确标记为设备时间。
- `receivedAt`：该批次首次在服务端获得用户锁后捕获的可信 UTC 时刻；整批固定，重试使用首次回执。
- `effectiveAt`：APPLIED 事件用于服务器 SRS 的时刻，P0 固定等于 `receivedAt`，不回拨到客户端声称时间。依赖链中的多次评分按 seq 计算，基准时刻可以相同。
- `businessDate`：`receivedAt` 按用户 `businessTimezone` 转换得到的日期。**离线补传的每日统计、积分上限都计入接收日**，不补过去打卡，不追补过去每日积分。
- 客户端离线 `dueAtPreview` 只是暂时预测。同步后以服务端 dueAt 替换；UI 显示“离线安排待同步确认”，不承诺两个日期完全相同。
- SRS 首版仍保留 rating=0 的约 10 分钟间隔、既有 ease/repetitions 和 mastered 规则，不在移动改造中改变教学算法。

### 2.3 必须保持的不变量

1. UI 显示评分已保存前，event、seq、当前词卡位置和本轮统计已在**同一个本地事务**提交。
2. 同一 eventId 永远只代表一份规范化 payload；重复传输最多产生一次 SRS、积分、历史和统计变化。
3. 服务器拒绝序号缺口，客户端从最低未终态 seq 开始同步；网络失败不能导致重新生成事件。
4. 同步 ACK、其附带的权威进度和队列终态须原子落盘；拉取变化页的应用和对应 cursor 推进另在同一事务落盘。不能把 push 响应中的 serverRevision 当作已拉取 cursor。
5. 确认无权限或账号删除时停止同步；暂时网络错误不能清队列、清学习库或切换到其他账号提交。
6. 客户端不修改服务器确认的分数、余额、daily_stats。离线页面的临时数字必须与已同步数字有标识。

## 3. 接口总表与通用合同

以下路径均以正式 HTTPS API 根地址为前缀。App 请求携带 `X-BFT-Platform: android|ios`、`X-BFT-App-Version`、`X-BFT-Protocol: 1`；这些头仅用于兼容和诊断，不能作为信任客户端的凭据。

| 方法、路径 | 用途 | 凭据 |
|---|---|---|
| `GET /api/mobile/v1/capabilities` | 协议、最低版本、服务端时间、时区及批次上限 | 无 |
| `POST /api/mobile/v1/auth/login` | 已有账号登录 | 邮箱/密码 |
| `POST /api/mobile/v1/auth/register` | 复用验证码、注册校验后签发移动会话 | 邮箱/验证码/密码 |
| `POST /api/mobile/v1/auth/refresh` | 幂等轮换刷新令牌 | `Authorization: Bearer <refreshToken>` |
| `POST /api/mobile/v1/auth/logout` | 撤销指定本机移动会话 | Refresh Token，含已轮换旧令牌的合法注销验证 |
| `POST /api/mobile/v1/clients` | 登录后幂等登记 clientId，返回服务端 seq 水位 | Access Token |
| `GET /api/mobile/v1/packs` | 可下载词包目录 | Access Token |
| `GET /api/mobile/v1/packs/:packId/manifest?version=...` | 不可变词包清单 | Access Token |
| `GET /api/mobile/v1/packs/:packId/chunks/:chunkId?version=...` | 分片下载 | Access Token |
| `POST /api/mobile/v1/sync/events` | 批量提交词汇复习事件 | Access Token，且会话绑定同一 clientId |
| `GET /api/mobile/v1/sync/state` | 对比 seq、用户 revision、epoch 和支持范围 | Access Token |
| `POST /api/mobile/v1/sync/snapshots` | 生成一致性完整进度快照 | Access Token |
| `GET /api/mobile/v1/sync/snapshots/:snapshotId?cursor=...` | 分页取快照 | Access Token |
| `GET /api/mobile/v1/sync/changes?cursor=...` | 固定水位分页增量 | Access Token |

现有 `/api/auth/send-code`、`/api/auth/me`、`/api/user/onboarding` 等可继续复用；注册必须走独立移动响应，不能调用网页注册后试图从 Cookie 换出 Refresh Token。密码不会持久保存在 App。

成功返回 `Content-Type: application/json`；认证/同步响应带 `Cache-Control: no-store`。错误形式：

```json
{
  "error": "学习记录顺序尚未对齐，请重新同步",
  "code": "SEQUENCE_GAP",
  "retryable": false,
  "requestId": "req-opaque",
  "details": {"expectedSeq": "43", "receivedSeq": "44"}
}
```

`requestId` 是服务端随机请求追踪号。日志允许记录该值、错误码、耗时和计数，禁止记录密码、完整 Token、完整语音或学习正文。字段长度、UUID、整数范围、日期和枚举必须在进入事务前验证。正式 API 仅接受 HTTPS；开发时的 HTTP 只允许显式开发构建和局域网白名单，不能污染正式包。

默认限制：每批最多 100 个事件、规范 JSON 体最多 256 KiB、变化页最多 20 个 revision、快照页最多 500 条进度。服务端通过 capabilities 返回真实限制。JSON 中所有可能长期增长的版本、seq 和 revision 都用字符串。

## 4. 移动认证、旋转恢复与注销

### 4.1 登录与登记

拟定移动 Access 有效期 15 分钟；Refresh 会话最长 90 天无活动、绝对最长 180 天，以服务端配置为准。客户端从响应读 expires，不自己假设。网页现有有效期可保持不变。

```json
{
  "email": "learner@example.com",
  "password": "<仅传输，不落盘>",
  "clientId": "34f69e29-f5c0-40a9-87f0-3f8302690955",
  "platform": "android",
  "appVersion": "0.1.0"
}
```

```json
{
  "user": {"id": 123, "nickname": "同学", "onboarded": true},
  "sessionId": "c2952d8b-0569-4584-8ffa-a24e24c54eed",
  "clientId": "34f69e29-f5c0-40a9-87f0-3f8302690955",
  "accessToken": "<JWT>",
  "accessExpiresAt": "2026-12-02T02:15:00.000Z",
  "refreshToken": "<随机高熵令牌>",
  "refreshExpiresAt": "2027-03-02T02:00:00.000Z",
  "businessTimezone": "Asia/Shanghai",
  "expectedClientSeq": "1",
  "protocolVersion": 1
}
```

JWT 至少带 `uid`、`sid`、`cid`、`aud=mobile`、`exp`，服务端校验签名、aud、session 仍有效及账号仍存在。Web JWT 旧路径继续接受，但移动同步接口要求 mobile aud 和绑定 clientId。现有通用 requireAuth 要兼容有效移动 JWT，不得只解出 uid 就忽略已注销移动 session。

客户端先验证响应 userId，再将包含 refresh/session/clientId/userId 的**一个版本化安全存储对象**原子替换，然后开放在线功能。保存失败显示会话保存失败并停止使用新会话；不把 Token 降级到 localStorage。安全存储恢复的用户与数据库 owner 不一致时，不挂载该用户学习库。

`POST /clients` 对 `(userId, clientId)` 幂等：新登记 `lastTerminalSeq=0`，`expectedSeq=1`；已存在返回水位，不重置 seq。若本地最大 seq 小于服务器水位，说明恢复了旧备份：冻结新评分，仍用绑定旧 clientId 的会话重放现有待同步事件以核对 receipts，拉全量并将可对账的旧事件终态落盘后，再生成新 clientId、重新签发绑定新 clientId 的移动会话。旧事件不重编号转移；若丢失了不能对账的序号段，显示恢复诊断，不拼造事件填洞。

### 4.2 Refresh 请求与响应丢失

普通“旧令牌失效后发新令牌”会在响应丢失时把用户踢下线。P0 必须实现以下恢复合同：

1. 同一客户端进程仅有一个刷新 Promise。原生恢复、多请求 401 和主动到期刷新都汇入单飞逻辑。
2. 请求前，安全存储原子写入 `pendingRefresh={operationId, oldRefreshToken, sessionId, startedAt}`，保留当前令牌。operationId 为 UUIDv4；未确认前不能换一个操作号重试。
3. `POST /auth/refresh` 用旧 Refresh Bearer，body 为 `{"operationId":"...","clientId":"..."}`。
4. 服务端锁会话后验证旧令牌。如果首次操作，生成新 Refresh Token，更新当前哈希，并把操作结果的必要认证响应用服务端独立密钥加密保存。缓存包括新的 Refresh Token，不能明文落库；表中另外保存旧令牌哈希、operationId 和 canonical 请求哈希。与旋转同事务提交。
5. 建议恢复窗 5 分钟。恢复窗内，相同旧令牌、operationId、clientId、payload 返回同一轮换结果；不再次旋转、不延长会话。服务端只保存轮换结果而不是密码。
6. 客户端原子保存新 Refresh 并清 pending 后，才更新内存 Access、释放等待请求。若收到响应后被杀进程，下次使用仍在安全存储中的 pending 操作重试。
7. 恢复窗已过且旧令牌已消费，返回 `REFRESH_RECOVERY_EXPIRED`，要求重新登录同一账号；**保留学习库与 outbox**。一次重新登录仍能提交旧事件。

同旧 Token 不同 operationId：返回 `REFRESH_ALREADY_ROTATED`，客户端读取安全存储，若有已保存 pending 则重放它；不得盲目开始新旋转。无法找到 pending 时转为重新登录。同 operationId、不同 payload：`IDEMPOTENCY_CONFLICT`。同设备多个 WebView 若同时请求，安全存储/原生层必须串行创建 pending；单一 JS Promise 不足以处理跨 WebView 并发。

该 5 分钟窗口是网络故障恢复设计，不是无限接受过期令牌。缓存过期后删除可解密响应，只保留最低限度的消费/撤销证据至会话过期。密钥版本、权限和轮换必须配置到服务端，不能提交到仓库。

### 4.3 401、网络故障与离线启动

客户端状态为 `signedOut → authenticating → onlineReady`，网络不可用可进入 `offlineReady`，确认会话无效进入 `reauthRequired`，注销进入 `localLocked`。规则：

- 网络超时、5xx：保留身份与 pending/outbox，进入离线或重试状态，不清登录资料。
- 普通 Access 401：只触发一次 Refresh；旧业务请求仅在安全可重放时重试。学习同步靠 eventId 幂等；AI 生成、支付等旧非幂等 POST 不因移动网络错误自动重发。若收到可信服务端401，且接口保证在执行业务之前鉴权拒绝、因此明确尚未执行，则可刷新后重试一次；超时、断连或未知完成状态不能作此推断。
- Refresh 确认失效：停止受保护 API；最近成功登录账号仍可在已下载词包中本地学习，界面明确“需登录后同步”，不能访问新的远程内容。
- 第一次启动尚未成功登录、切账号未完成登录：不可进入其他账号的离线库。
- 日常离线访问不等于服务器授权长期有效；本地访问策略以后可增加锁屏或离线租约，但 P0 不虚构设备离线可知服务器封禁的能力。

auth 层另维护内存 `identityEpoch`：登录、退出、切账号和挂载不同环境时递增。每个异步请求、同步worker和安全存储操作捕获 `(environmentId,userId,identityEpoch)`；响应写回前再次比较。旧epoch响应不得写入新账号的内存、数据库或安全存储。HTTPAdapter优先显式调用官方 CapacitorHttp，不全局patch fetch；网站继续使用fetch，统一封装只决定传输方式和认证策略。

### 4.4 注销与换号

有未同步事件时，正常退出流程先给出“同步并退出 / 保留在本机并退出 / 明确删除本机未同步记录”选择。默认保留，不能静默丢弃。删除动作需清楚列出待同步条数并由用户确认，不能由清缓存按钮代替。

P0只允许确认后删除该账号**整组**待同步事件，不提供删除队列中某一条造成seq空洞的操作。清除后封存/停用原clientId并重新登录取得绑定新clientId的会话；新实例seq从1开始。不能把旧clientId的nextSeq倒退重用，也不能只删部分pending继续向服务器跳号。清除对已在服务器提交但ACK未达的事件没有撤销效果，重新拉取仍会看到其权威结果。

在线注销调用 `/auth/logout`。服务端验证其令牌归属，允许同一 session 已消费的旧 Refresh 用于撤销该 session（不能因此换出新令牌）；撤销同时清轮换响应缓存。该接口幂等，已撤销仍返回成功。注销立即使该 session 的移动 Access 失效。

离线注销先原子设置本地 `localLocked`、清内存 Access、卸载当前库和取消个人提醒；为完成远程撤销，可在安全存储保留一个隔离的 `pendingRevocation`，仅允许向 logout 发送，不可用来重新进入账号。下一次可联网时发送后擦除；若用户要求清除全部本机凭据，则直接擦除并告知无法离线确认远端撤销。远端未撤销会话也受超时和绝对有效期约束。

保留的用户数据库不在登录页展示词卡。重新登录相同 userId 后可恢复并同步；换号挂载另一个用户库。不能把 A 的 clientSeq/事件复制到 B。卸载、系统清数据和销毁未同步库会丢本机未同步记录，帮助页须明确。

## 5. 词包、下载和本地库

### 5.1 词包合同

P0 仅分发项目已有且可用于本场景的词条、音标、释义和已获授权的附加内容。词包不能临时抓取未经许可的词典资源。默认原生 TTS，音频文件只有在明确可用与授权时进入 manifest；不把“系统 TTS 可离线”当作所有设备天然保证。

```json
{
  "packId": "cet4-core",
  "packVersion": "sha256:example-content-hash",
  "catalogEpoch": "7",
  "schemaVersion": 1,
  "exam": "cet4",
  "kind": "word",
  "wordCount": 1000,
  "totalBytes": 524288,
  "licenseNotice": "由维护者填写来源与使用范围",
  "chunks": [
    {"chunkId": "0001", "bytes": 524288, "sha256": "hex-digest", "wordCount": 1000}
  ],
  "audio": {"mode": "native-tts", "bundled": false},
  "publishedAt": "2026-12-02T02:00:00.000Z"
}
```

数字仅为格式示例，不是生成后的词包实测大小。分片内容使用规范 UTF-8 JSON（可传输 gzip，但哈希统一以 manifest 指定的未压缩规范字节为准），每项包含现有 `mapWord` 字段及稳定 `id`；例句为可选。服务端生成后冻结该版本，不能相同 version 返回不同字节。

**词实体身份固定规则：P0永久禁止复用已删除wordId。** 服务端新增全局`mobile_catalog_word_ids`登记表，词ID首次创建后一直占用；删词时在同一目录独占锁事务内标为retired并删除words实体，登记表不随words删除。任何管理员导入、seed、迁移或新增词条入口都须检查该表：active ID可更新同一实体的内容，retired ID不得重新创建，返回`WORD_ID_RETIRED`且整个该次导入事务不写入；若确实是新实体必须使用新的wordId。词包生成仅收录active ID。目录内容更新不改变wordId身份，旧词包评分仍按同一实体进行版本冲突判断；已删除ID永远保持WORD_UNAVAILABLE，不能因后续重导入而恢复version=0并给旧事件加分。本规则从上线迁移起生效，迁移先登记当前全部words，所有新App词包都在该基线之后生成，不推测迁移前已消失的ID历史。

下载状态：`notDownloaded → downloading → verifying → staging → ready`；中断进入 `paused/failed`。只激活已全部校验、schema 可读且 rowCount 一致的版本。导入分批写 staging，激活是一个本地事务更新 activeVersion；旧版在新版本激活前继续可用。失败删除 staging，不动 active。下载分片可重试，不能在 UI 显示 ready 前假装完成。

目录 epoch 改变后，旧词包可临时查看并标注待更新。同步已删除词条事件返回 WORD_UNAVAILABLE；不能重新创建词条。用户有 pending 事件时，不可直接删掉其词 ID 与必要本地显示信息；更新保留 outbox 的不可变 payload 和最小历史摘要。

### 5.2 本地数据库结构草案

SQLite 每个环境/账号独立文件；操作使用参数绑定。示意字段，具体插件和迁移脚本在工程任务中落实：

```sql
CREATE TABLE local_meta (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE word_content (
  pack_id TEXT NOT NULL, pack_version TEXT NOT NULL,
  word_id TEXT NOT NULL, body_json TEXT NOT NULL,
  PRIMARY KEY(pack_id, pack_version, word_id)
);
CREATE TABLE progress_authoritative (
  word_id TEXT PRIMARY KEY, progress_version TEXT NOT NULL,
  body_json TEXT NOT NULL, last_applied_event_id TEXT
);
CREATE TABLE review_outbox (
  client_id TEXT NOT NULL,
  client_seq INTEGER NOT NULL,
  event_id TEXT NOT NULL UNIQUE,
  immutable_json TEXT NOT NULL, payload_hash TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','inflight','terminal')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  terminal_outcome TEXT, receipt_json TEXT,
  PRIMARY KEY(client_id, client_seq)
);
CREATE TABLE learning_session (
  session_key TEXT PRIMARY KEY, pack_id TEXT NOT NULL,
  ordered_word_ids_json TEXT NOT NULL, current_index INTEGER NOT NULL,
  session_stats_json TEXT NOT NULL, updated_at_claimed TEXT NOT NULL
);
CREATE TABLE client_stream_state (
  client_id TEXT PRIMARY KEY, next_client_seq TEXT NOT NULL,
  acked_client_seq TEXT NOT NULL, state TEXT NOT NULL
    CHECK(state IN ('active','retired','needs_reconciliation'))
);
CREATE TABLE sync_checkpoint (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  cursor TEXT,
  catalog_epoch TEXT NOT NULL, snapshot_id TEXT
);
```

`local_meta` 至少保存 schemaVersion、environmentId、ownerUserId、activeClientId 和 active pack 版本；每个clientId的nextSeq与ACK水位放在client_stream_state，不保存密码/Token。原流封存后可以保留terminal事件历史，新的clientId从seq=1开始，不与旧历史碰撞。恢复旧流对账只读其原clientId和水位，不能取active流水位代替。全用户的pull cursor与clientSeq无关，仍由sync_checkpoint单例保存。客户端 seq 受安全整数上限保护，接近上限时必须先同步完队列、登记新 clientId，不回绕。P0 评分容量目标远小于该上限。

本地迁移先在事务或可恢复 staging 中完成。迁移失败不可清库“自愈”；显示诊断与重试，保留原文件。系统备份和导出默认排除 refresh、pendingRevocation 与敏感用户学习库；如果产品需要云备份，必须另设计 clientId+seq 一致恢复，不能直接备份单张表。

### 5.3 本地评分事务

一次评分按以下顺序执行：

1. 检查当前 owner、词包 ready、session 当前词、没有本次点击并发锁；分配 eventId。
2. 开 SQLite 事务；读取并递增 nextClientSeq，构造不可变事件，插入 outbox。
3. 计算该词本地投影，更新 session 的 currentIndex、本轮数量和最后词；同一事务提交。
4. 提交成功后才翻到下一词和显示“已保存在本机”。磁盘已满、锁冲突或任何写失败则回滚，不翻词、重试仍是当前词。
5. 网络恢复后后台触发同步；不等服务器响应才翻词。

本地展示为“权威进度 + 尚未终态的本地事件重放”的投影。收到服务端 progress 后先替换权威层，再重放剩余 pending；不要直接用服务器行覆盖本地待提交事件。单词 due 预测使用同一纯 SRS 函数的客户端实现或共享模块，以 fixtures 对照服务端，但本地预测不产生积分。

本地选词保持现有查询的核心语义：当前考试和 kind=word、到期且非 mastered 的词按 dueAt 优先，再用未学词按 freq 降序、id 升序补足，默认 20 个可配置。待同步本地投影参与是否已学判断；同一个 session 的固定顺序不因后台拉取而突然跳卡，下一轮再重建。跨天和重新打开时先恢复未完成 session，用户可明确结束本轮再换批。

## 6. 复习事件、因果链与冲突

### 6.1 请求体

```json
{
  "protocolVersion": 1,
  "clientId": "34f69e29-f5c0-40a9-87f0-3f8302690955",
  "batchId": "15b75d8a-352c-4095-92bf-413a3bbf1924",
  "events": [
    {
      "eventId": "8f7b8ffc-eb20-4984-a417-9dd2f4cf78cb",
      "clientSeq": "43",
      "type": "vocab.review",
      "wordId": "stable-word-id",
      "rating": 2,
      "packId": "cet4-core",
      "packVersion": "sha256:example-content-hash",
      "baseProgressVersion": "4",
      "dependsOnEventId": null,
      "occurredAtClaimed": "2026-12-02T01:20:00.000Z"
    }
  ]
}
```

`batchId` 只用于诊断和请求追踪；**eventId 才是跨批次幂等键**，允许重试时把同一事件放入另一批，但 payload 不能变化。canonical payload 包含协议版本、user 的服务端作用域、clientId 和上述全部事件字段，key 排序、null 和数值格式固定后 SHA-256。实施时使用经过验证的 canonical JSON 规则，不直接依赖对象插入顺序。

`baseProgressVersion` 始终为本地最近已知权威版本。若此前有同词待同步评分，则 dependsOnEventId 指向本客户端最近一条同词事件；否则为 null。不能指向其他账号、其他设备、其他词或更大 seq，不能产生环。首个从未学过的词以 version=0 为基线。

### 6.2 终态与冲突规则

| outcome | 触发 | 服务端副作用 |
|---|---|---|
| `APPLIED` | 根事件 baseVersion 等于当前版本，或依赖事件正是该词当前 lastAppliedEventId | 按 rating 推进一次 SRS、写 review_logs/错题/接收日统计、按上限加积分 |
| `CONFLICT` | 同词已被其他设备/网页推进，base 过期；或本地依赖链已经输给其他分支 | 保存移动事件和冲突观察，不再推进 SRS，不写重复统计/积分，不覆盖当前错题 |
| `WORD_UNAVAILABLE` | 词 ID 已删除或不在可学习目录 | 保存事件终态与显示摘要，不重建词条，不加分 |

三种都是终态，均消耗 clientSeq。服务器回执说明结果，客户端将其从待提交队列移出，不把 CONFLICT 自动改 baseVersion 重发为新学习。用户看到“该词在其他设备已更新，已保留本机记录并采用最新复习安排”。未来真实学习再产生新 eventId 和新基线。

选择“先提交者推进，过期分支只保留观察”是为了不靠不可信手机时间重排已经发生的复习和积分。它不能保证两个长期离线设备的每条评分都改变 SRS；可以保证每条本地记录有确定结果、不会静默丢失或重复结算。此取舍必须写进产品说明。

本地依赖链连续上传时，前一 APPLIED 后成为 lastAppliedEventId，后续可继续 APPLIED；若其中插入了另一设备提交，后续分支 CONFLICT。baseVersion 不允许客户端伪造负数或未来版本；未来版本返回事件级 CONFLICT(reason=UNKNOWN_BASE)，不提高服务器版本。

### 6.3 顺序、原子性与重放

服务端在一笔短事务中完成：

1. 获取词库共享锁，再锁该用户行、client 行，检查账号/session 仍有效。
2. 对已存在 eventId 查询 canonical hash；相同则加载旧回执，任何字段不同则整个请求返回 `IDEMPOTENCY_CONFLICT`，无新事件提交。
3. 验证同 `(clientId, clientSeq)` 没被另一 eventId 占用；占用返回 `SEQUENCE_CONFLICT`，整批无新提交。
4. 请求 events 按 seq 严格递增，可含已终态的连续前缀。第一个新 seq 必须等于 lastTerminalSeq+1，后续新 seq 必须连续；否则 `SEQUENCE_GAP`，整个请求无新提交。
5. 对合法新事件依次计算终态。APPLIED、CONFLICT、WORD_UNAVAILABLE 都持久化 receipt、不可变 hash 和必要观察信息；推进 lastTerminalSeq。
6. 只要有新终态，分配该用户一个新 revision，并写同事务变更记录；即便整批只有冲突，也可以写空 progress delta 及 receipt 摘要保证提交顺序。
7. 任一数据库/内部错误回滚**本批全部新事件**和全部副作用；已有历史事件不受影响。返回 503/500；原批次安全重试。

整个批次“事务原子”不等于“每个业务事件必须 APPLIED”。合规业务冲突成为终态后同批提交；schema 不合法、seq 缺口、幂等污染属于请求层错误，整批不提交。客户端不能将单条永久 schema 错误一直无限重试；进入需要修复/诊断状态，但不删除记录。P0 客户端 schema 在生成事件时校验，应避免此情况。

若服务器已 COMMIT 但响应丢失，客户端仍保留 outbox；重试同事件获得旧 receipt，积分和 SRS不再变化。服务器返回的每事件 receipt 字段是不可变的；另一个 `currentProgress` 字段可以反映比首次提交更新的状态，二者不要混淆。

### 6.4 成功响应

Push的`currentProgress`、snapshot的`items`和changes的`upserts`统一使用以下**ProgressDTO**；不能为某一通道省略计数或改用snake_case。snapshot只返回已存储权威行，未出现的词视为尚无进度。目录epoch由响应外层提供，DTO内版本只在同一epoch中比较。

| 字段 | 类型与nullable定义 |
|---|---|
| `wordId` | 非空字符串，永久稳定词实体ID |
| `progressVersion` | 非空十进制字符串，非负整数；迁移基线可为`"0"` |
| `lastAppliedEventId` | UUID字符串或null；历史迁移行尚无移动/统一事件时可为null |
| `ease` | 非null有限数值，沿用SRS参数；不得用字符串传递 |
| `intervalDays` | 非null、非负有限数值，可含rating=0对应的小数间隔 |
| `repetitions` | 非null、非负安全整数 |
| `dueAt` | UTC ISO 8601字符串或null；尚无安排的历史行允许null |
| `status` | 非null枚举`new|review|mastered|learning`；learning仅为旧数据兼容，不新增算法语义 |
| `lastReviewedAt` | UTC ISO 8601字符串或null；未有可信复习历史时为null |
| `correctCount` | 非null、非负安全整数，来自服务端correct_count |
| `wrongCount` | 非null、非负安全整数，来自服务端wrong_count |

墓碑仍使用§7.5定义的`{wordId,progressVersion,deleted:true}`，不是省略ProgressDTO必填字段的普通upsert。

```json
{
  "clientId": "34f69e29-f5c0-40a9-87f0-3f8302690955",
  "lastTerminalSeq": "43",
  "expectedSeq": "44",
  "serverRevision": "108",
  "catalogEpoch": "7",
  "results": [
    {
      "eventId": "8f7b8ffc-eb20-4984-a417-9dd2f4cf78cb",
      "clientSeq": "43",
      "outcome": "APPLIED",
      "receiptRevision": "108",
      "progressVersionAfter": "5",
      "awardedPoints": 2,
      "receivedAt": "2026-12-02T02:00:00.000Z",
      "effectiveAt": "2026-12-02T02:00:00.000Z",
      "businessDate": "2026-12-02"
    }
  ],
  "currentProgress": [
    {
      "wordId": "stable-word-id",
      "progressVersion": "5",
      "lastAppliedEventId": "8f7b8ffc-eb20-4984-a417-9dd2f4cf78cb",
      "ease": 2.5,
      "intervalDays": 6,
      "repetitions": 2,
      "dueAt": "2026-12-08T02:00:00.000Z",
      "status": "review",
      "lastReviewedAt": "2026-12-02T02:00:00.000Z",
      "correctCount": 2,
      "wrongCount": 0
    }
  ]
}
```

响应中的 version、interval 仅为合同示例。收到响应后客户端一个本地事务更新 receipts、对应clientId的lastTerminalSeq、authoritative progress、session 投影；**不能把 serverRevision 直接当成已拉取的增量 cursor**，否则会跳过同批前其他设备/网页的变化。单独执行第 7 节的增量拉取。

Push的currentProgress与pull页共用一个按epoch/version合并函数：同catalogEpoch下每词只接受更高progressVersion；更低版本忽略其行但仍按合同推进已完整处理的pull cursor；同版本的规范字段必须一致，否则停止并以`SYNC_DATA_INCONSISTENT`诊断、重新取全快照。这样先收到push version=7、随后从旧cursor拉到version=5时不会把权威进度倒退。JSON中数值字符串按BigInt或十进制比较，不能按字典顺序比较。epoch变化不逐行跨代比较，先完成快照原子切换再应用该代变化。

### 6.5 重试策略

同一账号同一设备只允许一个同步 worker 持有本地租约，前台和网络恢复都只发触发信号。超时 20 秒；网络错误/5xx 以 1、2、4、8…最多 60 秒加抖动退避，进入后台不保证执行完成，恢复前台继续。429 按 Retry-After。401 走认证恢复后重传同事件。客户端不依据 `navigator.onLine` 认定请求必然成功。

进程死于 inflight 时，重启将 inflight 重置 pending，原 eventId/seq/payload 保持不变。永久错误进入 `blocked` 同步状态并显示可导出脱敏诊断；不能跨过一个未终态 seq 提交后面的评分。事件本身 state 只在 pending/inflight/terminal 中变化，blocked 是 worker 状态。

## 7. 一致性快照、增量游标与目录失效

### 7.1 可靠提交水位

不能直接用 `review_logs.id`、BIGSERIAL 或 `created_at` 当游标：事务可先分配 ID 后晚提交，先读到更大 ID 的客户端会漏掉迟提交记录。

P0 使用每用户提交序号：所有改变该用户词汇权威进度的路径，先锁 `users.id FOR UPDATE`，再更新 `mobile_sync_heads.revision=revision+1`，变更记录与业务同事务提交。锁在 COMMIT/ROLLBACK 才释放，后一事务只能在前一事务终结后分配更高 revision。回滚不会推进可见 revision。Web 旧评分也必须走同一服务和锁；不能只给新 App 加锁。

一个 revision 对应一个事务的完整 delta，body 是该事务最终词汇进度列表（同词多事件只保留最终行）及必要 tombstone。增量按 revision 分页，不把同一个 revision 切成两页。每批最多100事件可控制 delta 大小。

### 7.2 锁顺序和管理员目录变更

全项目词汇读写统一顺序：**词库目录 advisory 共享/独占事务锁 → users 行（多用户按 ID 升序）→ sync head/client 行 → word 行（按 ID 升序）→ progress → user_points**。

- 评分、同步、快照及会影响词汇的既有功能先取得目录共享锁。
- 管理员词条增删改/导入先取得目录独占锁，且事务内递增 catalogEpoch，再按需要锁 users/words。删除相关用户进度仍可沿用当前行为。
- 管理员删除账号、词连句等既有使用 `lockFeatureResources` 的路径也要审计到这个全局顺序；不得某路径先锁 users 再等待目录锁，另一条先锁目录再等 users。
- 已有 `withAdminTarget` 会先锁管理员/目标users。涉及词汇的管理员入口应在调用该helper前取得目录锁；管理员角色专用advisory锁可以在目录锁之后取得，但不得反向嵌套。需把管理员与词汇共用写路径一起改，不能只在回调内部追加锁。
- 目录独占锁阻止评分中途被删词；仅在响应里带 epoch 而不加协调锁不足以保证这一点。
- 网络请求、音频生成、密码哈希、文件下载不持数据库锁。目录包提前生成，事务只切换 manifest 指针和 epoch。

advisory key 使用专门常量，不能与管理员角色变更已有 key 冲突。需在迁移审计记录每条受影响写路径；死锁/序列化失败只重试整事务，最多3次加抖动，失败返回可重试错误，不能部分提交。普通 `READ COMMITTED` 事务由锁保证写顺序；物化快照另需一致性视图。

### 7.3 完整快照

初次登录、新设备、增量过期、目录 epoch 改变时拉全量。`POST /sync/snapshots` body 为 `{protocolVersion:1}`。创建过程为可重试的短 `REPEATABLE READ` 事务：取得目录共享advisory锁，再 `SELECT epoch FROM mobile_catalog_state FOR SHARE`，按统一顺序锁users和sync_head，读取 epoch 与 revision R，将该用户全部 vocab progress 物化到带 owner 的 snapshot 表，再 COMMIT。sync_head使用`FOR UPDATE`，这样如果快照建立后等待期间该行或catalog行已经改变，PG的序列化失败会要求重试，而不是拿到旧水位与新进度拼接。如果等待锁期间快照已不适合可见状态，按 PostgreSQL 序列化异常重试；不能跨多个普通请求拼接全量结果。

物化快照默认有效15分钟、每用户最多2个活跃快照，分页500行；响应带 snapshotId、catalogEpoch、atRevision、总数、opaque pageCursor 和 expiresAt。快照内容在有效期内不变。排序固定 wordId。无进度的词不写 snapshot，客户端默认 version=0。

创建响应示例：`{"snapshotId":"uuid","catalogEpoch":"7","atRevision":"108","rowCount":200,"pageCursor":"opaque-first-page","expiresAt":"..."}`。分页响应统一为 `{"items":[...],"nextPageCursor":null,"complete":true,"checkpointCursor":"opaque-signed-checkpoint-at-108"}`。只有末页且当前epoch仍相符才返回可激活的checkpointCursor，客户端不得把atRevision数字自行拼成cursor。空快照也必须经过一次complete响应取得checkpoint。pageCursor同时绑定snapshotId和owner，重复取页结果不变。

快照分页完成前写 staging_authoritative，不覆盖当前本地权威层；取齐后一次事务切换 active snapshot、将拉取 cursor 设为末页返回的checkpointCursor（对应R），保留 outbox/session，再按 pending 事件重建投影。快照过程中可继续本地评分，但同步 worker 暂停 push，避免复杂竞争。完成后先 push pending，再从 R 拉 changes。

快照在创建后目录变更，末页/激活前对比 epoch；不同则丢 staging 并重取，不丢 outbox。快照超时同理，不把半份进度标成完成。服务端只返回属于认证 user 的 snapshot，不能靠 UUID 不可猜来代替权限检查。

### 7.4 增量窗口与 cursor

cursor 是服务端签名的 opaque 字符串，内含 userId、protocolVersion、catalogEpoch、fromRevision、固定 toRevision（分页时）、expiry。客户端不得拼接/编辑 cursor。

首次用已完成快照的 checkpoint cursor 请求 changes。服务端取得共享目录锁与用户锁，读取当前 R 作为本次固定 `toRevision`。后续页只返回 `(fromRevision, toRevision]` 中已提交 delta，按 revision 升序，最多20个。响应为：

```json
{
  "catalogEpoch": "7",
  "fromRevision": "100",
  "toRevision": "108",
  "changes": [
    {"revision": "101", "upserts": [], "tombstones": []}
  ],
  "hasMore": true,
  "nextCursor": "<签名的本窗口续页游标>",
  "checkpointCursor": null
}
```

示例 changes 省略具体内容。hasMore=true 时 nextCursor 的 from 是**已完整返回并扫描的最后 revision**；hasMore=false 时返回 checkpointCursor，位置为 toRevision，下一轮才开启更新窗口。窗口内后续新写入只能出现在更高 revision，不影响现有分页。空 delta 也要推进扫描位置，不能无限重复。

客户端每页在 SQLite 事务内按§6.4的epoch/version规则合并upserts/tombstones并更新 cursor，重复应用同版本行无副作用。响应丢失时重取同页；本地 COMMIT 后才发下一页。revision 不连续不等于漏数据（可存在无词汇变更事务），但服务器必须保证从窗口范围查询到的所有有效 delta 都可见。hasMore=true时只保存/使用nextCursor；hasMore=false时保存checkpointCursor并结束本轮，下一触发再用checkpoint开启新窗口，不混用两个游标。

### 7.5 过期与删除

默认保留 delta 90天；清理在目录共享锁和用户锁保护下记录 `minRetainedRevision`。cursor 落到其之前、签名过期、epoch 不同、协议不支持时，返回 `CURSOR_EXPIRED`，reason 分别为 retention/expiry/catalog_changed/protocol。**先暂停拉取、拉全快照，outbox 不清空**。event receipt 为永久去重依据，不能跟90天 delta 一起删除。

目录删除不必给所有用户制造海量 tombstone：catalogEpoch 变更使旧 cursor 失效，全快照反映删除结果；旧词包更新前不能产生“服务器不存在的词还可加分”行为。普通用户单词重置若以后新增，须产生带`wordId,progressVersion,deleted:true`的progress tombstone并增加该用户 revision；服务端保留该词版本墓碑，后续重学从墓碑版本继续递增，不能重置到0。客户端在权威层也保留墓碑version，以拒绝迟来的低版本upsert；同epoch同version删/存不一致视为数据错误。P0无单词重置入口，目录删词只用epoch失效方案。直接 SQL 手工改数据绕过服务时不在一致性合同内，运维必须使用维护模式并升 epoch/触发重建。

## 8. 服务端结构与事务草案

下面是迁移方向，不是可直接执行的完整生产迁移。表名可调整，但唯一键、归属、保留和原子性不可省略。外键级联必须覆盖新增移动表，避免旧管理员删号只清旧表留下认证与学习数据。

```sql
CREATE TABLE mobile_catalog_state (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton),
  epoch BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE mobile_catalog_word_ids (
  word_id TEXT PRIMARY KEY,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  retired_at TIMESTAMPTZ
);
INSERT INTO mobile_catalog_word_ids(word_id)
  SELECT id FROM words ON CONFLICT(word_id) DO NOTHING;
CREATE TABLE mobile_sync_heads (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL DEFAULT 0,
  min_retained_revision BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE mobile_clients (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id UUID NOT NULL,
  last_terminal_seq BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, client_id)
);
CREATE TABLE mobile_review_events (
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
ALTER TABLE user_word_progress
  ADD COLUMN progress_version BIGINT NOT NULL DEFAULT 0;
ALTER TABLE user_word_progress
  ADD COLUMN last_applied_event_id UUID;
CREATE TABLE mobile_vocab_changes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL,
  delta JSONB NOT NULL,
  committed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, revision)
);
```

`mobile_review_events.word_id` 不加指向 words 的级联删除：词条删除后仍须保留幂等 receipt，否则旧事件重传可能重新计分。删账号时随 user 删除。receipt 最少保存 eventId/hash/clientId/seq/outcome/最小结算信息；随账号长期保留的目的仅为去重，用户删除时全部清除，不永久保留密码、语音或AI正文。事件payload仅含词ID、评分、时标和因果元数据，不含完整释义/例句；需要在清词包后本机展示的摘要存客户端历史层，受本机清除设置管理。

`mobile_catalog_word_ids`是全局词身份登记，无指向words的级联外键，也不随任何用户删除；retired_at一旦非null不得恢复为null。管理员与脚本导入必须走受目录独占锁保护的登记服务，禁止直接`INSERT words ... ON CONFLICT`绕过retired检查；同事务完成ID占用检查、词写入/删除与catalogEpoch变更。该表只存词ID与登记时标，不含个人学习数据。

新增移动认证表至少包含：`mobile_sessions(id,user_id,client_id,current_refresh_hash,idle_expires_at,absolute_expires_at,revoked_at)`，`mobile_refresh_operations(session_id,operation_id,old_refresh_hash,request_hash,encrypted_response,response_key_version,replay_until)`；唯一 `(session_id,operation_id)`。已消费 Token 哈希保留到 session 绝对过期，用于拒绝旧令牌和允许注销；原始 Refresh 只有加密恢复响应短暂可还原。

完整 snapshot 存 `mobile_snapshots(id,user_id,epoch,at_revision,expires_at)` 与 `mobile_snapshot_rows(snapshot_id,word_id,body)`；owner 外键级联，快照到期后台清理。所有 BIGINT 从 PG 返回时作为字符串处理。

事务伪代码：

```text
预校验 request、canonical hash；不持事务做外部工作
db.transaction(sync function):
  acquire catalog shared advisory lock
  lock users row; verify account/session
  ensure sync_head and client; lock them
  validate event identity/hash and contiguous seq
  receivedAt = trusted server clock captured once
  for each new event in clientSeq order:
    lock word/progress in canonical order (预先按wordId排序取得锁)
    decide APPLIED/CONFLICT/WORD_UNAVAILABLE
    if APPLIED: compute schedule(prev,rating,receivedAt)
       write progress/log/wrong/daily/points atomically
    store outcome and advance client terminal seq
  allocate revision once if there are new terminal events
  persist receipts with this revision and final delta
COMMIT 后序列化响应；发送失败不回滚已提交事务
```

在 `db.transaction` 当前同步门面中调用网络、异步插件或返回 Promise 都是错误。并发测试需至少两个独立数据库连接/进程，单 Node 主线程串行执行不能证明跨进程锁正确。

旧 Web `POST /api/vocab/:id/review` 调同一复习服务，服务端生成内部 eventId、锁用户、分配 progressVersion/revision；保持 `{ok,next,awardedPoints}` 旧字段。可增加响应 version 字段但不要求旧客户端理解。旧 Web 没有幂等键时，网络重试不能获得移动级去重保证；不得因此自动重发旧 POST。网站重新构建后可额外带 requestId 改善，但不是破坏性变更。

现有 `todayStr()` 依赖服务器进程本地时区，不适合直接承载上述businessTimezone合同。复习服务应显式计算并传入businessDate，扩展积分/词汇daily helper接受可选日期，保持其他旧调用默认行为；禁止只把App评分改时区而让同一账号的Web评分落到另一业务日。离线补传不额外增加虚构学习分钟；若需保留当前Web每词估算分钟，必须统一、标为估算，不能采信客户端上传时长作为积分依据。

## 9. 错误码与客户端动作

| HTTP / code | 语义 | 客户端处理 |
|---|---|---|
| 400 `INVALID_REQUEST` | schema、字段、rating、日期格式错误 | 阻止自动重试，保存原事件用于修复 |
| 401 `ACCESS_EXPIRED` | Access 过期 | 单飞刷新后重试安全请求一次 |
| 401 `SESSION_REVOKED` | 已注销或远端撤销 | 重新登录，保留 outbox |
| 401 `REFRESH_INVALID` | Refresh 无效或超过有效期 | 重新登录，不清学习数据 |
| 409 `REFRESH_ALREADY_ROTATED` | 旧令牌已被其他刷新操作消费 | 优先重放已保存 pending，否则重新登录 |
| 409 `REFRESH_RECOVERY_EXPIRED` | 可重放响应窗口已过 | 重新登录同账号后继续同步 |
| 409 `IDEMPOTENCY_CONFLICT` | eventId/operationId 相同但 payload 不同 | 阻断并诊断，不生成新ID掩盖 |
| 409 `SEQUENCE_GAP` | 新事件非 expectedSeq | 从最低未终态事件重新对账 |
| 409 `SEQUENCE_CONFLICT` | 同 seq 已属于不同 eventId | 冻结 worker，检查备份/并发写入 |
| 409 `CLIENT_STATE_MISMATCH` | clientId/账号/本地库水位不一致 | 不合并到另一账号，按恢复流程处理 |
| 客户端 `SYNC_DATA_INCONSISTENT` | 同epoch同version权威payload不一致 | 停止合并并诊断，保留outbox，重新完整快照 |
| 410 `CURSOR_EXPIRED` | 目录代数、保留期或签名过期 | 全快照重建权威层，保留 pending |
| 410 `SNAPSHOT_EXPIRED` | 快照已超时 | 删除 staging，重新创建快照 |
| 403 `ACCOUNT_UNAVAILABLE` | 账号禁用/删除 | 停止远端访问；保留或按确认策略清本地数据 |
| 404 `PACK_NOT_FOUND` | 该词包/版本不存在 | 重拉目录，保留 active 旧版 |
| 409 `WORD_ID_RETIRED` | 管理员/导入尝试重建永久退役词ID | 整次导入事务拒绝，换新词ID；App评分仍返回事件终态WORD_UNAVAILABLE |
| 413 `PAYLOAD_TOO_LARGE` | 超过字节/事件限制 | 按更小连续批次重传，不改事件 |
| 426 `PROTOCOL_UPGRADE_REQUIRED` | 协议/客户端版本不兼容 | 引导安装新包；保留学习库和队列 |
| 429 `RATE_LIMITED` | 接口限流 | 尊重 Retry-After |
| 503 `SYNC_RETRYABLE` | 锁超时、死锁重试耗尽或服务暂不可用 | 原批次退避重试 |
| 500 `INTERNAL_ERROR` | 事务失败 | 不ACK任何新事件，原批次重试并记录requestId |

CONFLICT/WORD_UNAVAILABLE 是200响应中的事件终态，不复用请求层409。即使无商店也必须可诊断错误；错误提示不能泄漏其他账号、session 或服务器密钥。

## 10. 兼容、迁移与回滚

1. 先添加表/列和新路由，已有数据的 progress_version=0，sync revision=0，不推算历史事件；新设备用完整 snapshot 建立基线。
2. 统一复习服务和锁、目录 epoch、管理员删词/删号路径先部署，再允许 App 同步。只部署 App 接口而旧网页写入仍不记 revision，会导致数据丢变更，禁止作为中间生产状态。
3. capabilities 开关默认关闭 mobileSync；迁移和回归通过后开启；旧网站没有该接口也不受影响。
4. 所有后续词汇写路径必须登记进复习服务审计清单。目录迁移或批量修复按 epoch 失效方案实施，不在只读变化接口里临时猜删除。
5. 回滚 App 功能时只关写入口并保留新增表，不删 outbox/receipt/server heads；只要仍有已发行客户端，不把协议版本降到读不懂已存事件。
6. 客户端数据库升级以可逆/可恢复迁移为准，代码降级若读不懂 schema 显示需更新，不能清空重建。安装新包须沿用签名与应用标识以保留沙盒数据。
7. 词包、delta、快照可清理；幂等 receipts、客户端 seq 水位和未失效认证会话不能误当缓存删除。账号删除通过外键或明确清理所有新增表。

## 11. 数据合同验收清单

这些验收针对实现后的集成/故障注入测试，不是声称当前已通过。与主文档 `FR-007` 及测试附录关联。

| ID | Given / When | Then |
|---|---|---|
| DATA-001 | 离线连续评分20词，杀进程再开 | 已显示保存的20事件和位置都存在，seq连续，无重复事件 |
| DATA-002 | SQLite写失败/空间不足时评分 | 本地事务回滚，仍停留当前词，不显示已保存 |
| DATA-003 | 服务端提交后故意丢响应并重传 | receipt一致，SRS/日志/积分/统计只变化一次 |
| DATA-004 | 同 eventId 修改 rating 再传 | 整批 IDEMPOTENCY_CONFLICT，没有新副作用 |
| DATA-005 | 服务端 expectedSeq=43，先传44 | 整批SEQUENCE_GAP，43后上传可恢复 |
| DATA-006 | 批次内第二词出现数据库故障 | 全批新事件回滚，旧receipt不受影响，原批次可重试 |
| DATA-007 | A/B离线基于version4学同词，A先提交 | A APPLIED；B CONFLICT，保留观察但不重复进度/积分 |
| DATA-008 | 同设备同词两事件有正确依赖，顺序上传 | 无外部写入时均APPLIED；插入Web评分后剩余分支CONFLICT |
| DATA-009 | 手机时间提前一年或补传跨日 | 业务日/积分按服务端接收日，SRS不按伪造时间回拨 |
| DATA-010 | T1先分配低revision迟提交，T2并发写 | T2因用户锁等待；客户端不可能先越过未提交低revision |
| DATA-011 | 分页changes期间另设备写入 | 固定toRevision窗口内完整可重放，新写入下一窗口收到 |
| DATA-012 | 应用一页delta后未提交本地cursor就崩溃 | 事务回滚；重取后不漏不重副作用 |
| DATA-013 | 快照创建/分页期间Web评分或目录变化 | 快照是同一视图；新评分由后续delta补齐；epoch变化重建 |
| DATA-014 | 管理员删词与App评分并发 | 锁顺序无互锁；只可能完整评分在先或WORD_UNAVAILABLE，无孤儿引用 |
| DATA-015 | delta超过保留期或epoch改变 | CURSOR_EXPIRED；完整重建后pending不丢，删词不复活 |
| DATA-016 | push version7先落盘，再pull旧version5/6 | 低版本行忽略但cursor可正常推进，权威进度不倒退 |
| DATA-017 | 旧clientId终态历史留存，新clientId从seq1评分 | 复合主键不碰撞，各流ACK独立，旧流不能覆盖新流水位 |
| DATA-018 | 删除wordId后用同ID重新导入，再提交旧词包事件 | 导入整体WORD_ID_RETIRED且无词重建；旧事件WORD_UNAVAILABLE，不产生新进度或积分 |
| AUTH-001 | Refresh提交后丢响应，重开App | pending同operation重放成功，未发起第二轮旋转 |
| AUTH-002 | 十个并发401 | 同一刷新操作，业务按各自安全重试策略恢复 |
| AUTH-003 | 同Refresh不同operation并发 | 只有一个轮换成功，另一个REFRESH_ALREADY_ROTATED，不能生成两个有效继承令牌 |
| AUTH-004 | 恢复窗超过5分钟再拿旧Refresh重试 | 明确要求重新登录，学习队列仍在 |
| AUTH-005 | 离线注销、换账号、联网 | A记录不展示/不传给B；撤销队列只做A注销 |
| AUTH-006 | 同一Keychain恢复但SQLite不存在 | 新clientId和seq=1登记，不复用不一致水位 |
| PACK-001 | 中断、哈希错、半包导入、激活时杀进程 | 旧active可用，半包不显示ready，恢复可重试 |
| PACK-002 | 下载词条已删除但尚有pending评分 | pending保留并获WORD_UNAVAILABLE终态，不能重建词条或加分 |
| MIG-001 | 迁移前网站注册/登录/背词/统计 | 迁移后旧API字段与基本行为兼容，移动Token不能冒用别的clientId |
| MIG-002 | 管理员删账号 | 新认证、客户端、receipt、快照和变化表一并清理，旧Access立即失效 |

发布前必须确认：clientId 与数据库恢复策略、同步冲突提示、数据保留与本机清除文案、业务时区、Refresh恢复窗、词包来源与语音资源。这些是实现配置/产品验收项；本附录不引入应用商店、内购或商业签名的前置要求。

## 12. 辅助接口最小字段补充

本节补齐§3总表中没有单独展开的读接口。所有字段仍为拟实现合同；这些读接口不能改变评分、水位或积分。

| 接口 | 最小请求/响应字段与行为 |
|---|---|
| `GET /capabilities` | 响应`protocolVersion:1,supportedProtocolVersions:[1],mobileAuthEnabled:boolean,mobileSyncEnabled:boolean,minAppVersion:{android,ios},serverTime,businessTimezoneDefault:"Asia/Shanghai",catalogEpoch:string,packSchemaVersions:[1],eventSchemaVersions:[1],limits:{eventsPerBatch:100,eventBytesPerBatch:262144,changeRevisionsPerPage:20,snapshotRowsPerPage:500},policy:{refreshRecoverySeconds:300,snapshotTtlSeconds:900,deltaRetentionDays:90}`。`mobileSyncEnabled=false`时不push或创建快照；保留本机队列并显示暂不可同步，不删除数据。A可只启用mobileAuthEnabled，B再开mobileSyncEnabled。capabilities失败不能把暂时故障解释为用户退出。 |
| `POST /clients` | 请求`{clientId,platform,appVersion,protocolVersion}`，clientId必须等于mobile JWT绑定值；响应`{clientId,created,lastTerminalSeq,expectedSeq,serverRevision,catalogEpoch,businessTimezone}`。created=false不重置序号；expectedSeq永远是lastTerminalSeq+1。登记不额外颁发跨clientId使用的凭据。 |
| `GET /sync/state` | 无请求体；响应`{clientId,lastTerminalSeq,expectedSeq,serverRevision,minRetainedRevision,catalogEpoch,businessTimezone,serverTime,mobileSyncEnabled}`。只检查当前mobile session的clientId，不接受任意userId查询。lastTerminalSeq用于对账，不足以让客户端无receipt删除pending；客户端仍需用原事件重放取回终态。 |
| `GET /packs` | 可选query `exam,kind`，响应`{catalogEpoch,packs:[{packId,packVersion,schemaVersion,exam,kind,wordCount,totalBytes,licenseNotice,manifestPath}],generatedAt}`；只返回可下载已有内容，空列表是正常状态。manifestPath必须是当前API同源相对路径，客户端不下载任意外部URL。目录更新不修改旧不可变版本。 |
| `GET /packs/:packId/manifest` | 必须提供version；返回§5.1完整manifest。版本不存在404 PACK_NOT_FOUND；客户端确认所有chunk wordCount与bytes和总数一致，哈希按约定规范字节验证。 |
| `GET /packs/:packId/chunks/:chunkId` | 必须提供version；返回manifest定义的不可变分片字节，`Content-Type:application/json;charset=utf-8`，ETag为内容hash，客户端有已验证副本时可发If-None-Match；304只能复用已存在且验证过的该版本分片。鉴权过期先刷新再重取同分片，不能将401页面当成chunk导入。 |

API文档中的短路径均位于`/api/mobile/v1`下。响应中有expiry的对象必须以服务端时间判断并考虑已知时钟偏移；客户端仍不得把时钟偏移用于决定学习积分。服务端的currentRevision/epoch读法使用与相应写入一致的锁或事务快照，避免一次响应拼出不可能同时存在的组合。
