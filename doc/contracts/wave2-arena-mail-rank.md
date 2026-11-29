# 波 2 契约：擂台（arena）/ 邮件与公告（mail）/ 排行榜（rank）

- 日期：2026-11-29
- 起草：MiniMax（2a 线）｜分支 `2a-wave2`
- 状态：**待三方评审**（Claude 看协议与客户端可实现性，WorkBuddy 看配置表与数值口径）
- 依据：`docs/阶段1收尾与阶段2整体计划.md` v1.2 §4 波 2（擂台 / 排行榜 / 邮件-公告）

> 这份是**契约**：先冻结表结构、接口、协议号段、幂等与周期口径，再写实现。
> 波 1 的教训是「两线并行各写一套 schema，合并才发现字段对不上」——
> 那次靠集成阶段救回来了，但代价是 80+ 个 Errors。波 2 先出契约。

---

## 0. 三个玩法的定位

| 玩法 | 是什么 | 周期 | cmd 号段 |
| --- | --- | --- | --- |
| **arena 擂台** | 异步 PVP：挑战别人的**防守阵容快照**，按积分排名 | 赛季 7 天 | 1200~1209 |
| **rank 排行榜** | 战力 / 等级 / 爬塔 / Boss 伤害榜，按服分区 | 日榜 + 总榜 | 1210~1219 |
| **mail 邮件与公告** | 系统邮件（补偿、奖励）与全服公告；邮件领奖幂等 | 邮件按创建时间；公告按有效期 | 1220~1229 |
| 推送 | 邮件新信 / 公告广播 / 排行变动 | — | 10020~10029 |

---

## 1. arena 擂台

### 1.1 玩法口径（要评审）

| 项 | 口径 | 理由 |
| --- | --- | --- |
| 对手来源 | 同服优先真人；**匹配不足时用机器人填充** | 机器人填充是新号期的主要对手来源，不能让新号面对空榜 |
| 匹配分档 | 按对手战力落在自己战力 ±30% 区间内 | 越级挑战要么碾压要么白给，30% 是「打得起来但要动脑子」的档 |
| 防守阵容冻结 | **挑战发起时把对手阵容快照冻结**（`arena_defense`），对手之后改阵不影响已被挑战的记录 | 否则对手一换阵，历史战报就复现不了——与「战报可回放」的铁律冲突 |
| 每日次数 | 5 次（`dailyCount`） | 与波 1 副本/塔同一档，避免养成节奏割裂 |
| 胜负 | 双方阵容各打一场（用主线 BattleMode，**不做 PVP 模拟**，按双方战力 + 种子决定） | 异步 PVP 不做实时对战：用同一套 BattleEngine 跑两场再比？**不做**——只跑一场：挑战方 vs 防守方快照，一场定胜负 |
| 奖励 | 胜利发 `dropId`（胜者档），失败发 `loseDropId`（安慰档，可为 0） | 失败也发一点点，避免「打输纯亏」 |
| 赛季 | 7 天一期，赛季内累计积分；赛季末按积分发奖励（`seasonRankDropIds`） | 计划书要求「赛季 7 天 + 机器人填充 + 防守阵容冻结」 |
| 积分 | 胜 +N（`winScore`）、负 +M（`loseScore`，可为负） | 分数驱动赛季排名 |

### 1.2 数据表（服务端新增，迁移 V19）

```sql
-- 赛季
CREATE TABLE `arena_season` (
  `season_id`   INT UNSIGNED NOT NULL,
  `server_id`   INT UNSIGNED NOT NULL,
  `start_at`    DATETIME NOT NULL,
  `end_at`      DATETIME NOT NULL,
  `state`       TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0=进行中 1=已结算',
  PRIMARY KEY (`season_id`, `server_id`)
);

-- 玩家赛季档案
CREATE TABLE `arena_record` (
  `player_id`   BIGINT UNSIGNED NOT NULL,
  `server_id`   INT UNSIGNED NOT NULL,
  `season_id`   INT UNSIGNED NOT NULL,
  `score`       BIGINT NOT NULL DEFAULT 0,
  `wins`        INT UNSIGNED NOT NULL DEFAULT 0,
  `losses`      INT UNSIGNED NOT NULL DEFAULT 0,
  `daily_uses`  INT UNSIGNED NOT NULL DEFAULT 0,
  `period`      VARCHAR(10) NOT NULL COMMENT '日期 yyyy-MM-dd（每日次数）',
  `updated_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`player_id`, `season_id`)
);

-- 防守阵容快照（冻结）
CREATE TABLE `arena_defense` (
  `player_id`    BIGINT UNSIGNED NOT NULL,
  `server_id`    INT UNSIGNED NOT NULL,
  `season_id`    INT UNSIGNED NOT NULL,
  `formation_json` LONGTEXT NOT NULL COMMENT '冻结时的九宫格快照',
  `power`        BIGINT NOT NULL COMMENT '冻结时的战力（用快照算，不读现值）',
  `camp`         VARCHAR(16) NOT NULL,
  `frozen_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`player_id`, `season_id`)
);

-- 每场挑战（可回放）
CREATE TABLE `arena_battle` (
  `battle_id`   VARCHAR(64) NOT NULL,
  `attacker_id` BIGINT UNSIGNED NOT NULL,
  `defender_id` BIGINT UNSIGNED NOT NULL,
  `server_id`   INT UNSIGNED NOT NULL,
  `season_id`   INT UNSIGNED NOT NULL,
  `result`      VARCHAR(8) NOT NULL COMMENT 'WIN/LOSE/DRAW',
  `score_delta` BIGINT NOT NULL DEFAULT 0,
  `created_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`battle_id`),
  KEY `idx_arena_attacker` (`attacker_id`, `created_at`),
  KEY `idx_arena_defender` (`defender_id`, `created_at`)
);
```

**战报**：擂台战斗的完整战报**复用 `battle_report` 表**（`battle_mode` 新增一个 id，见 §1.5），
`arena_battle` 只存擂台自己的元信息（双方、赛季、积分变化）。战报本体不另存一份。

### 1.3 配置表（内容线出 `shared-config/arena.json`）

```json
{"table":"arena",
 "rows":[{"id":1,"nameTerm":18501,"seasonDays":7,"dailyCount":5,
   "matchRangePct":30,"winScore":10,"loseScore":-2,
   "winDropId":9801,"loseDropId":9802,"seasonRewardDropIds":[9810,9811,9812],
   "botPowerBase":100000,"botPowerStep":20000,"botCount":20,"modeId":41}]}
```

| 字段 | 含义 | 备注 |
| --- | --- | --- |
| `seasonDays` | 赛季天数 | 计划书定 7 天 |
| `dailyCount` | 每日挑战次数 | 与副本同档 |
| `matchRangePct` | 匹配分档百分比 | 30 = ±30% 战力 |
| `winScore` / `loseScore` | 积分增减 | 负数表示扣分 |
| `winDropId` / `loseDropId` | 胜负奖励 | 0 = 不发；**赢的那一档必须大于输的那一档**（否则打输比打赢拿得多） |
| `seasonRewardDropIds` | 赛季末按名次发奖 | **数组第 1 项 = 第 1 名**，所以 drop 值要**随名次递减**（名次越靠前拿的那一档越大） |
| `botPowerBase` / `botPowerStep` / `botCount` | 机器人填充 | 按战力阶梯生成机器人对手 |
| `modeId` | 战斗模式 id | 进 `battle_report.battle_mode`，**只能追加不能改** |

### 1.4 接口与协议

| cmd | REST | 消息（proto） | 说明 |
| --- | --- | --- | --- |
| 1200 | GET /api/arena/info | arena.ArenaInfoRequest/Response | 当前赛季、我的积分与名次、剩余次数 |
| 1201 | GET /api/arena/opponents | arena.ArenaOpponentsRequest/Response | 候选对手（含机器人）列表 |
| 1202 | POST /api/arena/challenge | arena.ArenaChallengeRequest/Response | 挑战（`rid` 必填） |
| 1203 | GET /api/arena/records | arena.ArenaRecordsRequest/Response | 我的挑战记录 |
| 1204 | GET /api/arena/rank | arena.ArenaRankRequest/Response | 赛季积分榜 |
| 1205 | POST /api/arena/settle | arena.ArenaSettleRequest/Response | 赛季结算（管理员/定时触发）。**默认关闭**：结算会给全服玩家发名次奖励，仓库里还没有 GM/运营角色体系，所以用 `game.ops.arena-settle-enabled=false` 挡着，打开前必须先定运营鉴权口径 |

### 1.5 幂等与周期

- 挑战走 `rid`（`IdempotentService`，端点标签 `arena.challenge`），业务失败必须 release；
- 每日次数 `arena_record.daily_uses`，周期用 `Wave1Time.todayPeriod()`（Asia/Shanghai）；
- 赛季周期用**赛季开始日期**（`arena_season.start_at`），不是自然周——7 天不等于 7 天自然周；
- `battle_report.battle_mode` 新增 **41 = ARENA**（Wave1Mode 同步追加，**不改既有 id**）。

---

## 2. rank 排行榜

### 2.1 口径

| 榜 | 维度 | 存哪 | 刷新时机 |
| --- | --- | --- | --- |
| 战力榜 | `player.power` | Redis ZSET | 战力变化时（升卡、换阵、领奖回血等）写 |
| 等级榜 | `player.level` | Redis ZSET | 升级时写 |
| 爬塔榜 | `tower_record.max_floor` | Redis ZSET | 通关时写 |
| Boss 伤害榜 | 世界 Boss 本周期累计伤害 | Redis ZSET | 挑战结算后写 |

### 2.2 Redis key 与真相源

```
rank:power:{serverId}    ZSET  member=playerId  score=power
rank:level:{serverId}    ZSET  member=playerId  score=level
rank:tower:{serverId}    ZSET  member=playerId  score=maxFloor
rank:bossdamage:{serverId}:{bossId}:{period}  ZSET  member=playerId score=damage
```

- **MySQL 是真相，Redis 是热榜**：Redis 读快（毫秒级），MySQL 记真相；
- Redis 挂了要能降级：读榜先读 Redis，Redis 不可用时回落 MySQL 的 `ORDER BY ... LIMIT`（慢但正确）；
- **重建机制**：服务启动时不清榜；提供一个「按服重建」的管理命令（从 MySQL 灌回 Redis）；
- 服务器现状：Redis 7-alpine 已在 `8.145.55.171` 跑着（`127.0.0.1:6379`，密码在 `/srv/sanguo/.env`，
  `--maxmemory 128mb --maxmemory-policy noeviction`）。Java 接入需要 `spring-data-redis` 依赖 +
  `spring.data.redis.*` 配置（**波 2 开工第一件事**：接 Redis，配置与密码走服务器环境变量，不进仓库）。

### 2.3 接口与协议

| cmd | REST | 消息（proto） | 说明 |
| --- | --- | --- | --- |
| 1210 | GET /api/rank/list | rank.RankListRequest/Response | 榜列表 + 我的名次 + 前 N 名 |
| 1211 | GET /api/rank/me | rank.RankMeRequest/Response | 只回我的名次与分数 |
| 1212 | POST /api/rank/rebuild | rank.RankRebuildRequest/Response | 按服重建（管理） |

### 2.4 名次口径

- 名次 = ZSET 里 score 降序、playerId 升序（**同分按 id 升序**，保证顺序稳定可复现）；
- 「我的名次」用 `ZREVRANK`（含并列名次）；
- 榜只返回前 100 名 + 我的名次（不在前 100 时只回我的名次与分数，不回整榜）。

---

## 3. mail 邮件与公告

### 3.1 口径

| 项 | 口径 |
| --- | --- |
| 邮件 | 系统邮件：补偿、活动奖励、充值回执；**可带附件**（`dropId`）；有到期时间（0 = 永久） |
| 领奖幂等 | 主键 `(player_id, mail_id)`，同一封邮件只能领一次；重放同一 `rid` 返回同一份结果 |
| 未读红点 | `mail.is_read`；列表接口回未读数（WS 推送也带新邮件数） |
| 公告 | 全服公告：有生效区间与优先级；客户端按 `push` 决定是否弹窗 |
| 推送 | 新邮件 → cmd **10020**；公告 → cmd **10021**（WS 推 `net.Frame`，cmd ≥ 10000） |

### 3.2 数据表（迁移 V19）

```sql
CREATE TABLE `mail` (
  `mail_id`    VARCHAR(64) NOT NULL COMMENT '邮件 id（发奖方给的唯一串）',
  `player_id`  BIGINT UNSIGNED NOT NULL COMMENT '0 = 全服广播',
  `server_id`  INT UNSIGNED NOT NULL,
  `title_term` INT UNSIGNED NOT NULL,
  `body_term`  INT UNSIGNED NOT NULL,
  `drop_id`    INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '附件；0 = 无附件',
  `expire_at`  DATETIME NULL DEFAULT NULL COMMENT '到期时间；NULL = 永久',
  `is_read`    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `claimed`    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`mail_id`, `player_id`),
  KEY `idx_mail_player_time` (`player_id`, `created_at`)
);

CREATE TABLE `announcement` (
  `announce_id` VARCHAR(64) NOT NULL,
  `server_id`   INT UNSIGNED NOT NULL,
  `title_term`  INT UNSIGNED NOT NULL,
  `body_term`   INT UNSIGNED NOT NULL,
  `priority`    INT UNSIGNED NOT NULL DEFAULT 0,
  `start_at`    DATETIME NOT NULL,
  `end_at`      DATETIME NOT NULL,
  `created_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`announce_id`, `server_id`)
);
```

### 3.3 接口与协议

| cmd | REST | 消息（proto） | 说明 |
| --- | --- | --- | --- |
| 1220 | GET /api/mail/list | mail.MailListRequest/Response | 邮件列表 + 未读数 |
| 1221 | POST /api/mail/claim | mail.MailClaimRequest/Response | 领附件（`rid` 必填，幂等） |
| 1222 | POST /api/mail/read | mail.MailReadRequest/Response | 标记已读 |
| 1223 | GET /api/announcement/list | mail.AnnouncementListRequest/Response | 有效公告列表 |
| 1224 | POST /api/mail/send | mail.MailSendRequest/Response | 发信（管理/运营） |

---

## 4. 三方要评审的点

| # | 议题 | 谁定 | 为什么需要评审 |
| --- | --- | --- | --- |
| 1 | 擂台「一场定胜负」的模拟方式（挑战方 vs 防守方快照跑一场 BattleEngine） | Claude + MiniMax | 影响客户端能不能重放、战报 checksum 口径 |
| 2 | 机器人填充的匹配分档（±30% 战力）与机器人战力阶梯 | WorkBuddy | 数值表归内容线 |
| 3 | 赛季 7 天的周期起算（自然时间 vs 首次开赛时间） | 三方 | 影响「赛季结束后还能不能打」 |
| 4 | 邮件附件的 dropId 口径（一个 dropId 一个附件） | WorkBuddy | 与副本/塔的 drop 表同源 |
| 5 | 排行榜「我的名次」是否要含并列 | 三方 | 并列名次会影响赛季奖励分档 |
| 6 | Redis 接入的依赖与配置方式（密码走环境变量） | MiniMax + 用户 | 服务器 Redis 已就绪，Java 侧要加依赖 |
| 7 | 公告是否需要「强弹窗」级别（不可关闭） | Claude | 客户端交互形态 |
| 8 | `battle_mode` 新增 41（ARENA） | 三方 | 进战报表，只能追加不能改 |

---

## 5. 实现顺序建议

1. **接 Redis**（`spring-data-redis` 依赖 + 配置）——榜是另外两样的基础；
2. **arena**（表 + 服务 + 接口 + 协议）——玩法主体；
3. **rank**（写榜埋点 + 读榜接口 + 降级读 MySQL）；
4. **mail**（表 + 服务 + 幂等领奖 + WS 推送）；
5. 一次集成合并（integration 分支 → 全门禁 → main）。

每步都要带：真库集成测试、契约文档更新（本文 + `0a-5-cmd-分配表.md`）、fixtures（真实引擎战报）。