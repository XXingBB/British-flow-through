# 全平台 E2E 自动化测试报告

- 时间：2026-12-01T08:39:04.353Z
- 环境：https://eng.ynova.xyz
- 用例：69 个，通过 69，失败 0
- 通过率：100%

## 结果总览
- 页面：通过 18 / 失败 0
- API/学员：通过 28 / 失败 0
- API/写操作：通过 18 / 失败 0
- 管理后台：通过 5 / 失败 0

## ✅ 全部用例通过


## 明细
| 结果 | 用例 | 请求 | 状态码 | 耗时 | 备注 |
|---|---|---|---|---|---|
| ✅ | 页面 首页 | `GET /` | 200 | 321ms | SPA 200 |
| ✅ | 页面 登录 | `GET /login` | 200 | 369ms | SPA 200 |
| ✅ | 页面 工作台 | `GET /home` | 200 | 83ms | SPA 200 |
| ✅ | 页面 词汇 | `GET /vocab` | 200 | 85ms | SPA 200 |
| ✅ | 页面 能力测评 | `GET /assessment` | 200 | 83ms | SPA 200 |
| ✅ | 页面 模考 | `GET /mock` | 200 | 86ms | SPA 200 |
| ✅ | 页面 语法图谱 | `GET /grammar` | 200 | 82ms | SPA 200 |
| ✅ | 页面 错题本 | `GET /wrong` | 200 | 86ms | SPA 200 |
| ✅ | 页面 英译汉 | `GET /translation` | 200 | 84ms | SPA 200 |
| ✅ | 页面 语料库 | `GET /corpus` | 200 | 83ms | SPA 200 |
| ✅ | 页面 社区 | `GET /community` | 200 | 81ms | SPA 200 |
| ✅ | 页面 行业词包 | `GET /packs` | 200 | 84ms | SPA 200 |
| ✅ | 页面 听力 | `GET /listening` | 200 | 82ms | SPA 200 |
| ✅ | 页面 口语 | `GET /speaking` | 200 | 83ms | SPA 200 |
| ✅ | 页面 学习规划 | `GET /plan` | 200 | 81ms | SPA 200 |
| ✅ | 页面 写作 | `GET /writing` | 200 | 82ms | SPA 200 |
| ✅ | 页面 数据 | `GET /stats` | 200 | 83ms | SPA 200 |
| ✅ | 页面 设置 | `GET /settings` | 200 | 82ms | SPA 200 |
| ✅ | 健康检查 | `GET /api/health` | 200 | 84ms | ok / seed |
| ✅ | 登录(demo) | `POST /api/auth/login` | 200 | 179ms |  |
| ✅ | 个人信息摘要 | `GET /api/profile/summary` | 200 | 90ms |  |
| ✅ | 学习数据总览 | `GET /api/stats/overview` | 200 | 110ms |  |
| ✅ | 待学词汇 | `GET /api/vocab/due?exam=kaoyan&limit=6` | 200 | 91ms |  |
| ✅ | 单词详情(词典) | `GET /api/words/ky-0001` | 200 | 85ms |  |
| ✅ | 词汇评分-不认识 | `POST /api/vocab/ky-0001/review` | 200 | 111ms |  |
| ✅ | 词汇评分-认识 | `POST /api/vocab/ky-0001/review` | 200 | 111ms |  |
| ✅ | 错题本(词汇) | `GET /api/wrong/list?section=vocab` | 200 | 93ms |  |
| ✅ | 语法图谱 | `GET /api/grammar/graph` | 200 | 86ms |  |
| ✅ | 语法点详情 | `GET /api/grammar/tense` | 200 | 89ms |  |
| ✅ | 语法专项提交 | `POST /api/grammar/tense/submit` | 200 | 97ms |  |
| ✅ | 模考列表(全部) | `GET /api/mock/list` | 200 | 93ms |  |
| ✅ | 模考列表(托福) | `GET /api/mock/list?exam=toefl` | 200 | 90ms |  |
| ✅ | 获取模考卷 | `GET /api/mock/mock-toefl-1` | 200 | 86ms |  |
| ✅ | 模考提交 | `POST /api/mock/mock-toefl-1/submit` | 200 | 2593ms |  |
| ✅ | 分数预测 | `GET /api/predict` | 200 | 90ms |  |
| ✅ | 能力测评-开始 | `GET /api/assessment/start?exam=cet4` | 200 | 159ms |  |
| ✅ | 能力测评-提交 | `POST /api/assessment/submit` | 200 | 3315ms |  |
| ✅ | 写作题库 | `GET /api/practice/writing/prompts` | 200 | 164ms |  |
| ✅ | 写作批改 | `POST /api/practice/writing/grade` | 200 | 3562ms |  |
| ✅ | 英译汉题库 | `GET /api/practice/etoc/prompts?exam=kaoyan` | 200 | 271ms |  |
| ✅ | 英译汉批改 | `POST /api/practice/etoc/grade` | 200 | 2574ms |  |
| ✅ | 词连句批改 | `POST /api/practice/sentence` | 200 | 1748ms |  |
| ✅ | 听力列表 | `GET /api/listening/list?exam=kaoyan` | 200 | 266ms |  |
| ✅ | 口语对练 | `POST /api/practice/speaking/reply` | 200 | 1305ms |  |
| ✅ | 口语反馈 | `POST /api/practice/speaking/feedback` | 200 | 1689ms |  |
| ✅ | AI-BFT 词典工具 | `POST /api/coach/chat` | 200 | 98ms |  |
| ✅ | 语法检查工具 | `POST /api/tools/grammar` | 200 | 878ms |  |
| ✅ | 知识库检索 | `GET /api/kb/search?q=写作怎么提分` | 200 | 92ms |  |
| ✅ | 学习计划-当前 | `GET /api/plan/current` | 200 | 87ms |  |
| ✅ | 学习计划-生成 | `POST /api/plan/generate` | 200 | 4499ms |  |
| ✅ | 推荐写入计划 | `POST /api/plan/apply-recommend` | 200 | 264ms |  |
| ✅ | 通知列表 | `GET /api/notifications` | 200 | 103ms |  |
| ✅ | 社区动态 | `GET /api/community/feed` | 200 | 93ms |  |
| ✅ | 社区发帖 | `POST /api/community/posts` | 200 | 102ms |  |
| ✅ | 社区点赞 | `POST /api/community/posts/3/like` | 200 | 99ms |  |
| ✅ | 社区小组 | `GET /api/community/groups` | 200 | 89ms |  |
| ✅ | 社区排行 | `GET /api/community/leaderboard` | 200 | 90ms |  |
| ✅ | 行业词包列表 | `GET /api/packs` | 200 | 112ms |  |
| ✅ | 行业词包详情 | `GET /api/packs/pack-business` | 200 | 93ms |  |
| ✅ | 词包标记已学 | `POST /api/packs/words/pack-business-0/learn` | 200 | 92ms |  |
| ✅ | 积分摘要 | `GET /api/rewards/summary` | 200 | 111ms |  |
| ✅ | 邀请信息 | `GET /api/rewards/invite` | 200 | 100ms |  |
| ✅ | 会员方案 | `GET /api/rewards/member-plans` | 200 | 90ms |  |
| ✅ | 额度概览 | `GET /api/usage/summary` | 200 | 109ms |  |
| ✅ | 管理员概览 | `GET /api/admin/overview` | 200 | 136ms |  |
| ✅ | 管理员-用户列表 | `GET /api/admin/users?limit=3` | 200 | 101ms |  |
| ✅ | 管理员-词库列表 | `GET /api/admin/words?limit=3` | 200 | 93ms |  |
| ✅ | 管理员-内容统计 | `GET /api/admin/content` | 200 | 425ms |  |
| ✅ | 管理员-站点内容 | `GET /api/admin/site` | 200 | 91ms |  |

## 浏览器 UI 冒烟（ego-browser）

- 17/17 页面渲染通过：工作台/词汇/能力测评/模考/语法图谱/错题本/英译汉/语料库/社区/行业词包/听力/口语/学习规划/写作/积分会员/数据/设置
- 无白屏、无“服务器内部错误”提示

## 未完成 / 部分完成模块（含说明）
| 模块 | 状态 | 说明 |
|---|---|---|
| B05 支付/在线开通 | 未做 | 会员目前用积分开通；微信/支付宝/Stripe 未接入 |
| M01 手机号/第三方登录 | 未做 | 仅邮箱+验证码登录；手机短信、微信/QQ 登录未接 |
| 官方历年真题库 | 未做（版权原因） | 模考为原创模拟卷，非官方真题 |
| 音素级发音评分 | 部分 | 当前为浏览器语音识别+词级对齐(准确度/语速/逐词)，未接专业评测 API |
| M18 知识库检索(RAG) | 部分 | 关键词检索 14 条 FAQ，非向量语义检索 |
| A11 Agent 服务层 | 部分 | 已统一上下文+词典/语法/知识库工具；多工具编排有限 |
| 反作弊(B03) | 部分 | 仅提交频控(5s/每分钟)，无设备指纹/异常分析 |
| 行业词包 D01-D06 | 部分 | 6 行业 × 12 词，内容量有限 |
| 单词卡扩展(M07) | 部分 | word-atlas 覆盖约 5174/11504 词；其余无词族/例句 |
| 管理后台 | 部分 | 基础 CRUD 与概览，无运营报表导出/细粒度权限 |
| 支付相关：积分商城 | 未做 | 原商城已移除，改为邀请/会员积分制 |

## 说明与限制
- 本测试为接口级自动化 + 页面可访问性检查；AI 用例依赖 DeepSeek 网络与额度，单次耗时 2–8s。
- 新注册测试账号拥有免费额度；若同一账号重复跑，可能因月度额度用尽返回 403（属预期额度限制）。
- 语音识别/发音评分依赖浏览器环境，接口测试无法覆盖，需人工在 Chrome/Edge 实测。
