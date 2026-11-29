# 2a 波 1 · 工作包 2：试炼塔（100 层）服务端

> 范围：服务端（`com.game.wave1.tower`）+ 集成测试 + 本报告。
> 分支 `2a-wave1`，基线 main `28162a1`。
> 本包**没有**改迁移脚本、共享骨架（`wave1/Wave1*.java`、`biz/BattleService.java`）、`shared-config` 的玩法表。
> 数值全部来自 `tower.json`：服务端不内置任何层数 / 敌人 / 奖励数值。

## 一、做了什么

### 1. 层配置解析：显式层优先，没列的层按公式推导

`tower.json` 里的层有两条来源，**显式 `floors` 优先**：

| 优先级 | 来源 | 适用 |
|---|---|---|
| 1 | `floors[]` 里显式列出的层 | 内容线逐层定制的层 |
| 2 | `pattern` 公式推导 | 其余所有层（1..maxFloor） |

推导公式（服务端与内容线必须一致，见 `TowerDef.Pattern` 的 javadoc）：

- 敌人槽位 = `pattern.enemySlots`，第 i 个槽位配 `pattern.roleIds` 的第 `i mod 角色数` 个角色；
- 敌人等级 = `baseLevel + (层号 − 1) × levelStep`；
- 银两 = `rewardSilverBase + (层号 − 1) × rewardSilverStep`。

做成这样而不是手写 100 条，是为了改难度时只改一个公式——100 行手写数值里改错一行谁也看不出来，
而玩家会在那一层莫名卡住。

**推导不出来就返回「这一层没有配置」**（40001），不瞎编一层敌人出来：塔层是内容线的内容，
服务端自己造层意味着数值真相分叉。

### 2. 进度读写：当前层与历史最高层分开记

`tower_record` 里 `cur_floor` 是「下一次能打的层」，`max_floor` 是「历史最高层」。
两者在塔里恰好相等，但口径不同——将来加「回退层」或「重置奖励」时只有分开记才接得住。

### 3. 开战编排：不自己算战斗

敌方属性、站位、阵营加成全部走 `LineupService.enemySide`（与主线同一套算法），
战斗与战报落库走 `BattleService.challengeWave1`，结算走 `SettleService`。
塔的敌人与主线敌人是同一套算法，不会出现「塔上战力算得高却打不过」这种只在塔上冒出来的问题。

### 4. 幂等

`rid` 走 `IdempotentService.claim / complete / release`（控制器层），失败必须 release——
否则这次失败会把 rid 永久占住，客户端重试永远拿不到结果。
同 rid 重放回放**同一份**战报与结算：不重复扣次数、不重复发奖、不重复落战报。

### 5. 每日次数与跨天归零：合成一条条件 UPDATE

```sql
UPDATE tower_record SET
  today_attempts = IF(period = ?, today_attempts + 1, 1),
  today_cleared = IF(period = ?, today_cleared, 0),
  period = ?
WHERE player_id = ? AND (period <> ? OR today_attempts < ?)
```

「今天打过几次」和「今天还能不能打」必须是**同一个原子判断**：先查再扣的话，两个并发请求
会一起看到还有次数，然后一起打出去。影响行数为 0 就是次数用完（50000）。

跨天归零口径统一在 `Wave1Time.todayPeriod()`（Asia/Shanghai），不跟着机器时区漂。

### 6. 敌方战力是现算的

`/api/tower/info` 返回的 `enemyPower` 走 `lineups.power(lineups.enemySide(...))`，
与战斗吃的是同一份单位。手填的「推荐战力」在改怪物等级、改权重之后会悄悄过期，
而那正是卡关时玩家最依赖的一个数。

## 二、接口清单

两个接口都在 `com.game.wave1.tower.TowerController`（`@Profile("!local")`，`/api/tower`），
统一 `ApiResponse.ok(rid, data)` 外壳，token 走 `X-Auth-Token` 请求头。

### GET `/api/tower/info`

塔信息。**无副作用**（不建进度行，不写库），无 rid。

| 字段 | 类型 | 含义 |
|---|---|---|
| `maxFloor` | int | 塔的总层数（配置 `maxFloor`，当前 100） |
| `currentFloor` | int | 当前层（下一层能打的层；全部通关后为 `maxFloor + 1`） |
| `bestFloor` | int | 历史最高层 |
| `clearedFloors` | int | 已通关层数（= `bestFloor`） |
| `dailyAttemptLimit` | int | 每日挑战次数上限（配置 `dailyAttemptLimit`，当前 5） |
| `todayAttempts` | int | 今日已挑战次数（跨天自动归零） |
| `todayCleared` | int | 今日已通关层数 |
| `maxRounds` | int | 每场回合上限 |
| `allCleared` | boolean | 是否已通关全部层数 |
| `enemies` | array | 当前层敌人预览：`{slot, roleId, level}` |
| `enemyPower` | long | 当前层敌方战力（**现算**，非配置手填） |
| `playerPower` | long | 我方战力（没上阵时为 0） |

### POST `/api/tower/challenge` —— 请求体 `{rid, floor}`

`rid` 必填且必须每次请求唯一（真实客户端是 UUID v4）。
**只能挑战当前层**（`tower_record.cur_floor`）；楼层不存在或超过 `maxFloor` 直接拒。

响应 `data`：

| 字段 | 含义 |
|---|---|
| `floor` / `result` / `won` | 本次挑战的层与结果（`WIN`/`LOSE`/`DRAW`） |
| `firstClear` | 塔里每层只能通一次（通了就往上走），所以「通关」必然就是「首通」 |
| `rewards` | 胜利时发的奖；**失败时是空数组**（不返回「本该发的」，免得客户端弹出发奖飘字） |
| `balances` | 结算后的各项余额 |
| `report` / `rounds` / `stageId`(=0) / `battleMode`(=5) | 完整战报（与主线同形，可回放） |
| `currentFloor` / `bestFloor` | 挑战后的当前层 / 历史最高层 |
| `todayAttempts` / `todayCleared` / `dailyAttemptLimit` | 今日计数 |

错误码：

| 场景 | code | 提示 |
|---|---|---|
| 非当前层 | 50000 | 只能挑战当前层（第 N 层），第 M 层要先打通前面的层 |
| 每日次数用完 | 50000 | 今日试炼塔挑战次数已用完（每日上限 5 次），明天再来 |
| 楼层超过 `maxFloor` | 40001 | 楼层超出上限：试炼塔最高 100 层 |
| 该层没有配置 | 40001 | 该层没有配置：第 N 层 |
| 已通关全部层数 | 50000 | 已通关试炼塔全部层数（共 100 层） |
| 缺 rid / floor | 40001 | 缺少参数 rid / floor |
| 阵容未就绪 | 50000 | （沿用 `FormationService` 的文案） |

## 三、数据表用法

### `tower_record` —— 试炼塔进度（主键 `player_id`）

| 列 | 谁写 | 说明 |
|---|---|---|
| `player_id` / `server_id` | 首次挑战 | 玩家与区服，FK 到 `player` |
| `max_floor` | 通关时 `GREATEST(max_floor, 本层)` | **历史最高层**（成就与奖励的依据） |
| `cur_floor` | 通关时 `= 本层 + 1` | **当前层**（下一次能打的层）；全部通关后为 `maxFloor + 1` |
| `period` | 每次消耗次数时 | 当天日期 `yyyy-MM-dd`（Asia/Shanghai），跨天判定就靠它 |
| `today_cleared` | 通关时 +1 | 今日通关层数（跨天归零） |
| `today_attempts` | 每次挑战 +1 | 今日挑战次数（跨天归零；**失败也计数**） |

**行什么时候建**：第一次**真的打起来**时才建（`ensureRow` 在挑战事务内）。
被拒的请求（层不对、次数用完、没上阵）整个事务回滚，**不留痕**——
集成测试里用 `towerRowCount == 0` 断言了这一点。

### `tower_floor_log` —— 每层挑战记录（主键 `(player_id, floor)`）

| 列 | 说明 |
|---|---|
| `floor` | 层号 |
| `result` | `WIN` / `LOSE` / `DRAW`（**失败也写**） |
| `battle_id` | 那一场的战报 id（`BR_` + rid），用来回看 |
| `created_at` | 最近一次挑战时间 |

写失败记录是为了回答「我第 37 层卡了多久」——答案在这张表的 `LOSE` 行加上 `today_attempts`。

**限制**：主键是 `(player_id, floor)`，所以同一层只保留**最近一次**结果
（先 LOSE 后 WIN 则该行变成 WIN）。要留全量尝试历史需要加 `attempt` 维度，那是改表的事，本次没做。

## 四、配置契约（给 WorkBuddy）

### 落位位置与优先级

| 优先级 | 位置 | 说明 |
|---|---|---|
| 1 | `shared-config/tower.json` | **内容线的权威表，落这里就生效** |
| 2 | `serve/game-server/src/main/resources/wave1/tower.json` | jar 内置 provisional 兜底（内容线的表没到位时服务端也能起来） |

读取入口：`Wave1Config.read("tower", TowerDef.class)`。服务端**不内置任何数值**，
塔的总层数、次数上限、回合上限、敌人、奖励全部来自这张表。

### 完整字段说明

| 字段 | 类型 | 必填 | 当前值 | 含义 |
|---|---|---|---|---|
| `maxFloor` | int | 是 | 100 | 塔的总层数；超过它的层一律 40001 |
| `dailyAttemptLimit` | int | 是 | 5 | 每日挑战次数上限（**打输也计数**） |
| `maxRounds` | int | 是 | 30 | 每场战斗回合上限；不得超过 `const.battle.max_rounds`（也是 30） |
| `teamSize` | int | 否 | 缺省 5 | 我方上场人数上限（与 `const.formation.max_warriors` 同口径，君主另占 1 格） |
| `enemySize` | int | 否 | 缺省 = 该层实际敌人个数 | 敌方上场人数上限 |
| `floors[]` | array | 否 | 见下 | **显式层表**（优先） |
| `floors[].floor` | int | 是 | — | 层号，从 1 开始 |
| `floors[].rewards[]` | array | 否 | — | 通关奖励；`{"key":"silver","count":120}`；空 = 这层不发奖 |
| `floors[].enemies[]` | array | 否 | — | 敌人；`{"slot":1,"roleId":10001,"level":6}` |
| `pattern` | object | 否 | 见下 | **兜底公式**（显式表里没列的层走它） |
| `pattern.enemySlots[]` | int[] | 是 | `[1,4,7]` | 敌方槽位（九宫格 0..8） |
| `pattern.roleIds[]` | int[] | 是 | `[10001,10002,10003]` | 敌方角色池，按槽位顺序取用，不够就循环 |
| `pattern.baseLevel` | int | 是 | 6 | 起始等级 |
| `pattern.levelStep` | int | 是 | 2 | 每层等级增量 |
| `pattern.rewardSilverBase` | long | 是 | 120 | 起始银两 |
| `pattern.rewardSilverStep` | long | 是 | 30 | 每层银两增量 |

> 未知字段会被忽略（`@JsonIgnoreProperties`），所以表里可以带 `table` / `note` 之类的注释字段。

### 显式 floors 与 pattern 的优先级

**显式 `floors` 优先，`pattern` 兜底。** 同一层号同时出现在两边时，**以显式层为准**
（集成测试 `explicitFloorsWin` 断言第 1、2 层走显式表，`derivedFloorFollowsPattern`
断言第 3 层走公式）。

当前 provisional 表的内容：

```json
{
  "table": "tower",
  "note": "波 1 provisional 表：内容线出 shared-config/tower.json 即覆盖本表。floors 为显式层表，pattern 为兜底公式（未列出的层按公式推导）。",
  "maxFloor": 100,
  "dailyAttemptLimit": 5,
  "maxRounds": 30,
  "floors": [
    { "floor": 1, "rewards": [{"key": "silver", "count": 120}],
      "enemies": [{"slot": 1, "roleId": 10001, "level": 6}] },
    { "floor": 2, "rewards": [{"key": "silver", "count": 150}],
      "enemies": [{"slot": 1, "roleId": 10001, "level": 8}, {"slot": 4, "roleId": 10002, "level": 8}] }
  ],
  "pattern": {
    "enemySlots": [1, 4, 7],
    "roleIds": [10001, 10002, 10003],
    "baseLevel": 6,
    "levelStep": 2,
    "rewardSilverBase": 120,
    "rewardSilverStep": 30
  }
}
```

### 100 层数值怎么补

当前只有 2 层显式，第 3~100 层全靠 `pattern` 推。**你要补的有两条路，选一条即可**：

**路线 A：只调 pattern（省事，改一处生效 98 层）**
现在公式推出来的第 3~100 层是「固定 3 个敌人（槽位 1/4/7，角色 10001/10002/10003），等级 6→204，银两 180→3090」。
也就是说 100 层下来玩家会**反复打同三个角色**，这条曲线大概率不是最终想要的。
要分段的话有两条路：

- 分段就写显式层：比如每 10 层一个「里程碑层」用 `floors` 显式覆盖（显式优先，天然支持分段）；
- 或者把 `roleIds` 扩成 10~20 个角色池（按槽位顺序取用 + 循环），让角色有轮换。

**路线 B：写满 100 条 `floors`（自由度最高，服务端不用改）**
字段形状与上表一致；每层都要给 `enemies`（或留空 = 这层没有敌人）与 `rewards`（或留空 = 不发奖）。

**补数值时必须注意的三条**：

1. `roleId` 必须能在 `shared-config/role.json` 里查到，否则开战时直接抛「角色不存在」——
   表写错会让那一层**所有人都打不了**（不是打输，是报错）。
2. 敌人等级不要超过 `role.json` 的成长曲线能算的范围（曲线是 `base × (1 + k × (lv−1)^1.35)`，长整数不溢出，Lv200+ 无问题）。
3. `rewards[].key` 必须是 `SettleService` 认识的 key（当前货币：`coin` / `silver` / `stamina` / `diamond`），
   其它 key 会落到道具表。

**改完怎么验**：服务端只读表，不用重新发版，但**配置版本号（`version.json` 的 `configVersion`）要跟着 bump**
——否则客户端与服务端的配置版本对不上，`ConfigVersionGuard` 会以 50010 拒绝开打。

## 五、验收命令与实测输出

### 5.1 集成测试（本包新增）

```powershell
cd E:\youxiworkspace\game-2a-wave1\serve
mvn -B test -pl game-server -am "-Dtest=TowerServiceIntegrationTest" "-Dsurefire.failIfNoSpecifiedTests=false"
```

实测输出（原文）：

```text
[INFO] Tests run: 9, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 8.694 s -- in com.game.biz.TowerServiceIntegrationTest
[INFO] Tests run: 9, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

（`Time elapsed` 每次跑不一样，上面是最后一次实跑的数字；其余三行是固定的。）

9 条用例（连真库 MySQL `sanguo`）：

| 用例 | 断言要点 |
|---|---|
| `infoReturnsProgressAndEnemyPower` | code=0；当前层 1、历史最高 0、已通关 0、次数上限 5、总层数 100 |
| `firstFloorClearAdvancesProgressAndStoresReport` | code=0；结果 WIN；当前层 1→2、历史最高 1；`tower_record` 三个计数正确；**战报落库 `battle_mode=5`、`stage_id=0`**；层记录写入；银两 +120 |
| `sameRidIsSettledOnlyOnce` | 同 rid 两次：第二次回放同一结果；**不多发奖、不多扣次数、不多推一层、只落一条战报** |
| `challengeNonCurrentFloorIsRejected` | 50000 + 文案含「当前层」；次数不扣、层数不变、不留进度行 |
| `floorBeyondMaxIsRejected` | 40001 + 文案含「上限」；次数不扣、不留进度行 |
| `dailyAttemptLimitIsEnforced` | 前 5 次打得进去（次数 5/5），第 6 次 50000 + 文案含「次数」 |
| `challengeWithoutFormationIsRejected` | 没上阵 50000；次数不扣、不留进度行 |
| `explicitFloorsWin` | 第 1、2 层走显式表：敌人个数/等级/槽位/奖励与配置逐项相等 |
| `derivedFloorFollowsPattern` | 第 3 层走公式：3 敌（槽位 1/4/7，角色 10001/10002/10003）、等级 10、银两 180 |

### 5.2 编译

```powershell
cd E:\youxiworkspace\game-2a-wave1\serve
mvn -B -pl game-server -am compile -DskipTests
```

实测输出（原文）：

```text
[INFO] Compiling 14 source files with javac [debug target 17] to target\classes
[INFO] Compiling 78 source files with javac [debug target 17] to target\classes
[INFO] BUILD SUCCESS
```

### 5.3 数据库实测痕迹

跑完测试后直接查库（证明战报与进度真的落库了）：

```text
mysql> SELECT battle_id, player_id, stage_id, battle_mode, result FROM sanguo.battle_report WHERE battle_mode=5 ORDER BY created_at DESC LIMIT 4;
battle_id                                    player_id  stage_id  battle_mode  result
BR_win-572c206f-d52d-41c8-b92c-8585dc466fec  16181      0         5           WIN
BR_limit-4-146d6366-8c25-4634-86c0-009164655b6f  16176  0         5           LOSE
BR_limit-3-a32372f6-488f-414a-a655-501bcec99302  16176  0         5           LOSE
BR_limit-2-fa39e18d-b51d-4a48-b2e5-8cb116acb8ee  16176  0         5           LOSE

mysql> SELECT player_id, max_floor, cur_floor, period, today_cleared, today_attempts FROM sanguo.tower_record ORDER BY updated_at DESC LIMIT 4;
player_id  max_floor  cur_floor  period      today_cleared  today_attempts
16174      1          2          2026-11-29  1             1
16176      2          3          2026-11-29  2             5
16181      1          2          2026-11-29  1             1
16142      2          3          2026-11-29  2             5

mysql> SELECT player_id, floor, result, battle_id FROM sanguo.tower_floor_log ORDER BY created_at DESC LIMIT 4;
player_id  floor  result  battle_id
16176      2      WIN     BR_limit-1-7195ed5c-e1b5-444d-97a1-4c9a7d8b95c3
16176      3      LOSE    BR_limit-4-146d6366-8c25-4634-86c0-009164655b6f
16176      1      WIN     BR_limit-0-3d1deb8d-e3b9-4369-9210-62376d9106ed
16174      1      WIN     BR_replay-e94e8a10-c8e1-4787-9f51-87412b86195e
```

读法：`16176` 是「每日次数用完」那条用例的玩家——5 次挑战里赢了第 1、2 层（`cur_floor` 推进到 3），
输了第 3、4 层（层数不推进但次数照扣），第 5 次之后被次数上限挡住；
`today_attempts=5`、`today_cleared=2`。`battle_report.stage_id=0`、`battle_mode=5` 也在这里被实证。

## 六、边界与遗留

### 每日次数与层数的关系（**要拍板**）

`dailyAttemptLimit=5` 且**打输也计数**：照现在的配置，100 层要**至少 20 天**才能通完
（每天 5 次、每次最多推 1 层）。这两个数的关系是内容线的决策，服务端只照表执行：

- 要「一周内通完 100 层」→ 次数上限要放到 ~20，或改成「只有通关才扣次数」；
- 要「细水长流、每天 5 层」→ 现在的配置就合适；
- 要「打输不扣次数」→ 需要改 `today_attempts` 的扣减时机（当前是在开战**前**扣的，
  失败也扣）。**这条还没定，服务端按「失败也扣」实现**，要改的话只动 `TowerService.challenge` 里那条 UPDATE。

### 跨时区口径

周期一律用 `Wave1Time.todayPeriod()`（Asia/Shanghai），与 `const` 表、数据库连接时区一致。
玩家在其它时区时，「今天」按运营时区算（不是设备本地时区）——这是全局口径，不是塔单独定的。

### 层奖励与首通奖励是否区分

**当前不区分**：塔里每层只能通一次（通了 `cur_floor` 就往上走），所以「通关」必然是「首通」，
`firstClear` 恒等于「本次是否胜利」。
如果内容线要「首通额外奖」有两种做法：**推荐**在 `floors[].rewards` 里直接写总奖励（简单、不加字段），
或者加一个 `firstRewards[]` 字段（服务端要改，且奖励要在「通关」与「首通」两种语义下分别发放）。
本次**没有**加 `firstRewards` 字段。

### 其它遗留

- **`tower_floor_log` 只留每层最近一次结果**（主键 `(player_id, floor)`）：同层多次失败只看到最后一条，
  完整尝试历史需要加 `attempt` 维度（改表，本次没做）。
- **`cur_floor` 会大于 `maxFloor`**：全部通关后是 `maxFloor + 1`（= 101），表示「没层可打了」，
  任何挑战都返回 50000「已通关全部层数」。没有另加「已通关」标志位，也就不用改表。
- **结算来源 `asset_log.reason` 用字面量 `TOWER_REWARD`**：`SettleService` 是公共类，本包不碰它；
  而日报与客诉要按玩法聚塔的流水，没有独立来源就只能和主线混在一起。要收进 `SettleService` 的常量表由内容线/协调方决定。
- **配置在进程启动后缓存一次**（`TowerService.def()`）：改 `tower.json` 需要重启服务端才生效
  （与 `SharedConfig` 的行为一致）。改动要跟 `configVersion` 一起 bump。
- **没有做功能开关（guide）**：塔对所有玩家开放。没做「通关 X 关后开放」的引导门禁——
  如果要加，形态是 `GuideService.requireOpen(playerId, ...)`，和主线扫荡一个套路。
- **没有扫荡**：塔只能一层一层打（扫荡要另设计奖励口径与次数口径）。
- **`tower_record` 行是第一次真打起来时才建的**：查 `/api/tower/info` 不会建行（无副作用）。

### 验收期的环境干扰（不是本包的问题，但会影响复现）

本包验收时，同一 worktree 里**有其它 worker 在并行跑 Maven**，共用同一个 `target/` 目录，
出现过两类假失败，原始报错（都发生在**本包之外**的包上）：

① `protocol/target/classes` 被并发重写，协议自己的测试找不到类：

```text
[ERROR] /E:/youxiworkspace/game-2a-wave1/serve/protocol/src/test/java/protocol/BattleReportRoundTripTest.java:[3,21] 找不到符号
[ERROR]   符号:   类 battle.Battle.BattleReport
[ERROR]   位置: 类 protocol.BattleReportRoundTripTest
```

② 别的包的类在 `target/classes` 里半新半旧，Spring 装配时炸：

```text
Caused by: java.lang.NoClassDefFoundError: com/game/wave1/achievement/AchievementDef$Achievement
Caused by: java.lang.ClassNotFoundException: com.game.wave1.achievement.AchievementDef$Achievement
```
**判断办法**：错误发生在**本包之外的包/类**上（`protocol` 的测试、`wave1.achievement` 的 bean），
且源码本身没问题，就是并发构建。
规避：等其它构建空闲再跑验收命令；或只跑本模块（`mvn -B test -pl game-server`，不带 `-am`）——
本包两种跑法都实测过全绿。

另外，本包第一次跑测试时数据库被 Flyway 从 v14 迁到 v17（V15/V16/V17 三份迁移一起生效），
而 `shared-config/version.json` 当时还声明 `sqlVersion=14`，`SqlVersionChecker` 会拒绝启动
（「数据库结构版本与配置声明不一致」）。该文件由其属主随后改到 17，与本包无关；
**注意：任何 db profile 的测试都会触发这个迁移，之后所有 worktree 的 db 测试都依赖 `sqlVersion` 与库对齐。**

## 附：本次改动文件

| 文件 | 说明 |
|---|---|
| `serve/game-server/src/main/java/com/game/wave1/tower/TowerDef.java` | 新增：`tower.json` 的配置 record（显式层 / pattern / 可选 teamSize / enemySize） |
| `serve/game-server/src/main/java/com/game/wave1/tower/TowerService.java` | 新增：层解析、进度读写、开战编排、每日次数与跨天归零 |
| `serve/game-server/src/main/java/com/game/wave1/tower/TowerController.java` | 新增：`GET /api/tower/info`、`POST /api/tower/challenge`（rid 幂等） |
| `serve/game-server/src/test/java/com/game/biz/TowerServiceIntegrationTest.java` | 新增：9 条集成测试（连真库） |
| `doc/reports/2a-wave1-2-试炼塔.md` | 新增：本报告 |

未改动：迁移脚本、共享骨架（`wave1/Wave1*.java`、`biz/BattleService.java`）、`shared-config`、其它包与测试。
