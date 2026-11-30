# 波 5 · 聊天/好友内容定案（schema-chat-friends.md 的内容线落地）

- 分支：`2c-wave5`（基线 main `9ea5245`）
- 日期：2026-11-30
- 上游契约：`doc/contracts/schema-chat-friends.md` §4 / §9
- 边界：只出内容表与词库；不改 `app/**`、`serve/**`；服务端由 Claude 按契约实现。

## 1. const 新键

| key | value | type | 说明 |
| --- | --- | --- | --- |
| `chat.max_length` | 60 | int | 单条消息最大字数 |
| `chat.cooldown_seconds` | 3 | int | 两次发言最小间隔（秒） |
| `chat.max_per_minute` | 10 | int | 每分钟发言条数上限 |
| `chat.history_limit` | 50 | int | Redis 历史缓存条数 |
| `chat.retention_days` | 180 | int | 聊天落库保留天数 |
| `friend.max_count` | 100 | int | 双向好友数上限 |
| `friend.max_request_per_hour` | 20 | int | 每小时好友申请上限 |

以上数值与契约 §4.1 一致，本波不调参。

## 2. guide 新行

| id | order | feature | stageId | nameTerm | descTerm | tab |
| --- | --- | --- | --- | --- | --- | --- |
| 7 | 7 | CHAT | 201 | 18945 | 18946 | stage |
| 8 | 8 | FRIEND | 201 | 18947 | 18948 | hero |

`guide.json` 权威表本波**不写入**这两行：`config-loader` 的 feature 白名单仍需服务端补 `CHAT`/`FRIEND`，而本波边界禁止改 `serve/**`。内容线把两行放入 `shared-config/guide-proposal.json`（服务端不加载），Claude 更新白名单后由内容线正式导回权威表。

## 3. 词条段位（18945~18968）

| id | zh | type | 用途 |
| --- | --- | --- | --- |
| 18945 | 世界频道 | FEATURE_NAME | CHAT 功能名 |
| 18946 | 与世界上的主公交流，发言需遵守礼仪与内容规范。 | GUIDE_DESC | CHAT 功能说明 |
| 18947 | 好友 | FEATURE_NAME | FRIEND 功能名 |
| 18948 | 结交好友后可私聊，好友关系需双方同意。 | GUIDE_DESC | FRIEND 功能说明 |
| 18949 | 欢迎来到世界频道，请文明发言。 | TASK_DESC | 世界频道默认欢迎词条 |
| 18950 | 好友申请已发送。 | TASK_DESC | 申请成功提示 |
| 18951 | 已同意好友申请。 | TASK_DESC | 同意提示 |
| 18952 | 已拒绝好友申请。 | TASK_DESC | 拒绝提示 |
| 18953 | 你收到一条好友申请。 | TASK_DESC | 收到申请推送文案 |
| 18954 | 对方同意了你的好友申请。 | TASK_DESC | 申请结果推送（同意） |
| 18955 | 对方拒绝了你的好友申请。 | TASK_DESC | 申请结果推送（拒绝） |
| 18956 | 对方不是你的好友。 | TASK_DESC | 陌生人私聊拒绝 |
| 18957 | 消息包含不合适的内容。 | TASK_DESC | 敏感词命中 |
| 18958 | 说得太快，请稍后再试。 | TASK_DESC | 冷却命中 |
| 18959 | 发得太频繁，请稍后再试。 | TASK_DESC | 每分钟上限命中 |
| 18960 | 对方已经是你的好友。 | TASK_DESC | 重复好友 |
| 18961 | 对方拒绝接收你的好友申请。 | TASK_DESC | 被拉黑时不暴露拉黑事实 |
| 18962 | 没有这条好友申请。 | TASK_DESC | 申请不存在 |
| 18963 | 好友数已达上限。 | TASK_DESC | 双向好友数上限 |
| 18964 | 不能添加自己为好友。 | TASK_DESC | 自加好友 |
| 18965 | 玩家不存在。 | TASK_DESC | 目标不存在 |
| 18966 | 好友关系已解除。 | TASK_DESC | 删除好友 |
| 18967 | 已拉黑该玩家。 | TASK_DESC | 拉黑成功 |
| 18968 | 已解除拉黑。 | TASK_DESC | 解除拉黑 |

所有词条 `exZh` 留空；`type` 均在 `TermDef.TYPES` 白名单内。

## 4. 敏感词库

- 文件：`shared-config/dict/sensitive-words.txt`。
- 规模：从 10 条扩到 220 条（不含注释/空行），满足 ≥200。
- 分段：`# 政治风险占位`、`# 色情低俗占位`、`# 广告/诈骗/导流`。
- 合规口径：政治与色情类使用**占位 token + 中文类目词**，避免把真实敏感内容写入版本库；正式运营词库应由合规团队提供后替换占位段。广告/诈骗类给出可直接使用的中文导流与交易风险词。
- 格式：一行一词；`#` 开头注释；无空行词条；无重复；不写空格（服务端匹配会跳过输入中的空白）。

## 5. lab 门禁

新增 `lab/runners/check-chat-content.cjs`，校验：

1. 7 个 const 键的值/类型；
2. `guide-proposal.json` 中 CHAT/FRIEND 行的 stageId、tab 与词条引用；
3. 18945~18968 词条存在、非空、类型合法；
4. 敏感词 ≥200、无重复、无空白词、三类分段齐全；
5. 欢迎词条 18949 与三条拒绝文案（18956/18957/18961）存在且非空；
6. `wave5-term-refs.json` 覆盖 18945~18968 全部 24 条，避免 `noOrphanTerms` 误报。

`run-all` 从 17 项增至 18 项。
