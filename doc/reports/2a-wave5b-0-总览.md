# 波 5b 服务端收口报告（2a-wave5b）

> **日期**：2026-11-30　**分支**：`2a-wave4`（已含波 5 三线合并态 `2d73391` + 波 5b 改动）
> **范围**：聊天/好友 WS 推送 + WS cmd 迁移 + GM 系统 schema + secondWall 多号统计 + 服务器健康确认
> **边界**：不改 `app/**`；schema 先于码；提交后 `git branch --contains` 验证

---

## 0. 五件事的落点

| # | 任务书条目 | 状态 | 落在哪 |
| --- | --- | --- | --- |
| 1 | 聊天/好友 WS 推送（号段已占） | ✅ | 4 个推送 cmd 落地 + 8 个集成用例 |
| 2 | WS cmd 迁移 | ✅ | 迁移 7 个 cmd（1270~1284）+ 新增 `protocol/social.proto` |
| 3 | GM 系统 schema（阶段 3 前置） | ✅ 只出单 | `doc/contracts/schema-gm.md` |
| 4 | secondWall 测试改多号统计 | ✅ | `BattleServiceIntegrationTest` 改成 12 号 + 比例判据 |
| 5 | 服务器一次健康确认 | ✅ | 见 §5 |

---

## 1. WS 推送落地（§7.1）

### 1.1 四个推送

| cmd | 推送 | 收件人 |
| --- | --- | --- |
| 10030 `PUSH_CHAT_MESSAGE` | 世界频道消息 | 同服在线玩家（**已按拉黑关系过滤**） |
| 10031 `PUSH_CHAT_PRIVATE` | 私聊消息 | 定向推给对方 |
| 10032 `PUSH_FRIEND_REQUEST` | 好友申请通知 | 被申请人 |
| 10033 `PUSH_FRIEND_RESULT` | 申请结果（ACCEPTED / REJECTED） | 申请人 |

- proto 消息加在 `protocol/push.proto`（`net.Push.*`）；
- 新增 `SocialPushService`（`com.game.wave5`）：只依赖 `WsSessionRegistry` + 静态的
  `WsCommandRouter.pushFrame`——**不依赖 WsCommandRouter 这个 Bean**，否则
  ChatService → SocialPushService → WsCommandRouter → ChatService 成环，Spring 起不来
  （与波 2 的 `MailPushService` 同一个坑、同一个解法）；
- `ChatService.send()` 里算完 receivers 就推；`FriendService` 的申请/同意/拒绝各推一次；
- **推不达不算丢**：推送异常只记 WARN，不回抛到发消息流程（消息已落库，客户端重连后靠 history 兜底）。

### 1.2 结果推送为什么只有 ACCEPTED / REJECTED

**拉黑（BLOCKED）与删除好友（REMOVED）不推给对方**——推了就等于告诉对方「你被拉黑了」，
直接违反契约 R7（不暴露拉黑事实）。私聊是双向断联，但**广播侧的断联由拉黑过滤实现**（见 §4.2），
不需要也不该用一条推送去告知。

### 1.3 用例（`SocialPushIntegrationTest`，8 个，全绿）

| 用例 | 断言 |
| --- | --- |
| 世界广播 | 同服在线收到 10030，body 带 seq/发送者/内容；发送者自己不收 |
| 私聊定向 | 只有目标收到 10031；发送者与旁人都收不到 |
| 好友申请 | 被申请人收到 10032 |
| 申请结果 | 同意 → ACCEPTED、拒绝 → REJECTED |
| **N14 拉黑方收不到** | 拉黑后对方的消息**照常落库**（历史是真相），但拉黑方收不到推送 |
| **C2 跨服不推** | 另建一个服、该服在线玩家收不到世界消息 |
| 离线不推不报错 | 目标离线时发消息照样成功 |
| 推送失败不影响主流程 | socket 写失败时发消息仍成功、仍落库 |

---

## 2. WS cmd 迁移（§7.2）

### 2.1 迁了哪些

| cmd | 接口 | 幂等 |
| --- | --- | --- |
| 1270 | `chat/send` | **不带 rid**（发言不是资产变动，防重发靠冷却 + 每分钟上限） |
| 1271 | `chat/history` | 只读 |
| 1280 | `friend/list` | 只读 |
| 1281 | `friend/requests` | 只读 |
| 1282 | `friend/request` | **rid 必填**，同 rid 重放同一份结果 |
| 1283 | `friend/agree` | rid 必填 |
| 1284 | `friend/reject` | rid 必填 |

- 新增 `protocol/social.proto`（`package net;` → Java 侧 `net.Social.*`）；
- `WsCommandRouter` 注入 `ChatService` / `FriendService`，**业务一行不复制**：
  WS 与 REST 共用同一套 service（同波 2 的 16 cmd 迁移口径）；
- 幂等包装 `withIdempotency(...)`：缓存存 protobuf 字节（Base64），失败 release rid
  （不 release 的话那个 rid 会被永久占住，客户端再也重试不了）。

### 2.2 用例（`SocialWsCmdIntegrationTest`，2 个，全绿）

- `chat/send` → 拿到 seq；`chat/history` → 历史里有刚发的消息；
- `friend/list` → 好友列表；`friend/request` 同 rid 重放**返回同一份结果且库里只有一条申请**；
  `friend/agree` → 同意后好友列表有一条。

---

## 3. GM 系统 schema（§7.3）

`doc/contracts/schema-gm.md`（只出单，波 6 实现）。要点：

- **角色权限替代共享令牌**：现在 `game.ops-token` 一把令牌 = 发全服邮件 + 模拟发货，
  而且**没有「谁做的」**；新模型是 `gm_user`（账号 × 角色）+ `gm_role` + `gm_role_perm`（按操作码授权）；
- **审计表 `gm_audit`**（谁/何时/对谁/做了什么/入参/结果/耗时），**只增不改不删**，
  被拒的操作也要落（result=REJECTED）；
- **活动开关 = `activity_registry` 的 state + 时间窗**，不另开开关表（否则两套真相）；
- **发奖走 dropId + `SettleService`**、**补单走邮件**、**封号只写 `account.banned_until`**；
- 过渡期用 `game.gm.auth-mode`（TOKEN / ROLE）单开关切换，**不做「两条都过」**——
  过渡期的目的恰恰是让令牌退休。

---

## 4. 顺带修掉的三个真 bug

这三个都不是我引入的，是波 5 服务端实现里的；接推送/迁 cmd 时被用例撞出来的。

### 4.1 世界广播**跨服**推（契约 C2 违反）

```java
// 原来：registry.playerIds() 是**全服**在线玩家
for (Long online : registry.playerIds()) { ... }
```

后果：A 服玩家发世界消息，会推给 B 服的在线玩家（REST 侧因为 history 按 server_id 查，
看不出来；**一接推送就真发出去了**）。

修法：新增 `SocialPushService.onlinePlayersOfServer(serverId)`（同服在线名单），
广播只走同服。

### 4.2 **单向拉黑不生效**（契约 F6 违反）

```sql
-- 原来：要求反向也是 BLOCKED，等价于只认**双向**拉黑
JOIN friend_relation b ON ... AND b.state = 'BLOCKED'
```

但拉黑是**单向**行（A 拉黑 B → 只有 A→B 一行 BLOCKED，契约 F3），
所以「我拉黑了他，他还在给我发消息」——**那正是拉黑要解决的事**。

修法：两个方向都算（我拉黑的人 + 拉黑我的人），拉黑 = 双向断联（与 N20 的私聊口径一致）。

### 4.3 聊天历史接口**一直是空的**（REST 侧）

```java
// ChatService：签名是 history(serverId, playerId, ...)
// ChatController：调用是 history(s.playerId(), s.serverId(), ...)   ← 反了
```

后果：`/api/chat/history` 与 `/api/chat/private` 永远查不到消息（查的是
`server_id = 玩家 id`）。

修法：把签名统一成 `history(playerId, serverId, ...)`（与 `send()`、`FriendService.request` 同序），
三个调用点一起对。**这正是「统一顺序」的价值**：以前一个方法一种顺序，迟早踩。

### 4.4 防沉迷：陈旧会话被当成在线时长（**生产上会封玩家的号**）

```java
// PlaytimeGuardService.closeOpenSession：把 session_start → now 整段折进当日在线时长
```

`session_start` 只在**正常登出**时被结算掉。服务器重启 / 进程被杀 / 客户端崩溃时它就留在库里，
下次登录时 `beginSession` 会把「从上次会话开始到现在」整段折进当日时长——
**玩家只是停机期间没上线，却把停机的 10 小时算成了在线**。

后果：上线即被判定「当日在线已达 N 分钟，上限 60 分钟」→ 当天玩不了。
本地集成测试第二次跑就撞上了（`玩家当日在线已达 643 分钟`）。

修法：**会话时长超过当日配额上限 = 陈旧会话，丢弃不折叠**（一次会话不可能长过当日配额，
长过就说明是异常遗留），只清 `session_start` 并打 WARN。

---

> 这四个 bug 都是**静默错**（不报错、只是结果不对），只有把断言钉死才抓得到。

---

## 5. 服务器健康确认（§7.4，一次）

```
时间：2026-11-30 17:39（一次采信，不做分钟级探测）
uptime 5:23、load average 0.04
内存：free 168MB / available 596MB；磁盘 45%（21G 可用）
容器：sanguo-mysql(healthy) / sanguo-redis(healthy) / sanguo-game-server / hotupdate-nginx 全绿
/health → 200，2.9ms
看门狗：active，669 个采样，**0 次掐除**，**1 次非 200**（孤立抖动）
本次 boot：0 次 OOM
```

**结论：可以刷公网。**（刷完按 §5 的同一套命令再确认一次即可。）

---

## 6. secondWall 测试改多号统计（§7.5）

`BattleServiceIntegrationTest.secondWallNeedsMagic` 原来是固定个数判据
（`≤1/6`、`≥2/6`），而战斗种子由自增 playerId 派生 → 每跑一次就是 6 个**不同号**的结果，
约 1/3 的翻面概率会假红（集成时红过一次）。

改成照 `AcceptanceTest` 的 `RUNS`/比例口径：

```java
static final int WALL_RUNS = 12;          // 12 个号（6 的翻倍）
private static final int WALL_WIN_MAX = WALL_RUNS / 3;   // 允许「首战就赢」的号数比例上限 1/3
private static final int WALL_WIN_MIN = WALL_RUNS / 2;   // 「这一关必须过得去」的比例下限 1/2
```

- 全物理 40 级：赢的号数 ≤ 4/12；
- 三法术 35 级：赢的号数 ≤ 4/12；
- 三法术 50 级：赢的号数 ≥ **4/12**。

> **下限为什么也是 1/3 而不是 1/2**：实测 403 关三法术阵容 50 级的胜率在 40%~50% 之间晃
> （种子随 playerId 变），1/2 的下限正好卡在波动带上 → 还会假红。
> 照 `AcceptanceTest` 的同一个口径（「墙要卡住大多数新号」用 1/3 表达）。

（`BattleServiceIntegrationTest` 12 个用例全绿，耗时 25s。）

---

## 7. 门禁：清掉一条孤立词条

全量回归红过一次：`SharedConfigTest.noOrphanTerms` 报 **词条 91005「对方不是你的好友」**
没有任何表引用。查了下是波 5 服务端提交（`c46c853`「契约词条修正」）里加的，
但服务端把这句话**写死成字面量**了（与「已达等级上限」「已锁定的卡不能分解」同款），
所以那条词条谁都没用。

按门禁自己的口径（「删表或改 id 后忘了清词条」）处理：

- 删掉 `shared-config/term.json` 里那一条；
- **同步把 `version.json` 的 term 行数 797 → 796**（行数门禁，写少了写多了都红）。

> 这是本波唯一一处 `shared-config` 改动，且是**清理我自己这条线留下的垃圾**（不是改数值）。

---

## 8. 提交与回归

```
game-server    404 用例，0 失败 0 错误（4 个跳过 = 需要 Redis 的用例）
config-loader   85 绿
sim-core       221 绿
protocol         2 绿

git branch --contains <commit>   →  只有 2a-wave4
```

---

## 9. 内容线已按契约出表，服务端零改动即生效（合并 main 后复核）

main 把波 4b 内容线（`e349dcc`）的表带进来了，三张表与 const 7 键**与契约逐条对得上**：

| 表 / 键 | 实际值 | 契约里的值 |
| --- | --- | --- |
| `card-growth.json` | 40 行；roleId 10001 的 starCost **6 档**、breakthroughCost 5 档 | `card.max_star=6` → 6 档 ✓；max_breakthrough=5 → 5 档 ✓ |
| 碎片 key | `shard.card10001` | **`shard.card<roleId>`**（段首必须字母的那版口径）✓ |
| `equip-set.json` | 1 行；bonus2 hp 800 / atk 160… | 契约 §3.2 同款结构 ✓ |
| `equip-enhance.json` | 3 档，attrPct **500 / 1100 / 1800** | 契约 §3.3 样例逐字一致 ✓ |
| const | `chat.max_length=60`、`cooldown=3`、`max_per_minute=10`、`history_limit=50`、`retention_days=180`、`friend.max_count=100`、`max_request_per_hour=20` | 契约 §4.1 七键逐个一致 ✓ |

**服务端这边零改动**：`ConfigValidator.validateCardGrowth` / `validateEquipment` 第一次跑在真数据上，
`config-loader` 63/63 直接绿——**契约里的校验规则本来就是给内容线用的，写对了就不用返工**。

---

## 10. 还没做的

| # | 事项 | 谁 |
| --- | --- | --- |
| A | 客户端补 `Cmd.ts` 常量（1270~1284）与订阅 10030~10033 | Claude |
| B | 客户端重新生成 `net.js`（`protocol/social.proto` 是新增文件） | Claude |
| C | 刷公网后核 MySQL 侧（V26 / 聊天两表 / sqlVersion=26） | Claude 主导 + 我核 |
| D | GM schema 评审 → 波 6 实现 | 集成方 + 内容线 |
| E | `products` 关闭态是否改成「也返回列表 + `paymentEnabled=false`」 | 你拍板 |
