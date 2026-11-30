# 铁杆三国 · 聊天与好友 schema 提单（Wave 5 启动前置）

> **日期**：2026-11-30　**状态**：待评审（内容线 + 集成方）
> **分支**：`2a-wave4`（服务端线顺手出单，波 5 直接用）
> **范围**：世界聊天 + 好友（申请/同意/拒绝/删除/拉黑/搜索）+ **好友私聊（仅好友之间，离线消息落库）**
> **不在本单**：联盟聊天（随公会 P1）、聊天频道细分、聊天红包、举报流程（原因见 §2）
> **依据**：`doc/00-开发计划.md` §3.3 社交行；`docs/analysis/02-玩法系统分析.md`
> **同波另两份**：`schema-card-growth.md`、`schema-equipment.md`（口径风格一致）

---

## 0. 本单要解决的问题

`00-开发计划.md` §3.3 的 MVP 系统表里，社交一栏还剩三块没做：

> | 社交 | 聊天（世界/联盟）、好友、邮件/公告、**公会**（创建/捐献/技能/联盟 Boss） | 公会战放 P1 |

现状：

| 子系统 | 状态 |
| --- | --- |
| 邮件 / 公告 | ✅ 已做（波 2） |
| 公会 | ⏸ 降 P1（阶段 2 不做） |
| **聊天** | ❌ 没有 |
| **好友** | ❌ 没有 |

**为什么公会不做但联盟聊天仍要留字段**：公会是 P1，联盟聊天是它的下游；
如果这波把 channel 写死成一种，公会落地时就得改表 + 改协议 + 改客户端。
所以本单的 channel 是**枚举字段**，MVP 只实现 WORLD 一个值。

---

## 1. 现状（带 file:line 证据）

| # | 事实 | 证据 |
| --- | --- | --- |
| 1 | 玩家表有角色名 `name`（过敏感词），唯一键 `(server_id, name)` | `V1__init.sql:53-70` |
| 2 | 敏感词服务已存在：`contains(text)` / `requireCleanName(name)` | `SensitiveWordService.java:98,119` |
| 3 | 功能开放表 `guide.json` 现有 6 个功能码，`GuideService.requireOpen` 是唯一闸门 | `shared-config/guide.json`、`GuideDef.java` |
| 4 | 邮件服务可发站内信：`send(playerId, serverId, titleTerm, bodyTerm, ...)` | `MailService.java` |
| 5 | 敏感词匹配**会跳过字符间的空白**（插入空格的绕过手法也命中） | `SensitiveWordService.java:98-102` |
| 6 | WS 号段按域分、每段 10 个；波 4 已用到 1260（装备） | `WsCmd.java:28-40` |
| 7 | 架构文档：社交用 Redis，**起步同进程，预留拆分点** | `doc/10-战斗引擎扩展设计.md`（部署形态） |
| 8 | 计划明说**不做**「世界聊天频道细分（11 个玩法专用频道）」 | `doc/00-开发计划.md` §3.3 末尾 |
| 9 | 敏感词库文件是部署目录下的 `sensitive-words.txt` | `SensitiveWordService.java:48` |

---

## 2. 口径拍板

### 2.1 聊天

| # | 口径 | 理由 |
| --- | --- | --- |
| C1 | **MVP 只做 WORLD 一个频道**；channel 是枚举字段（WORLD / GUILD / PRIVATE / SYSTEM），只实现 WORLD | 计划明说频道细分不做；但字段先留好，公会（P1）落地零迁移 |
| C2 | **广播范围 = 同服**（server_id 相同） | 跨服是 P1；同服最简单也不会串服 |
| C3 | **消息落库**，保留 180 天；**私聊消息必须落库**（对方离线时上线要能读到） | 合规要求聊天可追溯；私聊是「有对象」的对话，离线不可读等于没发 |
| C4 | **Redis 存最近 N 条**（默认 50）给「刚进频道」看几屏历史 | Redis 挂了只降级成「没有历史」，不影响发消息 |
| C5 | **发言不是资产变动 → 不带 rid**；防连发靠冷却 + 每分钟上限 | rid 是幂等用的，聊天没有幂等需求 |
| C6 | **纯文本**，长度上限 60 字；不支持表情/图片 | 图片要审核、要存对象存储，MVP 不做 |
| C7 | **命中敏感词 → 拒绝发送**（40001），不替换 | 合规口径是「发现即拦」；替换会让违规内容仍然发出去。`requireCleanName` 已是同一模式 |
| C8 | **功能开放走 guide 新功能码 `CHAT`**（stageId 门槛） | 沿用既有唯一闸门，不另造一套 |
| C9 | 公告/系统消息走**邮件/公告模块**，不进世界聊天 | 两个模块语义不同：公告是运营单播，聊天是玩家互播 |
| C10 | 每条消息带 **serverId + 自增 id（seq）**，客户端按 seq 去重与排序 | 断线重连时靠 seq 补齐，不靠时间戳 |
| C11 | **私聊只允许好友之间**；陌生人私聊直接拒 | 陌生人私聊是骚扰与诈骗的入口；把权限绑在好友关系上，规则最简单 |
| C12 | 私聊按**双向好友关系**判定（与好友列表同一口径） | 否则会出现「A 能私聊 B、B 看不到 A」的怪事 |

### 2.2 好友

| # | 口径 | 理由 |
| --- | --- | --- |
| F1 | **一张有向表** `friend_relation`，行状态 ∈ {PENDING, ACCEPTED, BLOCKED} | 一张表覆盖申请/好友/拉黑三种关系；双表会有一致性问题 |
| F2 | **好友 = 双向 ACCEPTED**（A→B 与 B→A 各一行） | 申请是单向的、好友是双向的；用有向行表达最省事 |
| F3 | **拉黑 = 单向 BLOCKED 行 + 同时删掉双方 ACCEPTED 行** | 删干净才能让「双方好友列表里都看不到对方」；否则拉黑方删了、对方还留着，玩家会觉得拉黑没生效 |
| F4 | 解除拉黑 = 删 BLOCKED 行 → **双方恢复成非好友**（要重新申请） | 符合玩家预期：拉黑不是「加好友」 |
| F5 | 被拉黑方**不能再申请**；拉黑方的申请列表里看不到对方 | 拉黑必须真的挡住，不然等于没拉 |
| F6 | **广播时按拉黑关系过滤**：拉黑方收不到对方的消息 | 拉黑的核心作用是「看不见」，只在列表里藏人是不够的 |
| F7 | 好友上限 `const.friend.max_count`（默认 100），**按双向好友数计** | 上限要按玩家真实拥有量算 |
| F8 | 加好友申请频率上限 `const.friend.max_request_per_hour`（默认 20） | 防骚扰 |
| F9 | 搜索玩家：按**角色名前缀**（`uk_server_name` 索引可走前缀）+ 支持按 playerId 直接加 | 中间包含式的模糊匹配走不了索引；前缀够用 |
| F10 | 好友申请**只走站内推送**，不发邮件 | 邮件是「有附件的奖励」语义，好友申请不是奖励 |
| F11 | 功能开放走 guide 新功能码 `FRIEND` | 同 C8 |

---

## 3. 数据模型

### 3.1 `chat_message`（迁移 V26）

```sql
CREATE TABLE IF NOT EXISTS `chat_message` (
    `id`           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '全服单调，客户端按它排序与去重',
    `server_id`    INT UNSIGNED    NOT NULL,
    `channel`      VARCHAR(16)     NOT NULL COMMENT 'WORLD / GUILD / PRIVATE / SYSTEM；MVP 只实现 WORLD',
    `player_id`    BIGINT UNSIGNED NOT NULL COMMENT '发言者；不建外键：删号后聊天记录仍要留痕',
    `player_name`  VARCHAR(32)     NOT NULL COMMENT '名字快照：改名后老消息仍显示当时的名字',
    `content`      VARCHAR(255)    NOT NULL,
    `created_at`   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_channel_time` (`server_id`, `channel`, `id`),
    KEY `idx_player_time` (`player_id`, `id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '聊天消息';
```

> **为什么 `player_id` 不建外键**：合规要求聊天留痕 180 天，玩家中途注销号时记录必须还在。

### 3.2 `friend_relation`（迁移 V26）

```sql
CREATE TABLE IF NOT EXISTS `friend_relation` (
    `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `player_id`   BIGINT UNSIGNED NOT NULL COMMENT '发起方',
    `target_id`   BIGINT UNSIGNED NOT NULL COMMENT '目标方',
    `state`       VARCHAR(16)     NOT NULL COMMENT 'PENDING 待同意 / ACCEPTED 已好友 / BLOCKED 已拉黑',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_pair` (`player_id`, `target_id`),
    KEY `idx_player_state` (`player_id`, `state`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '好友关系（有向行）';
```

---

## 4. 配置（内容线出表）

### 4.1 const 新键

| key | 值 | 含义 |
| --- | --- | --- |
| `chat.max_length` | 60 | 单条消息最大字数 |
| `chat.cooldown_seconds` | 3 | 两次发言最小间隔 |
| `chat.max_per_minute` | 10 | 每分钟发言条数上限 |
| `chat.history_limit` | 50 | Redis 缓存的历史条数（每服每频道） |
| `chat.retention_days` | 180 | 落库消息保留天数 |
| `friend.max_count` | 100 | 好友数上限（双向计） |
| `friend.max_request_per_hour` | 20 | 每小时发起好友申请上限 |

### 4.2 guide 新行

| feature | stageId（建议） | tab | 说明 |
| --- | --- | --- | --- |
| `CHAT` | 201 | stage | 聊天功能开放（推关到能说话的地方） |
| `FRIEND` | 201 | hero | 好友功能开放 |

> `GuideDef.FEATURES` 白名单要加这两个码（服务端改），`guide.json` 的行由内容线出（名称/说明词条）。

### 4.3 词条

好友申请通知、同意、拒绝、拉黑等**提示文案**走 `term.json`（铁律 8：数值表不写字面量）。

---

## 5. 接口契约

### 5.1 REST（聊天）

| 方法 | 路径 | 请求体 | 响应 |
| --- | --- | --- | --- |
| POST | `/api/chat/send` | `{channel, content, targetPlayerId?}` | 响应含 seq/serverId/playerId/playerName/content/createdAt；`channel=PRIVATE` 必须带 targetPlayerId |
| GET | `/api/chat/history` | `?channel=WORLD&limit=50` | `{items: [...], source: "redis"|"db"}` |
| GET | `/api/chat/private` | `?targetPlayerId=xx&limit=50` | 与该好友的私聊历史（**落库读**，离线也能读） |

### 5.2 REST（好友）

| 方法 | 路径 | 请求体 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/friend/list` | — | 好友列表（双向确认的）+ `maxCount` |
| GET | `/api/friend/requests` | — | 收到的待处理申请 |
| GET | `/api/friend/sent` | — | 我发出的待处理申请 |
| GET | `/api/friend/search` | `?name=xx` | 候选玩家（名前缀，限同服） |
| POST | `/api/friend/request` | `{rid, targetPlayerId}` | 申请（幂等：rid） |
| POST | `/api/friend/agree` | `{rid, playerId}` | 同意对方的申请 |
| POST | `/api/friend/reject` | `{rid, playerId}` | 拒绝 |
| POST | `/api/friend/remove` | `{rid, playerId}` | 删除好友 |
| POST | `/api/friend/block` | `{rid, playerId}` | 拉黑 |
| POST | `/api/friend/unblock` | `{rid, playerId}` | 解除拉黑 |

### 5.3 WS 号段

```java
/** 波 5 聊天号段：1270~1279（发消息 1270 / 历史 1271）。 */
public static final int CHAT_BASE = 1270;
/** 波 5 好友号段：1280~1289（申请 1280 / 同意 1281 / 拒绝 1282 / 删除 1283 / 拉黑 1284 / 列表 1285）。 */
public static final int FRIEND_BASE = 1280;
// 1286 = 收到的申请（只读，客户端好友页需要；契约首版未单列，波 5b 复核补位）
// 1287~1289 保留：解除拉黑 / 搜索 / 已发送申请，仍走 REST，未迁 WS
```

- **只占号段、不实现**（与波 2/波 3/波 4 一致）：先实现 REST，
  WS 逐个 cmd 迁移；没迁的 cmd 客户端走 REST（`ErrorCode.NOT_MIGRATED`）。
- **推送号段**（服务端 → 客户端）：
  `PUSH_CHAT_MESSAGE = 10030`（世界聊天广播）、`PUSH_CHAT_PRIVATE = 10031`（私聊定向推送）、`PUSH_FRIEND_REQUEST = 10032`（好友申请通知）、
  `PUSH_FRIEND_RESULT = 10033`（申请被同意或拒绝的结果通知）。
  既有推送号段从 10020 起（波 2 的邮件/公告/排行变动），新增落在 10030+，不占用旧号。

---

## 6. 关键流程

### 6.1 发一条世界聊天

```
1. guide.requireOpen(playerId, CHAT)             → 未开放：40300
2. 长度校验（≤ const.chat.max_length）             → 超长：40001
3. 敏感词 contains(content)                        → 命中：40001「消息包含不合适的内容」
4. 冷却：Redis SETNX chat:cd:{playerId}，TTL = const.chat.cooldown_seconds → 命中：40001「说得太快」
5. 每分钟条数：Redis INCR chat:rate:{playerId}:{分钟}，TTL 60 → 超限：40001「发得太频繁」
6. 落库 chat_message（自增 id 即 seq）
7. Redis LPUSH chat:hist:{serverId}:WORLD，再 LTRIM 到 history_limit 条
8. 广播：WS 推 PUSH_CHAT_MESSAGE 给同服在线玩家（按拉黑关系过滤）
9. 返回 {seq, serverId, playerId, playerName, content, createdAt}

**私聊分支（channel=PRIVATE）**多三步：

```
1. 必须带 targetPlayerId，且不能是自己
2. 与目标是**双向好友** → 否则 40001「对方不是你的好友」
3. 落库 channel=PRIVATE（对方离线时上线能读到），并定向推 PUSH_CHAT_PRIVATE 给对方
```
```

> 广播时按拉黑关系过滤：给每个接收者算一次「发送者是否被该接收者拉黑」，是就跳过。
> 实现上按 server_id 分组、一次取拉黑集合，不要逐人查库。

### 6.2 好友申请 → 同意

```
申请：
1. 不能加自己；目标存在且同服；**目标未开放 FRIEND 功能时不接受申请**（双方功能码不一致会让人困惑）
2. 已有双向 ACCEPTED → 40001「已经是好友」
3. 目标拉黑过我（A→B BLOCKED 存在）→ 40001「对方拒绝接收你的好友申请」（不暴露拉黑事实）
4. 每小时申请上限（const.friend.max_request_per_hour）
5. 写 A→B PENDING（uk_pair 保证幂等：已存在 PENDING 就直接返回成功）
6. 给 B 推 PUSH_FRIEND_REQUEST（离线则留待其上线拉取）

同意（B 同意 A 的申请）：
1. 存在 A→B PENDING，否则 40001「没有这条申请」
2. 好友数上限检查（双向好友数 < const.friend.max_count）
3. B→A PENDING → ACCEPTED；插入 A→B ACCEPTED
4. 给 A 推 PUSH_FRIEND_RESULT
```

### 6.3 拉黑

```
1. 存在 A→B BLOCKED → 幂等返回成功
2. 删 A→B ACCEPTED 与 B→A ACCEPTED（解除好友关系）
3. 写 A→B BLOCKED
4. 之后：A 的好友列表没有 B；B 也申请不了 A；广播时 A 收不到 B 的消息
```

---

## 7. 内容安全与限流

| # | 规则 | 实现 |
| --- | --- | --- |
| S1 | 敏感词 | `SensitiveWordService.contains`（它会跳过字符间空白，绕过手法已覆盖） |
| S2 | 长度 | `const.chat.max_length` |
| S3 | 频率 | 冷却 + 每分钟上限（Redis） |
| S4 | 拉黑可见性 | 广播时按拉黑关系过滤 |
| S5 | 留痕 | `chat_message` 落库 + `const.chat.retention_days` 保留期 |
| S6 | 清理 | 定期按保留期分批删（一次别删太多，会锁表） |
| S7 | 审核后台 | 本波不做（无审核后台）；举报流程 P1 |

---

## 8. 负向用例（波 5 实现时要逐条写成测试）

| # | 场景 | 期望 |
| --- | --- | --- |
| N1 | 发送超长消息 | 40001，不落库不广播 |
| N2 | 发送含敏感词的消息 | 40001，不落库不广播 |
| N3 | 冷却时间内连发 | 40001「说得太快」 |
| N4 | 一分钟超过上限 | 40001「发得太频繁」 |
| N5 | 功能未开放时发消息 | 40300 |
| N6 | 给自己发好友申请 | 40001 |
| N7 | 申请一个不存在的玩家 | 40001 |
| N8 | 重复申请同一人（同 rid） | 幂等，不产生第二行 |
| N9 | 申请已被拉黑的人 | 40001，且**不暴露**「他拉黑了你」 |
| N10 | 同意一条不存在的申请 | 40001 |
| N11 | 好友数达上限后再被同意 | 拒绝，且**不产生半条好友关系**（要么两条 ACCEPTED 都成，要么都不成） |
| N12 | 拉黑已是好友的人 | 双方好友列表里都看不到对方（双向一致） |
| N13 | 解除拉黑 | 双方恢复成非好友，不是自动恢复好友 |
| N14 | 拉黑后对方发言 | 拉黑方收不到该消息 |
| N15 | 删好友 | 双方列表都消失 |
| N16 | 同一 rid 重复同意 | 幂等 |
| N17 | **陌生人私聊** | 40001「对方不是你的好友」，不落库不推送 |
| N18 | 私聊消息落库，对方离线时上线能读到 | 历史接口能取到，且**只有对方能读到** |
| N19 | 删除好友后再私聊 | 40001（好友关系是私聊权限的唯一来源） |
| N20 | 拉黑后对方私聊我 | 40001；我私聊对方也 40001（拉黑是双向断联） |

---

## 9. 内容线要做什么

| # | 事项 | 说明 |
| --- | --- | --- |
| C1 | const 新增 7 个键（§4.1） | 数值由内容线定 |
| C2 | `guide.json` 新增 CHAT / FRIEND 两行 | 名称/说明词条 + stageId 门槛 |
| C3 | 词条 | 好友相关提示文案走 `term.json` |
| C4 | 聊天频道细分 | **不做**（计划已定） |

---

## 10. 兼容与回退

- 两张表都是**新表**，不动既有表 → 回退只需删表，不影响其他功能。
- const 键缺失时：服务端用**代码内兜底值**启动并打 WARN——
  聊天/好友是 P1 级功能，不能因为少配一个键就让整个服务起不来。
- Redis 不可用时：冷却与频控**降级放行**（宁可少限流，也不要聊天整体不可用）；历史降级为从 MySQL 查最近 N 条。

---

## 11. 风险

| # | 风险 | 处置 |
| --- | --- | --- |
| R1 | 世界聊天刷屏/灌水 | 冷却 + 每分钟上限 + 敏感词；后续可加等级或付费门槛 |
| R2 | 2G 小机器扛不住聊天广播 | 广播按 server_id 分组；消息量小；Redis 只存 50 条 |
| R3 | 好友关系有向行写错方向 | N11/N12/N13 三条用例专盯双向一致性 |
| R4 | 拉黑只藏列表不藏消息 → 玩家觉得拉黑没用 | S4 广播过滤 + N14 用例 |
| R5 | 删号后聊天记录外键报错 | `player_id` 不建外键 |
| R6 | 合规要求聊天留痕但没留 | 本单明确落库 + 180 天保留期（S5/S6） |
| R7 | 拉黑暴露隐私（对方知道被拉黑） | N9：不暴露，统一回「对方拒绝接收你的好友申请」 |
| R8 | 私聊被用来骚扰 | 只允许好友私聊 + 同世界频道的频率限制 + 拉黑后双向断联 |
| R9 | 私聊消息量比世界广播大 | 落库同表、按会话查；好友互聊量级远小于世界广播 |

---

## 12. 验收判据（波 5 实现时）

| # | 判据 |
| --- | --- |
| A1 | `mvn -pl game-server test` 全绿，含 §8 全部负向用例 |
| A2 | 发消息 → 落库 + Redis 历史 + 同服广播 |
| A3 | 关掉 Redis → 聊天仍能发（限流降级）、历史从 MySQL 取 |
| A4 | 拉黑后双方好友列表一致为空，且拉黑方收不到对方消息 |
| A5 | 好友数上限触发时**不产生半条关系** |
| A6 | 消息保留期清理脚本可跑，不锁表 |
| A7 | `git branch --contains` 仅含实现分支 |
| A8 | 陌生人私聊被拒；好友私聊落库、对方离线上线可读；删好友/拉黑后私聊被拒 |

---

## 附录：本单没有决定的事（留给评审）

| # | 事项 | 倾向 |
| --- | --- | --- |
| A | 私聊范围 | MVP 做**仅好友之间**的私聊（离线落库）；陌生人私聊直接拒 |
| B | 聊天举报 | P1；MVP 不做 |
| C | 好友赠送礼物（进价/送礼） | P1；社交不该和商业化耦合 |
| D | 公会聊天 | 随公会（P1） |
| E | 聊天是否需要跨服 | P1 |