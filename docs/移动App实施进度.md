# 移动 App 实施进度（M0 / M1 部分）

> 依据：`docs/移动App开发Spec*.md`（2026-12-02 版）。目标为 A 联网可用版先行，B 离线增强后续。

## 环境盘点（M0）
- 本机：Windows + Node 24 + pnpm 11；项目 `D:\Git_Ku\British-flow-through`。
- **缺失**：Android SDK / `adb`（无法本机构建 APK）、macOS/Xcode（无法构建 iOS）。因此原生安装包与真机验收标记为 **待环境/待执行**，不在本轮声称完成。
- 构建目标：Android 10+/iOS 16+（候选，需 M0 真机验证后冻结）。
- 签名：私有安装；Android release keystore、iOS Ad Hoc 均待准备并按构建附录执行。

## 本轮已实现（M1 基础）
1. **移动认证 API（A 层）**：`server/src/routes/mobile.routes.js` + `server/src/mobile-auth.js`
   - `GET /api/mobile/v1/capabilities`
   - `POST /api/mobile/v1/auth/login`：邮箱密码 → 独立移动 session（Access 15min + Refresh 90/180 天）
   - `POST /api/mobile/v1/auth/register`：复用邮箱验证码注册并签发移动会话
   - `POST /api/mobile/v1/auth/refresh`：Refresh 轮换 + **operationId 5 分钟恢复窗**（幂等重放）
   - `POST /api/mobile/v1/auth/logout`：撤销本机移动会话
   - `POST /api/mobile/v1/clients`：clientId 幂等登记（seq 水位 0/1）
   - 新增表：`mobile_sessions`、`mobile_refresh_ops`、`mobile_clients`
2. **平台适配层**：`web/src/platform/runtime.ts`（isNative/platform/apiBase/webOrigin）、`secureStorage.ts`（Web 暂用 localStorage，原生安全存储 TODO）
3. **移动网络/认证接入**：`web/src/api.ts`
   - API 基址：原生使用 `VITE_API_ORIGIN`（不含 `/api`），Web 同源 `/api`
   - 原生登录/注册/刷新/退出走 `/api/mobile/v1/auth/*`，Refresh 存安全存储抽象
   - Service Worker 在原生下不注册（`main.tsx`）
4. **原生端购买边界**：积分页在原生隐藏购买/沙箱入口，提示去网站购买；邀请链接改用 `VITE_WEB_ORIGIN`
5. **Capacitor 配置**：`web/capacitor.config.ts`（appId `com.bft.learning`，webDir `dist`）；尚未 `cap add android/ios`（缺 SDK/Mac）

## 验证
- 2026-12-02 本地实测（`scripts/mobile-auth-test.mjs`）：
  - `GET /api/mobile/v1/capabilities` → 200（protocol=1）
  - `POST /auth/login` → 200（access/refresh/expectedSeq=1）
  - `POST /auth/refresh` 同 operationId 重放 → 两次返回相同 access/refresh（恢复窗生效）
  - `POST /clients` → 200（lastTerminalSeq=0, expectedSeq=1）
  - `POST /auth/logout` → 200；注销后 refresh → 401 `REFRESH_INVALID`
  - `POST /auth/register`（邮箱验证码）→ 200（新用户，送 100 积分）
- `pnpm -C web build` 通过（含平台适配与原生认证分支）。
- 未执行：原生编译、签名、四类真机、离线同步（B）、本地通知。

## 已知/待办
- 原生安全存储当前使用 `platform/secureStorage.ts` 的 localStorage 兜底，M1 需替换 Keychain/Keystore 插件（Token 不得长期落 localStorage）。
- `mobileSync:false`，B 层离线词包/outbox/同步接口尚未实现（下一步 M2/M3）。

## M3 服务端同步基线（本轮新增，部分）
- 新增 `server/src/mobile-sync.js` + 路由：
  - `GET /packs`、`GET /packs/:packId/manifest`、`GET /packs/:packId/chunks/:chunkId`（词包按 500 词分片，cet4 4368/9 片、cet6 2078、kaoyan 3992）
  - `POST /sync/events`：批量 FIFO、`eventId` 幂等（同 payload 返回原 receipt，不同 payload → `IDEMPOTENCY_CONFLICT`）、`clientSeq` 连续性（缺口 → `SEQUENCE_GAP`）、同词 `baseProgressVersion` 冲突 → `CONFLICT`、词不存在 → `WORD_UNAVAILABLE`；APPLIED 时同事务写进度/日志/错题/日统计/积分并分配 revision
  - `GET /sync/state`、`GET /sync/changes?cursor=`（签名游标、20 revision/页、checkpoint）
  - 表：`mobile_catalog_state`、`mobile_catalog_word_ids`、`mobile_sync_heads`、`mobile_review_events`、`mobile_vocab_changes`；`user_word_progress` 增加 `progress_version/last_applied_event_id`
- 实测（`scripts/mobile-sync-test.mjs`）：2 事件 APPLIED、retry 返回相同 receipts、payload 冲突 409、seq 缺口 409、state seq 2/3、changes 1 条后 checkpoint 无新变更。
- **未完成**：移动端 SQLite 本地库/outbox/投影、快照（snapshots）接口、目录 epoch 变更与删词流程、500 事件性能与故障注入。

## M1 Capacitor 工程（本轮新增）
- 已安装并锁定 **Capacitor 9.0.0**（core/android/ios/cli，精确版本）。
- 已生成原生工程：`web/android/`（72 文件）、`web/ios/`（36 文件，Swift Package），`cap copy` 成功将 `dist` 资源复制进两端工程。
- 根命令已加入：`mobile:web:build`（校验并注入 `VITE_APP_TARGET=native`/HTTPS origin）、`mobile:sync`、`mobile:android:open`、`mobile:ios:open`、`mobile:android:debug`、`mobile:ios:debug`。
- ⚠️ 仍无法产出 APK/IPA：缺 Android SDK/JDK 与 macOS/Xcode；原生 TTS、Keychain/Keystore 插件与真机验证未开始。

## M3 服务端快照（本轮新增）
- `POST /sync/snapshots`：物化当前用户词汇进度快照（15 分钟有效）
- `GET /sync/snapshots/:id?cursor=`：500 行/页、`nextPageCursor`、末页返回 `checkpointCursor`
- 实测：快照 63 行完整返回、checkpoint 后 `changes` 为 0；跨客户端同词冲突返回 `CONFLICT`。

## M4 平台能力与一致性（本轮新增）
- **TTS 适配层** `web/src/platform/tts.ts`：优先原生 `TextToSpeech` 插件，缺失时回退 `speechSynthesis`；词卡发音与听力播放统一走适配层（不再直接依赖浏览器 API）。
- **本地提醒** `web/src/platform/notifications.ts`：Capacitor `LocalNotifications` 优先（每日固定时间、账号退出取消）；Web 仅保存偏好并提示“安装 App 后生效”。设置页新增「每日学习提醒（App）」开关/时间。
- **Web 与 App 一致性**：Web 旧评分 `/api/vocab/:id/review` 现在也推进 `progress_version` 与用户 `revision` 并写入 `mobile_vocab_changes`，App 增量拉取可见 Web 的评分。
- 验证：Web 评分后 `sync/state` revision 3→4，`sync/changes` 包含该 wordId；设置页提醒卡渲染正常。

## M4 响应式与触达（本轮新增）
- 导航断点改为 **lg(1024px)**：手机/平板（<1024）使用顶部栏 + 底部 5 Tab，不再强制 256px 侧栏；桌面 ≥1024 显示侧栏。
- 触控与输入：`.btn` 最小高度 44px；`.input` 字号 16px（避免 iOS 自动缩放）；底部导航项最小高度 52px。
- 设置页新增「全部功能」入口网格（测评/模考/语法/错题/英译汉/语料/社区/行业词包/词连句/听力/口语/规划/积分/数据），底部 5 Tab 之外的模块均可到达。
- ego-browser 视口验证：768×900 平板（aside=none、header=block、bottom=block）、390×844 手机（aside=none、header=block、「全部功能/每日提醒」均可见）。

## M2 客户端离线（本轮新增，Web 回退实现）
- 新增 `web/src/offline/`：
  - `store.ts`：账号隔离的本地存储抽象（Web 回退 localStorage；原生后续替换 SQLite 插件）
  - `packs.ts`：词包下载（packs→manifest→分片）并本地保存（约 3992 词/考研）
  - `service.ts`：离线会话、评分 outbox、本地投影、同步 worker（push `/mobile/v1/sync/events`、应用 receipts/currentProgress、更新 expectedSeq）
- 新增页面 `/offline-vocab`（离线背词 B 实验）：下载/更新词包 → 开始学习 → 四档评分本机立即翻词（显示待同步）→「立即同步」。
- 端到端实测（ego-browser）：下载 **3992 词** → 评分 2 次（待同步 2）→ 同步后 **待同步 0**，服务端返回 **APPLIED,APPLIED**。
- **未完成**：原生 SQLite 事务/迁移、完整 SRS 本地投影与 due、outbox 崩溃恢复、冲突可见化、词包删除/更新 epoch 流程。

## 下一阶段（建议顺序）
- M1 剩余：安装 Capacitor 依赖并 `cap add android`（需 Android SDK）、`cap add ios`（需 macOS）；原生 TTS/安全存储插件选型与桥接。
- M2/M3：SQLite/词包/outbox/同步服务（数据附录协议）。
- M4：提醒、平板/键盘/返回适配、全部在线模块回归。
- M5：真机矩阵、签名 APK/IPA、安装/升级/续签/回滚手册。

## 待用户/环境提供
- Android 构建机（Android Studio/SDK/JDK）或可用 CI；Android release keystore 与保管人。
- macOS + Apple Developer Program（Ad Hoc）与目标设备 UDID，用于 iOS 签名安装。
