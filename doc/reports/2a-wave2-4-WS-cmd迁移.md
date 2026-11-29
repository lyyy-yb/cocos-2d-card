# 波 1 的 16 个 WS cmd 迁移（REST → WS）交付报告

- 日期：2026-11-29
- 分支：`2a-wave2b`（worktree `E:\youxiworkspace\game-2a-wave2b`，基线 main `33d9b37`）
- 契约：本次新增 `protocol/wave1.proto`；cmd 号沿用 `WsCmd.java` 已占好的 1110~1171
- 状态：**已实现 + 真库集成测试通过**（4/4 用例，覆盖 16 个 cmd 逐个至少调一次）

---

## 1. 做了什么

波 1 的五个玩法接口此前只有 REST，本次把 16 个 cmd 统一迁到 WS：
**业务逻辑一行都没复制**——WS 与 REST 共用同一套 service（副本 / 塔 / Boss / 每日任务 / 成就 / 签到 / 宝箱），
所以「客户端永不计算伤害 / 掉落 / 概率」这条铁律在 WS 上同样成立，
「今日次数 / 体力 / 档位 / 活跃度」也仍然只有一个真相来源。

### 文件清单

| 文件 | 性质 | 说明 |
| --- | --- | --- |
| `protocol/wave1.proto` | 新增 | 16 对 Request/Response + 4 个子结构消息（`DungeonMode` / `DungeonLevel` / `TowerInfoResponse` 相关 / `WorldBossInfo` 等） |
| `serve/game-server/src/main/java/com/game/ws/WsCommandRouter.java` | 修改 | 16 个 case + 16 个私有方法 + 2 个小工具（`rows()` / `ridOf()`）；构造函数注入 7 个波 1 service |
| `serve/game-server/src/test/java/com/game/biz/Wave1WsCmdIntegrationTest.java` | 新增 | 真连本机 MySQL + 真 HTTP + 真 WS，4 个用例覆盖 16 个 cmd |
| `doc/reports/2a-wave2-4-WS-cmd迁移.md` | 新增 | 本报告 |

**没有动**：`WsCmd.java`（号已占好）、既有 `protocol/*.proto`、`com/game/wave1/**`、
`app/**`、`lab/**`、`shared-config/**`、`serve/config-loader/**`、`serve/sim-core/**`、
`db/migration/**`。未做任何 git add / commit / push。

---

## 2. 消息清单（16 对 Request/Response）

proto 外层类：`net.Wave1`（文件 `wave1.proto` → 默认 outer classname `Wave1`）。

| cmd | 常量 | 请求消息 | 响应消息 | REST |
| --- | --- | --- | --- | --- |
| 1110 | `DUNGEON_LIST` | `DungeonListRequest` | `DungeonListResponse` | `GET /api/dungeon/list` |
| 1111 | `DUNGEON_CHALLENGE` | `DungeonChallengeRequest` | `DungeonChallengeResponse` | `POST /api/dungeon/challenge` |
| 1112 | `DUNGEON_SWEEP` | `DungeonSweepRequest` | `DungeonSweepResponse` | `POST /api/dungeon/sweep` |
| 1120 | `TOWER_INFO` | `TowerInfoRequest` | `TowerInfoResponse` | `GET /api/tower/info` |
| 1121 | `TOWER_CHALLENGE` | `TowerChallengeRequest` | `TowerChallengeResponse` | `POST /api/tower/challenge` |
| 1130 | `WORLD_BOSS_LIST` | `WorldBossListRequest` | `WorldBossListResponse` | `GET /api/worldboss/list` |
| 1131 | `WORLD_BOSS_CHALLENGE` | `WorldBossChallengeRequest` | `WorldBossChallengeResponse` | `POST /api/worldboss/challenge` |
| 1140 | `DAILY_TASK_LIST` | `DailyTaskListRequest` | `DailyTaskListResponse` | `GET /api/daily-task/list` |
| 1141 | `DAILY_TASK_CLAIM` | `DailyTaskClaimRequest` | `DailyTaskClaimResponse` | `POST /api/daily-task/claim` |
| 1150 | `ACHIEVEMENT_LIST` | `AchievementListRequest` | `AchievementListResponse` | `GET /api/achievement/list` |
| 1151 | `ACHIEVEMENT_CLAIM` | `AchievementClaimRequest` | `AchievementClaimResponse` | `POST /api/achievement/claim` |
| 1160 | `SIGNIN_STATE` | `SigninStateRequest` | `SigninStateResponse` | `GET /api/signin/state` |
| 1161 | `SIGNIN_CLAIM` | `SigninClaimRequest` | `SigninClaimResponse` | `POST /api/signin/claim` |
| 1162 | `SIGNIN_MAKEUP` | `SigninMakeupRequest` | `SigninMakeupResponse` | `POST /api/signin/makeup` |
| 1170 | `ACTIVITY_BOX_LIST` | `ActivityBoxListRequest` | `ActivityBoxListResponse` | `GET /api/activity-box/list` |
| 1171 | `ACTIVITY_BOX_CLAIM` | `ActivityBoxClaimRequest` | `ActivityBoxClaimResponse` | `POST /api/activity-box/claim` |

附带的子结构消息（不是独立的 cmd，只是列表行 / 预览行）：

| 消息 | 用在哪 |
| --- | --- |
| `DungeonMode` / `DungeonLevel` / `DungeonMonster` | 1110 的副本面板 |
| `TowerEnemy` / `TowerFloor` | 1120 / 1121 的敌方阵容与层摘要 |
| `WorldBossInfo` / `WorldBossPhase` / `WorldBossRankReward` / `WorldBossRankRow` / `WorldBossRankSettle` | 1130 / 1131 |
| `DailyTaskItem` | 1140 |
| `AchievementItem` | 1150 |
| `ActivityBoxItem` | 1170 |

战报统一复用 `battle.BattleReportV1`（`battle.proto` 里已有的那一个），
客户端只需要一套回放器——副本 / 塔 / Boss 三次战斗的战报结构与主线 1060 完全一致。

---

## 3. 字段对照表（REST ↔ WS）

REST 那边是 `Map<String,Object>`，字段名按各 Service 里 `data.put(...)` 的键名定。
「REST 键」列即 `data.put()` 的原始键名。

### 3.1 副本（1110 / 1111 / 1112）

| REST 键 | WS 字段 | 备注 |
| --- | --- | --- |
| `period` / `playerLevel` / `stamina` | `DungeonListResponse.period / player_level / stamina` | 体力先结算恢复再回，面板上的数「现在就能用」 |
| `modes[]` | `DungeonListResponse.modes[]`（`DungeonMode`） | |
| `modeId` / `type` / `dailyLimit` / `attempts` / `clears` / `remaining` | `DungeonMode.mode_id / type / daily_limit / attempts / clears / remaining` | `type` 是字符串（EXP / COIN / EQUIP） |
| `levels[]` | `DungeonMode.levels[]`（`DungeonLevel`） | |
| `level` / `id` / `nameTerm` / `descTerm` | `DungeonLevel.level / id / name_term / desc_term` | `id` 是权威表行 id（101 / 201 / 301 …） |
| `unlockLevel` / `unlocked` / `levelGap` | `unlock_level / unlocked / level_gap` | |
| `staminaCost` / `maxRounds` / `enemyPower` / `enemyPowerCalc` | `stamina_cost / max_rounds / enemy_power / enemy_power_calc` | 表值与现算值都下发，客户端不用自己算 |
| `monsters[]` | `DungeonLevel.monsters[]`（`DungeonMonster.slot / role_id / level`） | |
| `firstClear` / `dropId` / `firstDropId` | `first_clear / drop_id / first_drop_id` | |
| `rewards[]` / `firstRewards[]` | `repeated RewardItem rewards / first_rewards` | 复用 `player.proto` 的 `RewardItem` |
| `exp` / `expConfigured` / `expNote` | `exp / exp_configured / exp_note` | 表里没配经验时 `exp_configured=false`、`exp_note="未配经验"` |
| 1111：`modeId` / `type` / `level` / `dungeonId` / `firstClear` / `expGained` / `playerLevel` / `attempts` / `clears` / `remaining` | `DungeonChallengeResponse` 同名字段 | |
| 1111：`result` / `rewards[]` / `balances{}` / `report` / `stageId` / `battleMode` / `rounds` | `result / rewards / balances / report / stage_id / battle_mode / rounds` | `stage_id` 恒为 0（波 1 不是主线关卡），`battle_mode` 是玩法标识 |
| 1112：`dungeonId` / `modeId` / `type` / `level` / `times` / `staminaCost` / `rewards[]` / `expGained` / `balances{}` / `playerLevel` / `attempts` / `clears` / `remaining` | `DungeonSweepResponse` 同名字段 | 扫荡**不产生战报**（与主线扫荡同口径） |

### 3.2 试炼塔（1120 / 1121）

| REST 键 | WS 字段 |
| --- | --- |
| `modeId` / `maxFloor` / `currentFloor` / `bestFloor` / `clearedFloors` | `mode_id / max_floor / current_floor / best_floor / cleared_floors` |
| `dailyAttemptLimit` / `todayAttempts` / `todayCleared` / `allCleared` | `daily_attempt_limit / today_attempts / today_cleared / all_cleared` |
| `maxRounds` / `enemyCount` / `enemyTruncated` | `max_rounds / enemy_count / enemy_truncated` |
| `enemies[]` | `TowerInfoResponse.enemies[]`（`TowerEnemy.slot / role_id / level`） |
| `floors[]` | `TowerInfoResponse.floors[]`（`TowerFloor.floor / name_term / enemy_count / enemy_truncated / dropped_role_ids[]`） |
| `enemyPower` / `enemyPowerInTable` / `playerPower` | `enemy_power / enemy_power_in_table / player_power` |
| 1121：`floor` / `result` / `won` / `firstClear` / `currentFloor` / `bestFloor` / `todayAttempts` / `todayCleared` / `dailyAttemptLimit` / `maxFloor` / `enemyCount` / `enemyTruncated` / `stageId` / `battleMode` / `rounds` | `TowerChallengeResponse` 同名字段 |
| 1121：`rewards[]` / `balances{}` / `report` | `rewards / balances / report` |

### 3.3 世界 Boss（1130 / 1131）

| REST 键 | WS 字段 |
| --- | --- |
| `period` / `today` | `WorldBossListResponse.period / today` |
| `rankSettle.periods` / `rankSettle.grantedPlayers` | `rank_settle.periods / granted_players`（`WorldBossRankSettle`） |
| `bosses[]` | `WorldBossListResponse.bosses[]`（`WorldBossInfo`） |
| `ranking[]` | `WorldBossListResponse.ranking[]`（`WorldBossRankRow.rank / player_id / name / damage`） |
| `bossId` / `nameTerm` / `descTerm` / `roleId` / `level` / `hp` / `atk` / `def` | `WorldBossInfo.boss_id / name_term / desc_term / role_id / level / hp / atk / def` |
| `openDays[]` / `openDaysText` / `open` | `open_days[] / open_days_text / open` |
| `modeId` / `maxRounds` / `weeklyAttempts` / `attempts` / `remainingAttempts` | `mode_id / max_rounds / weekly_attempts / attempts / remaining_attempts` |
| `hpTotal` / `hpLeft` / `bossKilled` / `maxDamagePerChallenge` | `hp_total / hp_left / boss_killed / max_damage_per_challenge` |
| `damage` / `bestDamage` | `damage / best_damage` |
| `bossPhases[]` | `boss_phases[]`（`WorldBossPhase.hp_pct_below / buff_id`） |
| `participateDropId` / `rewards[]` / `rankRewards[]` | `participate_drop_id / rewards[] / rank_rewards[]`（`WorldBossRankReward.rank / drop_id / rewards`） |
| 1131：`bossId` / `nameTerm` / `period` / `damage` / `rawDamage` / `totalDamage` / `attempts` / `remainingAttempts` / `bestDamage` / `openDays[]` / `openDaysText` / `hpTotal` / `hpLeft` / `hpDeducted` / `bossKilled` / `maxDamagePerChallenge` | `WorldBossChallengeResponse` 同名字段 |
| 1131：`rewards[]` / `balances{}` / `result` / `report` / `stageId` / `battleMode` / `rounds` | 同名字段 |

### 3.4 每日任务（1140 / 1141）

| REST 键 | WS 字段 |
| --- | --- |
| `period` / `activity` | `DailyTaskListResponse.period / activity` |
| `tasks[]` | `DailyTaskListResponse.tasks[]`（`DailyTaskItem`） |
| `id` / `descTerm` / `cond` / `target` / `goal` / `activity` / `progress` / `completed` / `claimed` / `claimable` / `dropId` / `rewards[]` | `id / desc_term / cond / target / goal / activity / progress / completed / claimed / claimable / drop_id / rewards` |
| 1141：`taskId` / `period` / `activity` / `rewards[]` / `balances{}` | `DailyTaskClaimResponse.task_id / period / activity / rewards / balances` |

### 3.5 成就（1150 / 1151）

| REST 键 | WS 字段 |
| --- | --- |
| `achievements[]` | `AchievementListResponse.achievements[]`（`AchievementItem`） |
| `id` / `nameTerm` / `descTerm` / `category` / `cond` / `target` / `goal` / `progress` / `completed` / `claimed` / `claimable` / `dropId` / `rewards[]` | `id / name_term / desc_term / category / cond / target / goal / progress / completed / claimed / claimable / drop_id / rewards` |
| 1151：`achievementId` / `progress` / `rewards[]` / `balances{}` | `AchievementClaimResponse.achievement_id / progress / rewards / balances` |

### 3.6 签到（1160 / 1161 / 1162）

| REST 键 | WS 字段 |
| --- | --- |
| `period` / `signDays` / `streak` / `signedToday` / `canSign` | `SigninStateResponse.period / sign_days / streak / signed_today / can_sign` |
| `cycleDays` / `cycleDay` / `cycleProgress` / `cycleRound` | `cycle_days / cycle_day / cycle_progress / cycle_round` |
| `nameTerm` / `makeupCost` / `makeupAvailable` / `makeupDate` | `name_term / makeup_cost / makeup_available / makeup_date` |
| `todayRewards[]` / `lastDay` | `today_rewards[] / last_day` |
| 1161：`period` / `signDays` / `streak` / `day` / `nameTerm` / `lastDay` / `rewards[]` / `balances{}` | `SigninClaimResponse` 同名字段 |
| 1162：`period` / `signDate` / `makeup` / `makeupCost` / `day` / `nameTerm` / `signDays` / `streak` / `rewards[]` / `balances{}` | `SigninMakeupResponse` 同名字段 |

### 3.7 活跃度宝箱（1170 / 1171）

| REST 键 | WS 字段 |
| --- | --- |
| `period` / `activity` | `ActivityBoxListResponse.period / activity` |
| `boxes[]` | `ActivityBoxListResponse.boxes[]`（`ActivityBoxItem`） |
| `id` / `nameTerm` / `activity` / `dropId` / `reached` / `claimed` / `claimable` / `rewards[]` | `id / name_term / activity / drop_id / reached / claimed / claimable / rewards` |
| 1171：`boxId` / `period` / `activity` / `rewards[]` / `balances{}` / `claimed` / `replayed` | `ActivityBoxClaimResponse` 同名字段 |

### 3.8 两处**故意不**下的字段

- `playerPower` / `enemyPower` / `hints`：主线 1060 的响应里有这三个字段，
  但它们是**主线那条路径**在 `BattleService#challenge` 里补的，
  波 1 走的 `BattleService#challengeWave1` **不补**（REST 的波 1 响应里也没有）。
  为了「REST ↔ WS 字段一一对应」，proto 里就没有这三个字段——没有的字段补成 0 反而会让客户端以为「战力差为 0」。
- `stageId`：波 1 三个玩法都不是主线关卡，服务层写死 0；字段仍下发，语义与 REST 一致（客户端据此判断「这不是主线关卡」）。

---

## 4. 幂等怎么接的

### 4.1 键与标签

沿用 `IdempotentService` 的 **`(player_id, rid)`** 键（不是 `(rid, endpoint)`——
那个旧键会把玩家 A 的响应回放给 B）。WS 与 REST 用**不同的 endpoint 标签**，两条通道的幂等缓存互不串味：

| cmd | WS endpoint 标签 | 幂等落在哪一层 |
| --- | --- | --- |
| 1111 挑战副本 | `ws.dungeon.challenge` | 路由层（`WsCommandRouter#idempotent`） |
| 1112 扫荡副本 | `ws.dungeon.sweep` | 路由层 |
| 1121 挑战塔层 | `ws.tower.challenge` | 路由层 |
| 1131 挑战世界 Boss | `worldboss.challenge` | **服务层**（`WorldBossService#challenge` 自带） |
| 1141 领每日任务 | `ws.daily-task.claim` | 路由层 |
| 1151 领成就 | `ws.achievement.claim` | 路由层 |
| 1161 签到 | `ws.signin.claim` | 路由层 |
| 1162 补签 | `ws.signin.makeup` | 路由层 |
| 1171 领活跃度宝箱 | `ws.activity-box.claim` | 路由层 |

**世界 Boss 为什么例外**：它的幂等本来就在服务层（注释写得很清楚：「幂等要挡住所有调用方，不能只挡住走这个控制器的调用方」）。
路由层如果再套一层，`(player_id, rid)` 会先被外层占用，内层立刻认到「处理中」并把请求拒掉——
所以这一条**不套**外层，直接调服务层。

### 4.2 rid 放在哪

`rid` **放在 proto 请求体里**（与 REST 的请求体一致）：
`DungeonChallengeRequest.rid` / `DungeonSweepRequest.rid` / `TowerChallengeRequest.rid` /
`WorldBossChallengeRequest.rid` / `DailyTaskClaimRequest.rid` / `AchievementClaimRequest.rid` /
`SigninClaimRequest.rid` / `SigninMakeupRequest.rid` / `ActivityBoxClaimRequest.rid`。

取值口径：**请求体里的 rid 优先，没带就退到帧上的 rid**（`ridOf()`，与邮件接口 `mailClaim` 同一口径）。
两个都没有就由 `IdempotentService` 拒掉（40001）——**不猜、不自动生成**
（自动生成 rid 等于把幂等变成永远生效，把重复发奖的风险留着）。

### 4.3 缓存里存什么

路由层的 `idempotent()` 沿用既有实现：缓存里存的是**protobuf 字节（Base64）**，
重放时按消息类型还原——所以重放出来的响应与第一次**逐字节相同**，
不会像 REST 那样回放一份 JSON 再重新映射（那一条路还得处理 `WorldBossDef.Phase` 记录变 Map 的形态差异，
见 `worldBossInfo()` 里 `instanceof` 双形态兼容）。

业务失败一律 `idem.release(rid, ...)`，否则这个 rid 会被永久占住、客户端再也重试不了。

---

## 5. 测试

### 5.1 跑法

```powershell
cd E:\youxiworkspace\game-2a-wave2b\serve
mvn -B test -pl game-server -am "-Dtest=Wave1WsCmdIntegrationTest" "-Dsurefire.failIfNoSpecifiedTests=false"
```

> 注：`-D` 参数在 PowerShell 里**必须带引号**，否则 `-Dsurefire.failIfNoSpecifiedTests=false` 会被
> PowerShell 拆成生命周期阶段名，报 `Unknown lifecycle phase ".failIfNoSpecifiedTests=false"`。

### 5.2 用例

| 用例 | 覆盖 |
| --- | --- |
| `wave1ListCmdsWorkOverWebSocket` | 1110 / 1120 / 1130 / 1140 / 1150 / 1160 / 1170（7 个列表 cmd） |
| `wave1WriteCmdsWorkOverWebSocket` | 1111 / 1112 / 1121 / 1131 / 1141（×2）/ 1151 / 1161 / 1162 / 1171（9 个写 cmd） |
| `unknownCmdStillReturnsNotMigrated` | 未迁移 cmd（1999）仍回 50100 |
| `duplicateRidSettlesOnlyOnce` | 带 rid 的写操作重放两次只结算一次 |

### 5.3 逐 cmd 实测结果行

以下为**实测**（真库、真 WS、真 HTTP；写操作玩家 id 24571，幂等用例玩家 id 24573，
跑批时间 2026-11-29）：

| cmd | 消息 | code | 实测结果 | 关键断言 |
| --- | --- | --- | --- | --- |
| 1110 DUNGEON_LIST | `DungeonListResponse` | 0 | 3 种副本、每种 3 档；`stamina=120`、`playerLevel=1`、`attempts=0`、`dailyLimit=3` | modes 非空、levels 非空、stamina > 0 |
| 1111 DUNGEON_CHALLENGE | `DungeonChallengeResponse` | 0 | **WIN**，3 回合，`battleMode=11`、`dungeonId=101`、`attempts=1` | 带战报（battleId + checksum 非空）、modeId/level 回显 |
| 1112 DUNGEON_SWEEP | `DungeonSweepResponse` | 0 | `dungeonId=101`、`times=1`、`staminaCost=6`、有掉落有余额；`dungeon_record` attempts=2 / clears=2 | staminaCost > 0、rewards 非空、balances 非空 |
| 1120 TOWER_INFO | `TowerInfoResponse` | 0 | `maxFloor=100`、`currentFloor=1`、`floors` 100 条、`dailyAttemptLimit=5`、`modeId=21` | floors 非空、maxFloor > 0、currentFloor == 1 |
| 1121 TOWER_CHALLENGE | `TowerChallengeResponse` | 0 | **WIN**，2 回合，`battleMode=21`、`todayAttempts=1`、`todayCleared=1`、层数 1 → 2 | 带战报、todayAttempts == 1 |
| 1130 WORLD_BOSS_LIST | `WorldBossListResponse` | 0 | 3 个 Boss、`hpTotal=120000000 / 900000000 / 6500000000`、排行前 20、`rankSettle` | bosses 非空、至少一个 `open=true`（三个 Boss 的开放日覆盖全周） |
| 1131 WORLD_BOSS_CHALLENGE | `WorldBossChallengeResponse` | 0 | 打 **bossId=3**（2026-11-29 是周日，只有它的 `openDays=[1,4,7]` 含 7）；战斗 **LOSE**（1 级阵容打 70 级 Boss，必输），但 `damage=57` 计入共享血条、`attempts=1`、参战奖照发 | 带战报、attempts ≥ 1、hpTotal > 0、rewards 非空 |
| 1140 DAILY_TASK_LIST | `DailyTaskListResponse` | 0 | 10 条任务、`activity=0`；第 5 / 6 条 `claimable=true` | tasks 非空、至少一条 claimable |
| 1141 DAILY_TASK_CLAIM（第 5 条） | `DailyTaskClaimResponse` | 0 | `taskId=5`、`activity=10`、有奖励有余额 | activity == 10、rewards/balances 非空 |
| 1141 DAILY_TASK_CLAIM（第 6 条） | `DailyTaskClaimResponse` | 0 | `taskId=6`；两条合计 20 活跃度 | taskId 回显 == 6 |
| 1150 ACHIEVEMENT_LIST | `AchievementListResponse` | 0 | 20 条成就 | achievements 非空、每条 goal > 0 |
| 1151 ACHIEVEMENT_CLAIM | `AchievementClaimResponse` | 0 | `achievementId=1`（LORD_LEVEL goal 5，已把君主等级抬到 5）、有奖励 | achievementId 回显、rewards 非空 |
| 1160 SIGNIN_STATE | `SigninStateResponse` | 0 | `canSign=true`、`signedToday=false`、`cycleDays=7`、今天有签到奖励、`makeupAvailable=true` | canSign、todayRewards 非空、makeupAvailable |
| 1161 SIGNIN_CLAIM | `SigninClaimResponse` | 0 | `signDays=1`、`day=1`、有奖励；`signin_record` 落一行 | signDays == 1、rewards 非空 |
| 1162 SIGNIN_MAKEUP | `SigninMakeupResponse` | 0 | `makeup=true`、`signDate=2026-11-28`、`makeupCost=50`、有奖励；`signin_day_record` 两条（11-28 补签 / 11-29 正常） | makeup == true、makeupCost > 0、rewards 非空 |
| 1170 ACTIVITY_BOX_LIST | `ActivityBoxListResponse` | 0 | 5 档、`activity=0`（此时还没领任务） | boxes 非空、第 1 档 reached == false |
| 1171 ACTIVITY_BOX_CLAIM | `ActivityBoxClaimResponse` | 0 | `boxId=1`、`activity=20`（门槛 20）、有奖励有余额 | activity ≥ 20、rewards/balances 非空 |
| 1999（未迁移） | — | **50100** | `ERR_NOT_MIGRATED` | code == 50100 |

**没有只验到错误码的 cmd**：16 个 cmd 全部走到了 `code=0` 的成功路径。
（唯一被验到业务错误码的是幂等用例里的第三次调用——换个 rid 再领同一条每日任务 → 50000
「该每日任务奖励今天已经领过了」，那是**用来证明第一次真的结算掉了**的。）

### 5.4 幂等用例的实测

```
同 rid 第 1 次 → code=0，taskId=5，activity=10，rewards=[silver 2500, coin 25]，balances=[silver/coin]
同 rid 第 2 次 → code=0，rewards 与 balances 与第 1 次**逐项相同**（回放同一份 protobuf）
换 rid 第 3 次 → code=50000（业务错误：今天已经领过了）
daily_task_record 里 (player_id, task_id=5) 的行数 = 1
idem_record 里该 rid 只有 1 行（status=1）
```

### 5.5 回归

| 测试 | 结果 |
| --- | --- |
| `Wave1WsCmdIntegrationTest` | **4/4 通过**（Tests run: 4, Failures: 0, Errors: 0） |
| `WsGatewayIntegrationTest`（既有） | **13/13 通过**（路由改了，没回归） |
| `mvn -B compile -pl game-server -am` | BUILD SUCCESS |

> 并发构建提示：本仓库同时有另外两个 worker 在跑 maven，`serve/protocol/target` 会被互相踩。
> 第一次跑 `WsGatewayIntegrationTest` 时出现了一堆 `NoClassDefFoundError: net/Player$TrackRequest`
> ——那是并发构建把 target/ 写坏，不是代码问题；**重跑一次就绿了**。

---

## 6. 测试前置条件怎么造的

波 1 的写接口都有门槛，新号一个都达不到。测试造的是**测试环境的前置条件**，
业务判定仍在服务端（客户端该看到的错误码一个不少）：

| 前置 | 造的什么 | 为什么 |
| --- | --- | --- |
| 等级 | 把君主（链接卡）等级抬到 5 | 副本第 1 档 `unlockLevel=5`（`playerLevelOf` 取 `max(player.level, 君主等级)`）；顺带让成就 1（LORD_LEVEL goal 5）可领 |
| 已通关 | 补一条 `dungeon_floor_log`（mode 11 / level 1） | 扫荡要求「这一档已经通关过」，否则只能验到「还没通关过，先去打一次」 |
| 布阵 | 复用 `WsGatewayIntegrationTest` 的建号 + 布阵 | `LINEUP_SIZE`（每日任务 6 / 成就 14）算的是非空格子数；挑战类接口也要阵容就绪 |
| 活跃度 | 先领每日任务 5 + 6（各 10） | 宝箱第 1 档门槛 20 活跃度 |
| 签到 | 先签到再补签 | 补签只能补昨天，且每天限 1 次 |
| 世界 Boss | 从 `WORLD_BOSS_LIST` 里挑 `open=true` 的那个 | 三个 Boss 的开放日 `[1,3,5] / [2,4,6] / [1,4,7]` 合起来覆盖全周；写死 id 会在别的周几挂掉 |

---

## 7. 边界与遗留

1. **世界 Boss 的胜负按「伤害排名」判**，不是打输就打赢。
   测试里它是 LOSE，但 `damage` 照常计入共享血条、参战奖照发——这是契约口径，不是缺陷。
2. **`playerPower` / `enemyPower` / `hints` 没进 proto**：波 1 的 REST 响应里也没有这三个字段
   （见 §3.8）。如果内容线希望波 1 也给「差的是战力还是站位」的归因，需要在
   `BattleService#challengeWave1` 补齐后再同步加到 proto——**本轮不擅自加**。
3. **未迁移 cmd 的兜底没动**：仍是 `50100 ERR_NOT_MIGRATED`（`default ->` 分支一字未改）。
4. **`WsCmd.java` 没动**：16 个常量沿用已占好的号；本轮没有新增号段。
5. **号段占用**：`1110~1171` 里 1132~1139、1142~1149、1152~1159、1163~1169、1172~1179 是空位，
   留给后续波 1 扩展（按域每段 10 个、域内留空位的既有约定）。
6. **没有推送**：波 1 这次全是请求-响应，没有服务端主动消息（10000+ 号段未占用）。
7. **客户端侧不在本轮范围**：本轮只做服务端契约 + 路由 + 测试；
   客户端要开始用 WS，得先按 `protocol/wave1.proto` 改自己的通道选择逻辑。
8. **`bossPhases` 的双形态**：服务层里它是 `WorldBossDef.Phase` 记录，
   走 JSON 幂等回放后会变成 Map——`worldBossInfo()` 两种形态都收。
   这条路径今天没被触发（`bossPhases` 只在列表响应里，列表不做幂等回放），
   但留着比将来踩坑强。
