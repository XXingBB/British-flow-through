# 修复后补充回归结果

日期：2026-12-02。真实浏览器仅使用TaskSpace3独立p3，origin `http://localhost:4400`；未操作p1/p2，未清存储/缓存，未改应用文件。结果即时写入`after-fixes/supplemental-results.jsonl`，截图与语义快照同目录。

截至当前共 **19项PASS、0项FAIL**：11项真实浏览器补充回归及8项当前api.ts确定性并发测试。

## 真实浏览器（11项）

| ID | 检查结果 |
|---|---|
| FIX-PWA01 | 在已有会话中真实点击“刷新更新”，新SW激活。缓存仅`bft-e588de720ca31ef9`，无v2/v3/marker，waiting=false |
| FIX-LABEL01 | 登录邮箱/密码和设置昵称/考试/目标/日期各有1个关联label；真实退出再登录成功 |
| FIX-BFT019 | 固定词`cet6-0001 initially` API确认为meta=null，真实打开词典后显示“暂无词典扩展数据” |
| FIX-W03 | 写作显示“10积分/次、当前余额”，没有本月额度/超额度/undefined |
| FIX-BFT007 | 真实写作批改后余额785→775；同页侧栏自动刷新到775，与只读API一致 |
| FIX-DIALOG01 | 教练打开初始焦点输入框，#root inert；9次Tab仍在dialog；Escape卸载dialog、背景恢复、焦点回入口 |
| FIX-PWA02 | 在线reload首页仍登录；缓存身份、/home与/index壳均存在 |
| FIX-PWA03 | Page离线reload仍在/home、保留身份/token，并显示明确“当前离线，已保留登录状态” |
| FIX-PWA04 | 离线真实点击底部“数据”，显示离线错误和可操作“重试” |
| FIX-PWA05 | 恢复网络真实点“重试”，学习数据/雷达成功加载，身份保留 |
| FIX-PWA06 | 根代理停止专用4400/4410服务后，Page再置offline，导航全新未缓存语法深链，成功回退index壳并保留身份/入口/离线提示 |

FIX-PWA06测试URL：`/grammar/passive-voice?offline-probe=mx5ixt6s`。导航前`caches.match=false`，导航后精确URL仍未缓存；由于服务真停，SW自身也无法向本地服务获取新HTML，因此本次证实了通用index回退，补足原报告INCONCLUSIVE项。离线语法网络数据为空但标题和应用入口正常，符合本次断言。

本次Page级离线与服务真停两类试验均在finally恢复offline:false。结束时p3停在上述语法深链，navigator.onLine=true，服务仍由根代理管理，等待根重启后验证恢复。未finish共享TaskSpace。

已视觉检查`FIX-PWA06.png`、`FIX-PWA04.png`、`FIX-BFT007.png`：离线banner/重试可见，写作同页侧栏与费用展示正确。

## api.ts并发测试（8项）

脚本`api-session-regressions.mjs`读取**当前**`web/src/api.ts`，使用本地TypeScript转译后在Node VM中运行；mock fetch、localStorage和事件，不启动浏览器、不访问服务器/数据库、不改产品源码。

| ID | 确认行为 |
|---|---|
| FIX-API01 | 同会话两个并发401只有1次refresh，二者均用新token完成 |
| FIX-API02 | refresh完成后迟到的旧401用当前token重试，不误登出 |
| FIX-API03 | 同会话token轮换期间迟到200仍成功，不误判SESSION_CHANGED |
| FIX-API04 | 切换登录身份后旧请求以SESSION_CHANGED拒绝，不覆盖新token |
| FIX-API05 | 切换身份后旧refresh不能覆盖新token |
| FIX-API06 | refresh500保留凭据，无auth-expired事件 |
| FIX-API07 | transport失败返回NETWORK_ERROR，保留凭据 |
| FIX-API08 | refresh明确401时清理凭据且只发1次auth-expired |

执行命令：`node artifacts/e2e-20261202/after-fixes/api-session-regressions.mjs`，8/8通过。该测试隔离了客户端并发逻辑，不能替代浏览器Cookie跨Tab轮换集成测试。

## 范围

未触发真实麦克风、外部AI/邮件/真实支付或改动现有测试用户余额fixture。只有一次用户授权范围内写作提交，真实扣10积分，数据保留供复查。未做贫积分教练嵌套quota测试，普通Dialog焦点/Escape已验证；嵌套可由根使用独立贫账户验证。
