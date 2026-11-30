# 波 5 集成报告

- 结论：**通过**。WorkBuddy `2c-wave5`（Spine 四肢分层量产 + 社交内容扩表 + 签到合并方案）+ Claude `1b-wave5`（聊天/好友服务端 V26 + 装备分解 + ChatView/FriendsView 客户端）合入 main；3 文件冲突按策略解；合并态 serve **394**、lab **18 runner**、契约 25/25、客户端 58、**验收机器人四墙 12/12**。
- 日期：2026-11-30　main：`2d73391`
- **公网未刷**（本轮 V26 + 聊天好友 + 分解已就绪，等下轮与 WorkBuddy 内容一起刷）

## 1. 合入内容

| 线 | 交付 |
|---|---|
| WorkBuddy `2c-wave5` | **Spine 四肢分层量产**（5 将完整四肢件 + 动作 4→7 个：idle/attack/skill/hit/die/cast_win/enter；单将增量耗时与良品率见 2c-wave5-1）；**社交内容**：const 7 键出 Excel、词条 18945~18968（+816 总）、敏感词 220 条（三类分段）；活动 3 模板参数复核；**签到合并方案**（波 1 SigninService 唯一权威，活动页做适配层——供 Claude 实现）；lab `check-chat-content` runner |
| Claude `1b-wave5`（服务端） | **聊天/好友**：V26 两表（chat_message 含 target_id + friend_relation 有向行）、ChatService（WORLD 广播按拉黑过滤 / PRIVATE 仅好友 / 冷却+频控 Redis 降级 / 敏感词即拒）、FriendService（F1~F11 全语义，N9 不暴露）、REST 全端点 + WS 号段 1270/1280 + PUSH 10030~33、guide CHAT/FRIEND 门；**装备分解**（口径表生效，tier 1~4，已强化返 50%）；集成测试 8 用例 |
| Claude `1b-wave5`（客户端） | ChatView（快捷喊话 6 语 + 5s 轮询）、FriendsView（列表/申请/数字键盘加好友——契约 F9）、LobbyView 社入口 |

## 2. 合并态处理（`8fe5095`）

| # | 问题 | 处置 |
|---|---|---|
| 1 | const/term/version 三文件冲突 | const 取 2c（Excel 权威源，两边 7 键值完全一致）/ term 并集 / version sqlVersion=26 行数按实际重算 |
| 2 | 孤儿词条 91005 | 删除（服务端错误走 msg 未引用）；term.json 经导表工具重生保证 round-trip 字节幂等 |
| 3 | **敏感词库换成 220 条占位**（`POLITICAL_RISK_001` 等），原占位词「违禁」不在册 | 测试改用词表真实词；**⚠️ 合规红线：当前词库无任何真实拦截能力，转 WorkBuddy 下轮必须出真词（见 §5）** |
| 4 | guide 两线两条路：2c 出 `guide-proposal.json` 草案 + runner 断言权威表 6 行；服务端直接落权威表 8 行 | 裁决权威表 8 行（服务端 requireOpen 需要行才能起，GuideDef 白名单已扩）；runner 断言改 8；proposal 转已消费 |
| 5 | `secondWallNeedsMagic` 全量跑红一次 | 随机翻面（const/战斗表零变化，单测 3/3 绿）——非回归；MiniMax 报告过的已知抖动 |

**规矩沉淀**：① 内容线换词库/换表时，服务端测试里的"真实词"引用会断——测试应读词库首行而非写死；② 两线对同一配置各走一路（proposal vs 直接落表）必须有一方明确裁决，runner 断言随之改。

## 3. 门禁终态

| 门禁 | 结果 |
|---|---|
| serve | **394/394**（+8：聊天好友 6 + 分解 2） |
| 验收机器人四墙位 | **12/12**（WorkBuddy 改 const 后墙位未漂） |
| lab | **18/18**（新增 check-chat-content 20 项） |
| 契约 | 25/25（baseline→`2d73391`） |
| 客户端 | 58 |

## 4. 模拟器验证（部分）

实机确认：「聊天」「好友」功能开放弹窗（V26 guide 生效）、大厅「活」按钮显隐（七日实例注册后显示）。**未收尾**：聊天发送/活动页/装备页/Spine 上屏的 UI 级截图——adb tap 坐标漂移，API 级已全验，下轮补。

## 5. 遗留与红线

| # | 项 | 归属 |
|---|---|---|
| R1 | **敏感词库是 220 个占位符，无真实拦截能力**——上线前必须出真词（政治/色情/广告/辱华 ≥200 真词） | **WorkBuddy（红线，下轮必做）** |
| R2 | 签到口径合并：按 2c 方案实现（SigninService 唯一权威 + ActivityService 适配分支） | Claude |
| R3 | 聊天 WS 推送迁移（1270/1280 + PUSH 10030~33 现为占位，客户端轮询） | MiniMax |
| R4 | 模拟器 UI 回归收尾 + 刷公网（V26 + 本轮全部） | Claude |
| R5 | 活动页七日实机（activity_registry 本地已 INSERT SEVEN_DAY_202612 state=1；公网需同样注册或走活动模板 enabled） | Claude + WorkBuddy |
| R6 | Spine 四肢 5 将 → 30 将全量（按 2c-wave5-1 量产方案） | WorkBuddy |

## 6. 协作分工（MiniMax 恢复，三线制）

| 方 | 负责 |
|---|---|
| Claude | 客户端 + 集成 + 部署 + 签到合并 + demo 复验 |
| WorkBuddy | 内容 + lab + Spine（R1 红线优先）|
| MiniMax | 服务端（聊天 WS 推送 / 好友推送 / GM 系统 schema）|
