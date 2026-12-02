# API 路由请求覆盖

运行 mx5j1hc0。源码声明路由 107；发起请求 107；收到2xx/3xx的路由 106。HTTP 请求 557。

此处“覆盖”只表示向该路由模式发起过HTTP请求，不代表功能通过。实际业务结果以本轮逐例断言为准；真实支付通知在无配置本地环境只验证拒绝路径。

|方法|路由|请求数|2xx/3xx|4xx/5xx|状态分布|
|---|---|---|---|---|---|
|POST|/api/auth/send-code|7|4|3|200:4, 400:1, 409:1, 429:1|
|POST|/api/auth/register|9|3|6|200:3, 400:6|
|POST|/api/auth/login|15|12|3|200:12, 400:1, 401:2|
|POST|/api/auth/refresh|6|1|5|200:1, 401:5|
|POST|/api/auth/logout|1|1|0|200:1|
|GET|/api/auth/me|10|8|2|200:8, 401:2|
|PUT|/api/user/profile|9|7|2|200:7, 400:1, 401:1|
|POST|/api/user/onboarding|2|1|1|200:1, 401:1|
|GET|/api/vocab/list|8|6|2|200:6, 400:1, 401:1|
|GET|/api/vocab/due|10|8|2|200:8, 400:1, 401:1|
|GET|/api/vocab/:id|9|3|6|200:3, 401:1, 404:5|
|POST|/api/vocab/:id/review|27|24|3|200:24, 400:1, 401:1, 404:1|
|GET|/api/vocab-progress/stats|3|2|1|200:2, 401:1|
|GET|/api/practice/writing/prompts|6|5|1|200:5, 401:1|
|POST|/api/practice/writing/grade|10|4|6|200:4, 400:2, 401:1, 403:1, 429:2|
|GET|/api/practice/writing/history|8|6|2|200:6, 400:1, 401:1|
|POST|/api/practice/sentence|10|5|5|200:5, 400:1, 401:1, 403:1, 404:1, 429:1|
|GET|/api/practice/sentence/history|3|1|2|200:1, 400:1, 401:1|
|GET|/api/stats/overview|2|1|1|200:1, 401:1|
|GET|/api/stats/daily|3|1|2|200:1, 400:1, 401:1|
|POST|/api/coach/chat|8|4|4|200:4, 400:1, 401:1, 403:2|
|GET|/api/tools/dict|3|1|2|200:1, 401:1, 404:1|
|POST|/api/tools/grammar|3|1|2|200:1, 400:1, 401:1|
|GET|/api/kb/search|3|2|1|200:2, 401:1|
|GET|/api/coach/history|2|1|1|200:1, 401:1|
|GET|/api/system/status|2|1|1|200:1, 401:1|
|GET|/api/listening/list|8|6|2|200:6, 400:1, 401:1|
|POST|/api/practice/speaking/reply|6|4|2|200:4, 400:1, 401:1|
|POST|/api/practice/speaking/feedback|4|1|3|200:1, 400:1, 401:1, 403:1|
|GET|/api/practice/speaking/history|2|1|1|200:1, 401:1|
|POST|/api/plan/generate|4|2|2|200:2, 401:1, 403:1|
|GET|/api/plan/current|6|5|1|200:5, 401:1|
|GET|/api/rewards/summary|4|3|1|200:3, 401:1|
|GET|/api/usage/summary|2|1|1|200:1, 401:1|
|POST|/api/rewards/checkin|4|3|1|200:3, 401:1|
|GET|/api/rewards/mall|2|1|1|200:1, 401:1|
|POST|/api/rewards/redeem|7|4|3|200:4, 400:2, 401:1|
|POST|/api/member/upgrade|3|1|2|200:1, 400:1, 401:1|
|GET|/api/rewards/invite|4|3|1|200:3, 401:1|
|GET|/api/rewards/member-plans|2|1|1|200:1, 401:1|
|POST|/api/rewards/membership|3|1|2|200:1, 400:1, 401:1|
|GET|/api/assessment/start|7|6|1|200:6, 401:1|
|POST|/api/assessment/submit|6|2|4|200:2, 400:1, 401:1, 404:2|
|GET|/api/mock/list|7|6|1|200:6, 401:1|
|GET|/api/mock/attempts|2|1|1|200:1, 401:1|
|GET|/api/mock/:id|6|5|1|200:5, 404:1|
|POST|/api/mock/:id/submit|3|2|1|200:2, 401:1|
|GET|/api/predict|3|2|1|200:2, 401:1|
|GET|/api/profile/summary|2|1|1|200:1, 401:1|
|GET|/api/grammar/graph|3|2|1|200:2, 401:1|
|GET|/api/grammar/:id|20|18|2|200:18, 401:1, 404:1|
|POST|/api/grammar/:id/submit|4|2|2|200:2, 401:1, 404:1|
|GET|/api/wrong/list|11|10|1|200:10, 401:1|
|POST|/api/wrong/:id/resolved|3|2|1|200:2, 401:1|
|POST|/api/wrong/:id/retry|5|2|3|200:2, 401:1, 404:2|
|GET|/api/recommend|2|1|1|200:1, 401:1|
|POST|/api/plan/apply-recommend|6|5|1|200:5, 401:1|
|GET|/api/notifications|9|8|1|200:8, 401:1|
|POST|/api/notifications/:id/read|5|4|1|200:4, 401:1|
|GET|/api/practice/etoc/prompts|4|3|1|200:3, 401:1|
|POST|/api/practice/etoc/grade|4|1|3|200:1, 400:1, 401:1, 403:1|
|GET|/api/practice/corpus|3|2|1|200:2, 401:1|
|GET|/api/words/:id|3|1|2|200:1, 401:1, 404:1|
|GET|/api/community/feed|12|10|2|200:10, 400:1, 401:1|
|POST|/api/community/posts|10|8|2|200:8, 400:1, 401:1|
|POST|/api/community/posts/:id/like|5|3|2|200:3, 401:1, 404:1|
|DELETE|/api/community/posts/:id|8|7|1|200:7, 401:1|
|GET|/api/community/groups|4|3|1|200:3, 401:1|
|POST|/api/community/groups/:id/join|4|2|2|200:2, 401:1, 404:1|
|GET|/api/community/leaderboard|2|1|1|200:1, 401:1|
|GET|/api/packs|2|1|1|200:1, 401:1|
|GET|/api/packs/:id|10|8|2|200:8, 401:1, 404:1|
|POST|/api/packs/words/:wid/learn|4|2|2|200:2, 401:1, 404:1|
|GET|/api/admin/overview|2|1|1|200:1, 403:1|
|GET|/api/admin/users|3|1|2|200:1, 400:1, 403:1|
|POST|/api/admin/users/:id/role|4|2|2|200:2, 403:1, 404:1|
|GET|/api/admin/users/:id|4|2|2|200:2, 403:1, 404:1|
|POST|/api/admin/users|12|8|4|200:8, 400:2, 403:1, 409:1|
|PUT|/api/admin/users/:id|3|1|2|200:1, 403:1, 404:1|
|DELETE|/api/admin/users/:id|6|3|3|200:3, 400:1, 403:1, 404:1|
|GET|/api/admin/orders|3|1|2|200:1, 400:1, 403:1|
|GET|/api/admin/content|4|2|2|200:2, 403:2|
|GET|/api/admin/words|4|2|2|200:2, 400:1, 403:1|
|POST|/api/admin/words|4|1|3|200:1, 400:1, 403:1, 409:1|
|PUT|/api/admin/words/:id|4|1|3|200:1, 400:1, 403:1, 404:1|
|DELETE|/api/admin/words/:id|4|3|1|200:3, 403:1|
|POST|/api/admin/words/import|3|1|2|200:1, 400:1, 403:1|
|GET|/api/admin/datasets|2|1|1|200:1, 403:1|
|GET|/api/admin/datasets/:id/words|9|7|2|200:7, 400:1, 403:1|
|DELETE|/api/admin/datasets/:id|8|5|3|200:5, 400:1, 403:1, 404:1|
|POST|/api/admin/datasets/import|10|5|5|200:5, 400:4, 403:1|
|GET|/api/admin/posts|3|1|2|200:1, 400:1, 403:1|
|POST|/api/admin/posts/:id/hide|4|2|2|200:2, 403:1, 404:1|
|DELETE|/api/admin/posts/:id|2|1|1|200:1, 403:1|
|GET|/api/admin/site|3|2|1|200:2, 403:1|
|POST|/api/admin/site|3|1|2|200:1, 400:1, 403:1|
|PUT|/api/admin/site/:id|4|2|2|200:2, 403:1, 404:1|
|DELETE|/api/admin/site/:id|2|1|1|200:1, 403:1|
|GET|/api/payments/products|1|1|0|200:1|
|POST|/api/payments/orders|7|4|3|200:4, 400:2, 401:1|
|GET|/api/payments/orders/:id|3|1|2|200:1, 404:2|
|POST|/api/payments/mock-pay|6|3|3|200:3, 401:1, 404:2|
|POST|/api/payments/notify/wechat|1|0|1|400:1|
|POST|/api/payments/notify/alipay|1|1|0|200:1|
|GET|/api/payments/return/alipay|1|1|0|302:1|
|GET|/api/health|1|1|0|200:1|
|GET|/api/site|6|6|0|200:6|