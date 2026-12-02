# 管理后台 UI 自动化重跑

`e2e-admin-ui.mjs` 是自包含的 Ego Lite 浏览器脚本。修复后整合版已实际执行：**41项通过、0失败、0跳过**，见 `artifacts/e2e-admin-ui/20261202023853-523828/summary.json`。修复前分轮结果为40用例、31通过、9失败，仍保留原始证据；前后结果不混算。

## 前置条件

1. 安装并打开 Ego Lite；先运行 `ego-browser skill`，按当前版本指南连接。
2. 使用专用、可丢弃 PostgreSQL 数据库 `bft_e2e_20261202` 启动本地后台 `http://127.0.0.1:4410`，并先完成前端构建。隔离启动器是 `artifacts/e2e-20261202/start-local.mjs`；它需要先准备专用数据库，并应仅在测试启动器注册 `GET /api/e2e/environment` 返回 `{"kind":"bft-isolated-e2e","database":"bft_e2e_20261202"}`。产品服务不应添加该路由。
3. 本地管理员为 README 中的 `admin@bft.com` / `admin123456`；关闭外部 SMTP、AI 和真实支付配置。runner 固定使用 loopback `4410`，先要求上述环境标识与数据库名称完全匹配，再检查 AI/SMTP 均关闭；标识缺失、重定向或配置不符会在创建浏览器空间前拒绝执行。预检及脚本自身的读取 fetch 均使用 `redirect: 'error'`。
4. 暂停其他使用同一 `127.0.0.1` 的浏览器测试。Cookie 跨端口共享；runner 会通过界面退出已有登录再真实登录管理员，因此会更新共享管理员的会话和登录元数据。管理员发布测试帖也可能产生积分、行为日志及派生统计变化；变化范围不限于带唯一前缀的资源，必须使用可丢弃数据库。

在 PowerShell 执行：

```powershell
node --check scripts/e2e-admin-ui.mjs
ego-browser nodejs -e "await import('file:///D:/Git_Ku/British-flow-through/scripts/e2e-admin-ui.mjs')"
```

如仓库路径变化，修改导入文件 URL；不要直接 `node scripts/e2e-admin-ui.mjs`，因为 `taskSpace` 由 Ego Lite runtime 提供。

## 行为与输出

- 独立运行时创建自己的TaskSpace并在正常结束时关闭；根任务可通过 `globalThis.bftE2eContext={spaceId,page}` 显式提供同一任务的页面，统一收尾。不依赖 `artifacts` 目录中的 helper。遇明确的用户接管、ownership 或空间停用/未分配错误，立即记录 `CONTROL_STOP` 并停止，不截图、不继续操作、不 finish，等待用户返还控制；其他未处理的 runner 错误也保留空间供检查，不 finish。
- 每次生成时间戳和随机后缀，用户邮箱、两种数据集、词条、公告、帖子均带本次唯一前缀；只有本次创建的资源可执行删除。共享管理员的登录/退出/发布动作还会更新会话、元数据、积分和统计，不能把数据变化范围称为“只有前缀资源”。
- 覆盖实际登录、六个 Tab、用户创建/搜索/详情/编辑/角色、CSV/JSON 文件上传预览、模板真实下载、公告编辑启停/公开联动、本人帖子隐藏恢复/feed联动、DELETE确认与持久结果、弹窗 Escape/焦点/语义。新增了 CSV 数据集删除独立断言，共最多 41 个 UI 用例。
- 已知目标分丢失、DELETE 方法缺失、弹窗键盘问题照常记 FAIL；没有期望失败后改判 PASS。前置数据未创建成功的依赖用例记 SKIP，运行环境异常另记 FAIL。
- 每次社区隐藏、恢复或删除前重新按本次前缀搜索并保存快照，读取 `/api/admin/posts?q=<prefix>` 严格校验唯一记录的 ID、完整正文与作者，按钮限定于完整正文对应的唯一卡片。作者搜索无论断言成功或失败都在 `finally` 恢复该前缀；恢复失败则跳过删除，不依赖遗留搜索状态或使用全局“删除”按钮。
- 每项即时写入 `artifacts/e2e-admin-ui/<runId>/results.jsonl`，并保存 `summary.json`、`fixtures.json`、快照、失败截图、模板下载、CSV/JSON 输入文件。记录不输出 token/cookie/devcode；API读取仅用于真实界面动作后的断言。
- UI删除成功会清除对应测试对象；失败则保留隔离库中的对象和故障证据，脚本不会用后台API替代清理。仅在运行全部完成后由维护者处理可丢弃数据库。
- 存在 FAIL、SKIP 或环境错误时设置非零退出码。截图是证据产物，脚本本身未执行图像视觉审阅；订单页面当前没有搜索入口，未将其宣称为覆盖。
