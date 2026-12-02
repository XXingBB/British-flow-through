# 本地真实浏览器回归脚本

脚本：[e2e-ui.mjs](e2e-ui.mjs)。仅在隔离本地平台上执行，通过 Ego Lite 的浏览器 SDK 操作真实页面。独立运行时新建自己的TaskSpace并正常结束时关闭它。根任务可通过 `globalThis.bftE2eContext={spaceId,page}` 显式提供当前任务的页面，统一收尾；脚本不会自行接管其他任务。用户接管、空间失去控制或顶层异常时保留空间，见后文。

## 当前验证程度

2026-12-02已执行并通过：

```powershell
node --check scripts/e2e-ui.mjs
```

**整合 runner 已于修复后实际执行，90项通过、0失败、0跳过**，见 `artifacts/e2e-ui/2026-12-02T02-40-27-875Z-zy7v0/summary.json`。最早的分轮缺陷证据仍保留在 `artifacts/e2e-20261202/`；不要将修复前后结果混算。后续修改应重新执行，不能仅凭本次结果宣称未来版本通过。

## 准备隔离服务

1. PostgreSQL隔离库及词库fixture需已准备好。本次验收使用`bft_e2e_20261202`，主应用原库不作为目标。
2. `web/dist`须为当前构建版本；可单独执行`pnpm build`。Vite构建不替代TypeScript检查。
3. 独立终端启动**最新版**本地测试launcher（需要提供测试专属`/api/e2e/environment`身份接口）：

```powershell
node artifacts/e2e-20261202/start-local.mjs
```

该launcher固定监听127.0.0.1的4400/4410，AI和SMTP禁用，微信和支付宝均为沙箱。数据库准备属于launcher前置，不由浏览器runner创建、清空或迁移。

runner在新建浏览器空间之前读取`/api/e2e/environment`、`/api/health`与`/api/payments/products`，必须同时满足：环境`kind='bft-isolated-e2e'`且数据库身份`database='bft_e2e_20261202'`、服务正常、`aiEnabled=false`、`smtp=false`、微信/支付宝provider均false。缺少测试身份接口、误连普通本地库或任一条件不满足时，记录PRE01失败并停止启动浏览器。仅端口为4400不足以通过fixture gate。

Ego Lite需已启动且`ego-browser skill`能完整打印使用指南。普通沙箱无法连接bootstrap时应申请运行本机ego-browser的权限，不要换浏览器绕过。

## 单命令执行

PowerShell从任何目录执行以下命令（当前项目绝对路径）：

```powershell
ego-browser nodejs -e "await import('file:///D:/Git_Ku/British-flow-through/scripts/e2e-ui.mjs')"
```

遵循Windows Ego指南：入口只做一行file import，不将中文/多行脚本塞入`-e`，不用`Get-Content`管道。

每次运行自动生成唯一的`ui-<时间戳>-<随机串>@example.test`账号、唯一昵称/帖子和独立输出目录。密码仅为本地测试固定值，脚本没有在JSON结果输出密码。注册使用当前UI的开发验证码自动填入行为，必须是SMTP禁用的隔离模式。

预计几分钟，具体取决于浏览器交互和截图速度。写作与英译汉共用同一个5.3秒节流桶，词连句/口语反馈/规划亦遵守至少5.3秒调用间隔，不通过重试绕过频控。

## 覆盖内容

- 官网内容、空登录表单、唯一测试学员真实注册、3步onboarding。
- 引导“稍后再说”无效的失败回归。
- 词卡四档评分逐个前进；词连句3步反馈以及只交段落误报整套完成。
- 写作5词门槛、评分/批注/参考译文；英译汉评分/参考；三类语料过滤。
- 全部15道能力测评、写作与报告；托福模考15选择题+写作、未答确认取消、分项成绩。
- 模考最佳成绩即时刷新失败回归。
- 社区发帖、点赞/取消、本人删除、排行榜、小组加入/退出。
- 听力口音偏好及字幕遮挡失败回归；只读文本口语多轮与反馈、换场景残留输入。
- 计划生成与至少7个可操作任务检查；规则兜底生成空任务应继续FAIL。
- 微信周套餐沙箱+150、支付宝月套餐沙箱+500的真实UI下单/模拟支付；后端只读余额校验精确增量。
- 普通学员admin守卫、退出、受保护路由回登录、再次登录/刷新恢复。
- 375×812、320×700、768×1024各18学习路由的实际内容和全页宽度；5个手机底部Tab真实点击。
- 严格内部裁切断言：375积分复制、320雷达/统计、320首页卡片、320通知浮层。
- 设置可访问标签、隐藏教练焦点、Escape关闭、写作草稿丢失的失败回归。

没有执行管理员CRUD（见另一个`e2e-admin-ui.mjs`）、真实语音/麦克风、真实支付、外部邮件/AI、Safari/iOS真机或安装到主屏幕。此runner**不包含PWA完全离线测试**，不改变service worker或网络行为。原分轮PWA报告在`artifacts/e2e-20261202/responsive-report.md`，其SW独立target断网限制仍如实保留。

测评/模考固定选择每题第一项，只用于走通和判分反馈，并不是全对分数oracle。

## 网络和已有会话

- 目标常量仅有`http://127.0.0.1:4400`和`http://127.0.0.1:4410`，没有环境变量目标覆盖或线上默认值。
- 程序构造的导航固定loopback；Node只读预检校验URL并使用`redirect:'error'`。
- **仅限定脚本导航和测试服务器外部配置禁用，无网络沙箱隔离。** 不拦截浏览器请求、不注入CSP、不替换点击处理、不绕过service worker。页面资源或应用自身的外部请求不由该脚本强制隔离；需保持受测本地fixture及AI/SMTP/支付外部配置禁用。
- 脚本没有外部URL测试目标，也不会点击外部链接。运行中无新增console采集或其他改变产品行为的注入。
- 浏览器profile可能保留此前本地会话。脚本会通过**真实设置页退出按钮**退出已有已引导学员，再注册新账号；不会直接清cookie/localStorage。若遇到已有未引导用户且UI无退出入口，将记录前置失败，不绕过存储限制。
- 新建TaskSpace并不必然代表独立浏览器profile；因此此脚本不要与另一个同origin本地会话验收并发运行。修复回归使用同任务共享空间中的独立页面，按顺序执行登录和退出操作。

## 结果与失败规则

每次输出在：

```text
artifacts/e2e-ui/<UTC时间戳>-<随机串>/
  results.jsonl
  summary.json
  layout-320-*.json
  layout-375-*.json
  layout-768-*.json
  <失败ID>.txt
  screenshots/<失败ID>.png
```

每条断言结束立刻追加JSONL，不failfast。失败会采集当前页面全快照和截图，继续独立用例；若注册/引导前置失败，依赖学员的用例记SKIP。模考返回列表、社区本人删除及口语换场景分别要求其前置流程成功，避免把上游故障误当独立产品失败。结果字段：`id/name/status/ms/detail`或`error`，已知缺陷另带`knownIssue:true`。**knownIssue绝不转成PASS或XFAIL**；仍然是FAIL，修好后同一个断言才会变绿。

54条路由VIEW断言的PASS只证明实际内容渲染、正确viewport、全页无横溢。内部裁切用MOBILE02/03/03B/04严格单独测试；不要以粗VIEW PASS覆盖严格FAIL。

summary内有PASS/FAIL/SKIP数量、创建账号邮箱、finish状态、preservedSpace/stopReason和脚本导航origin。存在失败或需保留空间时设置`process.exitCode=1`；Ego CLI对退出码的包装以实际整合验收为准。未捕捉运行异常记RUNNER失败，收尾异常记CLEANUP失败。

收到明确Ego用户接管、space inactive/unassigned或ownership/control丢失的错误时，handler只追加本地`STOPPED`记录，**立刻停止浏览器调用，不截图、不继续下一步，也不finish**。该识别依据错误code和message的明确短语，不调用额外探测/接管API。若这种错误出现在失败取证或正常错误恢复期间，也立即向顶层传播停止。顶层未处理异常使页面状态不确定时同样不finish。空间留给用户处理并返还控制；当前runner不会自动重夺控制或在原进程继续。普通产品断言失败仍记录FAIL、取证并继续其他独立用例。

新账号的业务记录有意保留在隔离库，便于复查。脚本不清数据库；社区删除当前故障时测试帖子也会保留。正常完成才结束本runner创建的空间与标签，控制权停止/顶层异常时保留；本runner不模拟断网，不需要修改网络状态。

## 维护建议

新增/修改断言前先取得页面snapshot或参考源码/已跑脚本的真实定位。关闭的教练不再挂载交互DOM；教练打开时使用`#bft-coach-input`，学习编辑区使用`main textarea`或精确placeholder，避免混淆输入。每个独立Ego CLI调用都会重置viewport；此runner在同一进程中切尺寸，但仍对每次metrics作实际宽度断言。

发现产品修复时保留原断言，不改成允许新旧两种状态。若页面布局/文案有正式变化，更新定位与断言并重跑对应独立步骤，再进行整套验收。
