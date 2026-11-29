# 2a-wave2-1 擂台（arena）服务端

- 日期：2026-11-29
- 分支：`2a-wave2`（worktree `E:\youxiworkspace\game-2a-wave2`）
- 契约：`doc/contracts/wave2-arena-mail-rank.md` §1（擂台）、§0/§4（号段与评审点）
- 执行：MiniMax（2a 线）

> 本包只做**擂台服务端**：表读写、冻结、匹配、战斗编排、赛季结算、接口与协议。
> 排行榜（rank）与邮件公告（mail）是另外两个 worker 的活，本包没碰它们的目录，
> 也没在 `wave2/rank` 里加擂台榜——擂台自己的赛季积分榜在 `/api/arena/rank`（契约 §1.4 的 1204）。

---

## 1. 本次校验结论（先看这段）

- **三条口径都落地了**：防守阵容**赛季内第一次被挑战时冻结**（`arena_defense` 主键 `(player_id, season_id)`，第一次冻结说了算，对手之后改阵不影响）；真人不足时**用机器人填充**（按战力档配平，档位 id 为负数）；赛季按 `seasonDays` **滚动**、不是自然周（起算用 `arena_season.start_at`）。
- **cmd 已占号**：1200 / 1201 / 1202 / 1203 / 1204，`WsCmd.java` 与 `0a-5-cmd-分配表.md` 同源更新。
- **战报口径**：`battle_report.battle_mode = 41`（ARENA，`Wave1Mode` 只追加常量）、`stage_id = 0`；战报 id 是 `BR_<rid>`（波 1 统一口径），擂台自己的挑战记录 id 是 `ARENA_<rid>`。
- **幂等三道**：请求层 `IdempotentService`（端点标签 `arena.challenge`，业务失败 release）、次数层条件 UPDATE、积分层条件累加；赛季结算靠 `arena_season.state` 抢状态，**重复结算不再发奖**。
- **实测**：`ArenaServiceIntegrationTest` 6/6 通过（连本机 MySQL `sanguo`，真实配置）；全量 `mvn clean test` 241 项全绿。
- **proto 门禁**：本机 `bash` 不可用（`scripts/check-proto.sh` 起不来），已用等价正则逐条核对：
  `protocol/*.proto` **无 map 字段**、17 个文件**全是 proto3**、`frame.proto` 与 `battle.proto` 的必需 message 都在。

---

## 2. 文件清单

| 文件 | 动作 | 说明 |
|---|---|---|
| `serve/game-server/src/main/java/com/game/wave2/arena/ArenaDef.java` | 新增 | 配置行 record（契约 §1.3 的 14 个字段）+ 表形状 `{"table":"arena","rows":[...]}` |
| `serve/game-server/src/main/java/com/game/wave2/arena/ArenaConfig.java` | 新增 | 配置读取：`shared-config/arena.json` 优先，jar 内 `wave2/arena.json` 兜底 |
| `serve/game-server/src/main/resources/wave2/arena.json` | 新增 | jar 内 provisional 默认值（内容线的表还没落位） |
| `serve/game-server/src/main/java/com/game/wave2/arena/ArenaSeasonService.java` | 新增 | 赛季：开赛季 / 查赛季 / 结算发奖（名次分档） |
| `serve/game-server/src/main/java/com/game/wave2/arena/ArenaService.java` | 新增 | 业务层：候选对手 / 挑战 / 冻结 / 机器人 / 记录 / 积分榜 |
| `serve/game-server/src/main/java/com/game/wave2/arena/ArenaController.java` | 新增 | REST 5 个端点（`/api/arena/*`） |
| `protocol/arena.proto` | 新增 | 协议契约（cmd 1200~1204），风格照 `rank.proto` |
| `serve/game-server/src/main/java/com/game/wave1/Wave1Mode.java` | 改 | **只追加** `ARENA = 41` 与 `nameOf` 的 `"ARENA"` 分支，既有 id 一个没动 |
| `serve/game-server/src/main/java/com/game/ws/WsCmd.java` | 改 | `ARENA_BASE` 占位常量换成 5 个明确常量（**只改这一处**） |
| `serve/game-server/src/test/java/com/game/biz/ArenaServiceIntegrationTest.java` | 新增 | 集成测试（连本机 MySQL，真实 HTTP 路径） |
| `doc/reports/0a-5-cmd-分配表.md` | 改 | 波 2 擂台 1200 段占号表 |

**没有新增迁移文件**（V19 已写好：`arena_season` / `arena_record` / `arena_defense` / `arena_battle`），
没有改既有 `protocol/*.proto`，没有动 `db/migration/**`、`app/**`、`lab/**`、`shared-config/**`、
`wave2/rank/**`、`wave2/mail/**`、`com/game/biz/**`。

---

## 3. 接口清单与 cmd 号段

| cmd | REST | 消息（proto） | 说明 |
|---|---|---|---|
| 1200 | `GET /api/arena/info` | `arena.ArenaInfoRequest/Response` | 当前赛季、我的积分与名次、今日剩余次数 |
| 1201 | `GET /api/arena/opponents` | `arena.ArenaOpponentsRequest/Response` | 候选对手：同服真人 + 机器人填充 |
| 1202 | `POST /api/arena/challenge` | `arena.ArenaChallengeRequest/Response` | 挑战（`rid` 必填，幂等） |
| 1203 | `GET /api/arena/records` | `arena.ArenaRecordsRequest/Response` | 我的挑战记录（最近 20 条） |
| 1204 | `GET /api/arena/rank` | `arena.ArenaRankRequest/Response` | 赛季积分榜（前 N 名 + 我的名次） |

常量：`WsCmd.ARENA_INFO=1200`、`ARENA_OPPONENTS=1201`、`ARENA_CHALLENGE=1202`、
`ARENA_RECORDS=1203`、`ARENA_RANK=1204`（号段 1200~1209，剩下 5 个留给后续）。
**1205（`POST /api/arena/settle`）没有占号**——见 §8「边界与遗留」。

### 请求参数

| 参数 | challenge | 说明 |
|---|---|---|
| `rid` | 必填 | 幂等键（UUID）。为空直接拒（40001），不猜不自动生成 |
| `defenderId` | 必填 | **正数 = 玩家 id；负数 = 机器人**（`-(档号 + 1)`，例如 `-1` = 机器人第 0 档） |

### 响应（`/api/arena/challenge` 摘）

`result`（WIN/LOSE/DRAW）、`won`、`scoreDelta`、`score`、`wins`、`losses`、
`dailyUses` / `dailyCount` / `remainingUses`、`seasonId`、`defenderId`、`defenderIsBot`、
`defenderPower`、`rewards`、`balances`、`report`（完整战报）、`stageId=0`、`battleMode=41`、
`battleId="ARENA_<rid>"`、`rounds`。

---

## 4. 三个口径（冻结 / 机器人 / 赛季）

### 4.1 防守阵容冻结

- **什么时候冻结**：赛季内**第一次**有人挑战这个对手时，把对手**此刻**的主阵容冻进 `arena_defense`。
- **谁说了算**：`arena_defense` 主键是 `(player_id, season_id)`，写入用
  `ON DUPLICATE KEY UPDATE player_id = player_id`（空更新），**已有快照不会被后来的改阵覆盖**。
  并发时以库里的为准（谁先写谁算），不会出现同一份快照两个版本。
- **快照存什么**：九宫格槽位 + `roleId` + **等级** + 冻结时的 `hp/atk/def`（已含阵营加成）+ 阵营 + 冻结时的战力。
  记等级是必须的：速度、暴击这些属性按 `role × 等级` 算，只记最终属性的话回放时算出来的速度会变。
- **回放怎么复现**：`BattleService.Wave1Enemy(slot, roleId, level, hp, atk, def)`——
  技能 / 速度 / 暴击按 `roleId × 等级` 重算（与原战斗同一条算法），
  `hp/atk/def` 用冻结值覆盖（覆盖发生在阵营加成**之后**，所以冻结值就是最终值）。
- **对手改阵不影响已冻结的记录**：实测见 §7 的「对手改阵后已冻结的防守阵不变」。
- **已知偏差**：君主那 1 格的 4 槽装配技能（`player_lord.equipped_json`）在回放时按 role 模板取
  （君主模板行的技能是空的）。玩家自己给君主装配过技能时，回放与原战斗有这一点差异。
  **战报本体（`battle_report.report` 里的单位快照）不受影响**——回放以战报为准。

### 4.2 机器人填充

- **什么时候用**：同服 ±`matchRangePct`% 战力区间内的真人不够时用机器人补（契约 §1.1：新号期的主要对手来源）。
  区间里一个都匹配不到时，按战力差从小到大补最近的档位，**榜单不许是空的**。
- **怎么配平**：配置表 `botPowerBase / botPowerStep / botCount` 给的是「目标战力阶梯」。
  每档 = 「固定的小怪阵容 + 反解出来的等级」：用二分法找让队伍战力最贴近目标值的等级。
- **匹配用实际战力**：反解出来的实际战力才是匹配依据（不是名义目标值）。
  目标低于 1 级战力时取 1 级，实际值会高于名义值——匹配用实际值，所以不会把玩家骗进一个「其实很强」的机器人局。
- **机器人 id 是负数**：`-(档号 + 1)`。落 `arena_battle.defender_id` 时记 **0**（那列是 `BIGINT UNSIGNED`，机器人没有玩家行）。
- **机器人不进 `arena_defense`**（外键指向 `player`），按档号确定性重建，同一档永远是同一套阵容。

### 4.3 赛季

- **周期**：从**第一次有人开赛**起算 `seasonDays` 天，**不是自然周**（契约 §1.5）。
  区间是 `arena_season.start_at ~ end_at`，起止时间用**数据库时钟**（`NOW()`），
  不跟 JVM 时钟漂（库里比较用的也是 `NOW()`）。
- **赛季号**：服内递增（`arena_season` 主键是 `(season_id, server_id)`）。
  `arena_record` 主键没有 `server_id`，但 `player_id` 全局唯一且一个玩家只属于一个服，所以不会撞号。
- **开赛季并发**：两个请求可能算出同一个 `season_id`，靠主键撞掉一个；撞掉的那个重新读，读到对方开好的就用它——
  **宁可两个人共用一个赛季，也不要两个赛季并存**（并存会让玩家在两个赛季里各有一份积分）。
- **结算**：
  - 幂等靠 `arena_season.state`：条件 UPDATE（`WHERE state = 0`）抢状态，**抢不到就是已经结算过了，直接返回现状、不再发奖**。
  - 改状态与发奖在**同一个事务**里：发奖中途失败会连状态一起回滚，不会出现「一半人拿到奖、一半人没拿到」。
  - 名次口径与排行榜一致：分数降序、`player_id` 升序，**同分共享名次**（1、1、3）。
  - **名次档**：契约没给切分规则，本实现按**按名次等分成 `seasonRewardDropIds.size()` 档**，
    第 1 档拿数组第 1 个 dropId。同分共享名次 → 同一名次一定落在同一档。这条是 provisional 口径（见 §8）。
  - 资产流水 rid 用 `ARENA_SEASON_<赛季号>_<玩家id>`（结算没有客户端请求，但流水要能反查）。

---

## 5. 幂等、次数与积分

| 环节 | 机制 |
|---|---|
| 请求层 | `IdempotentService`（端点标签 `arena.challenge`）。同 rid 重放回放同一份响应；业务失败必须 `release`，否则这个 rid 永久占住、客户端再也重试不了 |
| 每日次数 | `arena_record.daily_uses`，**条件 UPDATE**（`WHERE period <> ? OR daily_uses < ?`）：跨天自动归零（period 换成今天、计数置 1），「今天还能不能打」与「今天打了几次」是同一个原子判断 |
| 积分 | `UPDATE arena_record SET score = score + ?` 条件累加，与胜负、次数扣减、战报落库在**同一个事务**里 |
| 赛季结算 | `arena_season.state` 条件 UPDATE 抢状态（见 §4.3） |

周期口径统一走 `Wave1Time.todayPeriod()`（Asia/Shanghai，`yyyy-MM-dd`），与波 1 同一处，不另写一份日期格式化。

**奖励**：胜发 `winDropId`、负发 `loseDropId`（**0 = 不发**），走 `SettleService`（唯一的资产入口），
流水来源 `ARENA_REWARD` / `ARENA_SEASON_REWARD`。

**种子**：`BattleService.Wave1BattleRequest.battleId` 按（赛季、对手）派生（号段 950000+，与主线 101~403、
塔 900000+ 不重叠）。种子**不含 rid**——同一套阵容打同一个对手结果一致，玩家不能靠重发请求刷出想要的胜负。

---

## 6. 配置

- **权威表**：`shared-config/arena.json`（内容线的，**目前还没落位**）。
- **兜底**：jar 内 `wave2/arena.json`（本次新增的 provisional 副本，形状与权威表逐字段一致）。
  读取顺序：config-dir 优先 → classpath 兜底。**两层形状必须一样**，否则就是「同一个读取器、两种文件形状」。
- 当前生效的 provisional 值（`seasonDays=7`、`dailyCount=5`、`matchRangePct=30`、`winScore=10`、
  `loseScore=-2`、`winDropId=9801`、`loseDropId=9802`、`seasonRewardDropIds=[9810,9811,9812]`、
  `botPowerBase=300000`、`botPowerStep=200000`、`botCount=8`、`modeId=41`）。

---

## 7. 测试实测结果

> 集成测试：`serve/game-server/src/test/java/com/game/biz/ArenaServiceIntegrationTest.java`，
> 连本机 MySQL `sanguo`（root 空密码），走真实 HTTP 路径（MockMvc）。

```
[INFO] Running com.game.biz.ArenaServiceIntegrationTest
[INFO] Tests run: 6, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 14.37 s -- in com.game.biz.ArenaServiceIntegrationTest
[INFO] Tests run: 6, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

用例清单：

| # | 用例 | 断言要点 |
|---|---|---|
| 1 | 候选对手 | 真人不足时列表里有机器人（id 为负、有战力）；同服同档真人也会出现 |
| 2 | 挑战机器人 | 战报 `battle_mode=41` / `stage_id=0` / `battle_id=BR_<rid>`；`arena_battle` 有 `ARENA_<rid>` 一行；积分按胜负增减；次数 +1、剩余次数 −1；奖励按胜者档/安慰档到账；`/info` 与 `/rank` 读的是同一份档案 |
| 3 | 同一 rid 重放 | 积分、次数、余额都不再变；战报与擂台记录各只有一条 |
| 4 | 每日次数 | 第 6 次被拒（50000，提示含「次数」），被拒不扣次数 |
| 5 | 冻结不变 | 对手升到 80 级并换槽位后，第二次挑战用的防守方单位（槽位/cardId/hp/atk）与第一次逐项一致；快照里记的仍是冻结时的等级 |
| 6 | 赛季结算 | 三个人按名次各拿自己那一档；重复结算 `alreadySettled=true`、不再发奖、余额不变 |

测试用**专用服**（`擂台集成测试专用服`），不跟其它用例共用 1 号服：同服真实玩家会进候选对手列表，
别的用例留下的玩家会让「真人有几个」变成不确定的数。专用服里每次用例前清空擂台数据并把 `player.power` 归零
（匹配用这个缓存列）。

---

## 8. 对内容线的诉求（待拍板 / 待补）

1. **`shared-config/arena.json` 还没落位**：当前跑的是 jar 内 provisional 副本。请按契约 §1.3 的形状出一份权威表
   （`{"table":"arena","rows":[{...}]}`，14 个字段），服务端会自动优先读它。
2. **机器人阶梯数值**：provisional 用 `300000 / 200000 / 8`（8 档目标战力 30 万 → 170 万；
   实际档位由等级反解，1 级是下限，所以最低档的实际战力高于 30 万）。
   契约示例是 `100000 / 20000 / 20`（10 万 → 48 万）——那一档区间只够 1 级新号，
   中期玩家（实测约 91 万战力）**一个都匹配不上**，机器人会退化成「补最近的档」而不是「按档匹配」。请确认取哪一组。
3. **安慰奖比胜者档大**：`winDropId=9801`（coin30 / silver3000）、`loseDropId=9802`（coin60 / silver6000）——
   按字段对应关系，**打输拿得比打赢多**。请确认这是笔误还是有意为之（若要反过来，改配置即可，不用改代码）。
4. **赛季名次档的方向**：`seasonRewardDropIds=[9810,9811,9812]`，而这三个 drop 的值是**递增**的
   （300/30000 < 330/33000 < 360/36000）。本实现按契约字面「数组顺序 = 名次档」→ 第 1 名拿 9810（最小的一档）。
   若内容线要「名次越高奖越好」，把数组倒序或把 drop 值改成递减即可 —— **改数据就行，不用改代码**。
5. **名次档切分规则**：契约没给。本实现按「参与结算的人按名次等分成 N 档」（N = 数组长度），
   例：3 人 3 档 → 1/2/3 名各一档；10 人 3 档 → 1~4 名第 1 档、5~7 名第 2 档、8~10 名第 3 档。请确认。
6. **机器人阵容**：现在取 `role.json` 里**最靠前的 5 个怪物**（当前是 80001~80005，都是无技能小怪），
   靠等级配平战力。请确认这个取法，或给一张「机器人专用阵容表」。
7. **匹配用的战力口径**：候选真人按 `player.power` 缓存列筛选（表上有 `idx_server_power` 索引），
   我自己的战力用现算值。请确认战力刷新的时机够（升卡 / 换阵 / 领奖回血后都要刷到 `player.power`）。

---

## 9. 边界与遗留

- **契约 §1.4 的 1205（`POST /api/arena/settle`）本波只落了服务层**：
  `ArenaSeasonService.settleSeason(serverId, seasonId)` / `settleCurrentSeason(serverId)`，
  已可被定时任务或管理端调用；**REST 端点与 cmd 常量没有占号**（本包只被授权落 1200~1204 这 5 个号）。
  接管理端时补一个端点 + 一个常量即可，结算逻辑不用动。
- **只允许同服挑战**：跨服挑战需要先做跨服匹配，本实现直接拒（40001）。
- **匹配区间不作为挑战的准入条件**：±30% 只用来**生成候选列表**；客户端拿任意 `playerId` 都能挑战。
  每日次数（5 次）已经限住了「反复刷弱对手」的收益，没有再加一道校验。
- **赛季结束的处理**：本实现是「赛季时间到就自动开新赛季，旧赛季等结算」。契约 §4 议题 3
  （赛季结束后还能不能打）没有冻结答案，这里按「不能打、等结算」处理。
- **机器人不进 `arena_defense`**：没有 `player` 行、外键过不去；按档号确定性重建，效果等价。
- **`arena_record` 主键没有 `server_id`**（契约如此）：跨服同赛季号复用时靠 `player_id` 全局唯一保证不撞。
- **君主编排技能在回放里有偏差**（见 §4.1）：要修得把装配技能也存进快照并在回放时还原，
  需要 `Wave1Enemy` 支持技能字段 —— 那是 `com/game/biz/**`，本包不动。
- **没有把擂台积分写进 `wave2/rank`**：rank 包不归本包管，也没有 ARENA 榜类型；擂台积分榜在 `/api/arena/rank`。
- **`/api/arena/opponents` 的查询次数**：候选真人逐个查阵营 / 赛季档案 / 是否已冻结（约 3 次 × 最多 20 人）。
  都是主键或索引命中，MVP 够用；要压到 3 次查询得改成 `IN (...)` 批量取，等真实流量出来再动。
