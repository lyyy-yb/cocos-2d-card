# 2a 波 1 · 工作包 3：世界 Boss（周 3 次，全服伤害结算）服务端

> 范围：服务端（`com.game.wave1.worldboss`）+ 集成测试 + 本报告。
> 分支 `2a-wave1`，基线 main `28162a1`。本包**没有**改迁移脚本、共享骨架、`shared-config` 的玩法表。

---

## 一、做了什么

三件事的口径都落在 `WorldBossService` 一处，没有第二份实现。

### 1. 周 3 次怎么算

| 项 | 口径 | 为什么 |
|---|---|---|
| 周期 | `Wave1Time.weekPeriod()` → ISO 周 `yyyy-Www`（周一为一周之首） | 自然周在周日/周一交界会把一次活动切成两半，玩家看到的剩余次数会突然变多 |
| 次数存哪 | `world_boss_record.attempts`，主键 `(player_id, boss_id, period)` | **周期进主键 = 跨周自动重置**，不靠定时任务清零（那样跨周那一瞬间必然有一批人卡在"次数已用完"） |
| 怎么扣 | 条件更新 `UPDATE ... SET attempts = attempts + 1 WHERE ... AND attempts < 上限`，看影响行数 | "先查再改"之间会被并发插进来：两个请求都查到 2，然后都写成 3，次数就多发了一次。条件更新让数据库自己判胜负 |
| 上限来源 | `worldboss.json` 里 Boss 自己的 `weeklyAttempts`，没配就回落表级 | 同一个表级默认 + 单 Boss 覆盖，内容线改一个 Boss 不用动别人 |
| 失败回滚 | 占次数在业务事务里，战斗失败整体回滚 | 服务端报错不该让玩家白白少一次机会 |

产品口径「世界 Boss（每周 3 次）」出自 `doc/00-开发计划.md` §3.3 / 阶段 2 交付表。

### 2. 伤害怎么统计（**只能从事件流算**）

口径：**把 `report.events` 里 `type=DAMAGE` 且 `src` 属于我方（side=1）的 `value` 累加**。

- **为什么不能另算一套**：客户端播放的就是这份事件流，玩家看到的飘字数字正是这些 `DAMAGE` 事件累加出来的。
  服务端若按战力估算、或让引擎直接吐一个总数，就会出现"玩家打了 12000，榜单只有 9800"——这种不一致一旦出现没法解释，玩家会认为榜单在吞伤害。
- **与引擎的胜负判定同源**：`BattleEngine.damageBySide(1)` 做的正是"把 `src` 属于 side=1 的 `DAMAGE` 事件累加"。
  所以榜单分数与战报里"按伤害排名"的 WIN/LOSE 说的是同一件事，不会出现"赢的人伤害更低"。
- **单位归属**：从 `report.units` 快照取（`side==1` → `unitId`）；快照缺失时退回 `src` 前缀规则（`p0~p8` / `e0~e8`，见 `SkillExecutor.unitIdOf`）——宁可算出一个数，也不要静默算成 0。
- **交叉验证**（与实验台 fixture 对拍，`lab/fixtures/battle/wave1-world-boss-v2.json`）：
  该战报里 `src ∈ {p0,p1,p2}` 的 `DAMAGE` 事件为 `8899 + 4283 + 8065 + 1038 = 22285`，
  与 fixture 的 `damageDealt: 22285` **逐位一致**。

### 3. 全服结算怎么聚

| 层级 | 表 | 口径 |
|---|---|---|
| 明细 | `world_boss_battle` | 每次挑战一行（`battle_id` 与战报同源、`period`、本次 `damage`、`result`） |
| 累计 | `world_boss_record` | 本周 `damage` 累加、`attempts` 次数、`best_damage` 单次最高（`GREATEST`） |
| 全服排行 | `world_boss_battle` 聚合 | `(server_id, period)` 过滤 → `GROUP BY player_id` → `SUM(damage)` → `ORDER BY SUM(damage) DESC, player_id ASC` → LIMIT 20 |

- **为什么排行从明细表现算而不是读累计表**：明细表留着才能复核"谁打了一次 500 万"这种单次明细；累计表只有汇总值，出问题没法逐笔对账。
- **同伤害按 player_id 升序**：分数相同时名次必须稳定，否则玩家每次刷新榜单看到名次乱跳，会以为榜单坏了。
- **奖励不论胜负都发**（配置里的一份），走 `SettleService`，`asset_log.reason = WORLD_BOSS`。
  `BattleService.challengeWave1` 的奖励是"赢了才发"，所以世界 Boss **不把奖励交给它发**（传空清单），由本服务自己结算——发奖口径只有一处。

### 4. 战斗规则

- `BattleMode`：`new BattleMode(Wave1Mode.WORLD_BOSS=6, maxRounds, teamSize, enemySize, false, false, false, BattleMode.WIN_DAMAGE_RANK, true, 0, 0, 0L, List.of(), List.of())`
  —— **按伤害排名**，不打输赢只打伤害；不启用替补 / 能量条 / 助战位 / 天平。
- 战报 id 段：`6 段 + bossId`（如 6001）。种子 = (玩家, 战报 id 段, 配置版本, 阵容指纹, 模式 id)。
  - **不同 Boss 必须是不同的段**：否则同一阵容打两个 Boss 会拿到同一串随机数，玩家会看到"换个 Boss 伤害一模一样"，像 bug。
  - **rid 不进种子**：rid 每次都由客户端新生成，进种子等于允许"换个 rid 重摇一次"，玩家能一直摇到高伤害为止。
    种子只由 (玩家, Boss, 配置版本, 阵容) 决定——想打更高只能变强，与主线的"卡关墙"是同一条原则。
- 敌方属性走 `LineupService.enemySide`（与主线怪物同一套算法），战报 `stage_id=0`、`battle_mode=6`。

### 5. 幂等

`rid` 走 `IdempotentService.claim / complete / release`，**放在服务层而不是控制器层**：

- 幂等要挡住的是"同一个 rid 重复累计伤害、重复发奖"，只要有一个调用方绕过控制器就失效了，所以它必须在服务层。
- 但 claim/complete 又不能和业务放进同一个事务：业务失败回滚会把 idem 记录一起带走，release 就没东西可删，"失败后同一个 rid 永远重试不了"。
- 所以用 `TransactionTemplate` 把业务包成独立事务，claim/complete/release 留在事务外，时序与 `BattleController` 完全一致：
  `claim → 业务事务提交 → complete`；异常时 `release` 后抛出。

---

## 二、接口清单

统一外壳 `ApiResponse.ok(rid, data)`；鉴权头 `X-Auth-Token`。

### GET `/api/worldboss/list`

Query：`bossId`（可选，传了则只返回该 Boss，排行也只算该 Boss；不传 = 全部 Boss 合计的全服排行）。

```json
{
  "period": "2026-W48",
  "weeklyAttempts": 3,
  "bosses": [
    {
      "bossId": 1,
      "name": "乱世巨兽",
      "maxRounds": 30,
      "weeklyAttempts": 3,
      "attempts": 1,
      "remainingAttempts": 2,
      "damage": 12345,
      "bestDamage": 12345,
      "rewards": [{"key": "silver", "count": 500}],
      "enemies": [{"slot": 4, "roleId": 10008, "level": 50}]
    }
  ],
  "ranking": [
    {"rank": 1, "playerId": 123, "name": "关羽", "damage": 98765}
  ]
}
```

### POST `/api/worldboss/challenge`

请求体：`{ "rid": "<uuid>", "bossId": 1, "configVersion": "0.20.0" }`

- `configVersion` 走 `ConfigVersionGuard`（铁律 6）：与服务端不一致直接拒，让客户端热更，不允许静默降级开打。
- `rid` 必填（空则 40001）：没有 rid 就没法保证"重发不多发一次奖"。

响应 data：

```json
{
  "stageId": 0,
  "battleMode": 6,
  "result": "WIN",
  "rounds": 12,
  "bossId": 1,
  "bossName": "乱世巨兽",
  "period": "2026-W48",
  "damage": 12345,
  "totalDamage": 12345,
  "attempts": 1,
  "remainingAttempts": 2,
  "bestDamage": 12345,
  "rewards": [{"key": "silver", "count": 500}],
  "balances": {"silver": 5500},
  "report": { "battleId": "BR_<rid>", "seed": "...", "events": [ ... ] }
}
```

错误码：
- Boss 不存在 → `40001`「世界 Boss 不存在：9999」
- 本周次数用完 → `50000`「本周挑战次数已用完（每周 3 次），下周一重置」
- rid 为空 → `40001`（IdempotentService 统一抛）

---

## 三、数据表用法

`V16__wave1_worldboss.sql`（本次**未改**，按分工只读）。

### `world_boss_record` —— 每个玩家在本周对某个 Boss 的累计

| 列 | 写入方 | 读法 |
|---|---|---|
| `(player_id, boss_id, period)` | 主键 | 周期用 ISO 周 `yyyy-Www`，换周即新行 = 次数与累计自动重置 |
| `damage` | 本周累计伤害 | 排行不用它（排行从明细表现算），它是给玩家看"我本周打了多少" |
| `attempts` | 本周已挑战次数 | 与配置 `weeklyAttempts` 比，超了就拒 |
| `best_damage` | 本周单次最高 | `GREATEST(best_damage, 本次)` |
| `server_id` | 玩家所在服 | 排行按服聚合 |

### `world_boss_battle` —— 每次挑战一行明细

| 列 | 写入方 | 读法 |
|---|---|---|
| `battle_id` | 战报里的 `battleId`（与 `battle_report.battle_id` 同源） | 可与战报逐位对照 |
| `period` / `server_id` / `boss_id` | 本次挑战 | 排行过滤条件 |
| `damage` | 本次伤害（事件流累加） | 排行 `SUM` 的来源 |
| `result` | WIN/LOSE/DRAW | **按伤害排名**，不等于传统的"打赢了" |

两张表的分工：累计表给玩家看进度，明细表给运营复核与排行聚合。少了明细表，"谁打了一次 500 万"就没法查。

---

## 四、配置契约（给 WorkBuddy）

### 落位位置与优先级

内容线把文件放到 `shared-config/worldboss.json` 即**覆盖**服务端 jar 内的 provisional 表
（`Wave1Config.read`：shared-config 优先，否则读 classpath `wave1/worldboss.json`）。
provisional 只是占位，**上线前必须由内容线的同名文件覆盖**。

### 完整字段说明

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `weeklyAttempts` | int | 是 | 表级默认：每个 Boss 每周可挑战次数。单个 Boss 配了自己的就用自己的 |
| `maxRounds` | int | 是 | 表级默认：回合上限（不超过 `const.battle.max_rounds` = 30） |
| `bosses[]` | array | 是 | Boss 列表 |
| `bosses[].bossId` | int | 是 | Boss id，客户端用它请求挑战，**只增不改**（已发过的战报与明细靠它对账） |
| `bosses[].name` | string | 是 | 展示名 |
| `bosses[].weeklyAttempts` | int | 否 | 该 Boss 的每周次数；`<= 0` 表示沿用表级 |
| `bosses[].maxRounds` | int | 否 | 该 Boss 的回合上限；`<= 0` 表示沿用表级 |
| `bosses[].rewards[]` | array | 是 | 参战奖励，**不论胜负都发一份** |
| `bosses[].rewards[].key` | string | 是 | 资产 key，见 `ItemKeys`（`coin/silver/stamina/diamond` 或道具 id）。`count<=0` 视为不发 |
| `bosses[].rewards[].count` | long | 是 | 数量 |
| `bosses[].enemies[]` | array | 是 | 敌方阵容，**直接引用 role 表**，不另开 Boss 数值表 |
| `bosses[].enemies[].slot` | int | 是 | 九宫格站位 0~8 |
| `bosses[].enemies[].roleId` | int | 是 | `role.json` 里的卡 id（必须真实存在，否则开战报错） |
| `bosses[].enemies[].level` | int | 是 | 等级，决定属性（走成长曲线） |

未知字段会被忽略（`@JsonIgnoreProperties(ignoreUnknown=true)`），`table` / `note` 这类说明字段可以随便加。

### 完整示例（当前 provisional 内容）

```json
{
  "table": "worldboss",
  "note": "波 1 provisional 表：内容线出 shared-config/worldboss.json 即覆盖本表。胜负按伤害排名（WIN_DAMAGE_RANK），不打输赢只打伤害。",
  "weeklyAttempts": 3,
  "maxRounds": 30,
  "bosses": [
    {
      "bossId": 1,
      "name": "乱世巨兽",
      "weeklyAttempts": 3,
      "maxRounds": 30,
      "rewards": [{"key": "silver", "count": 500}],
      "enemies": [{"slot": 4, "roleId": 10008, "level": 50}]
    }
  ]
}
```

### 你要补的数值

1. **Boss 血量 / 等级**：血量不由这张表直接给——Boss 走 `role.json` 的卡，**血量 = 该卡在该 `level` 的属性**（成长曲线 `growth.k_*`）。
   所以"Boss 血量"等价于两件事：① 选哪张 `role.json` 卡（现在用的是 `roleId=10008`，base hp 17600）；② 它的 `level`（现在 50）。
   要更肉就调 `level`（或换一张血厚的卡 + 多个 slot 组成 Boss 阵容），要换造型就换 `roleId`。
   **`level` 不要超过 `card.max_level`（100）**。
2. **奖励**：现在固定 `silver 500`（不论胜负都发）。请给到货币 key 与数量；想要"按伤害给"需要新增分档字段（当前契约**没有**分档，见第六节遗留项）。
3. **每周次数**：现在表级与 Boss 级都是 **3**。若要按 Boss 不同（如普通 Boss 3 次、稀有 Boss 1 次），只改 `bosses[].weeklyAttempts`。
4. **Boss 数量与站位**：现在只有 1 个 Boss（单怪 `slot 4`）。要加并列 Boss，直接往 `bosses[]` 加；同一 Boss 可放多个怪（多个 `enemies[]`）。

---

## 五、验收命令与实测输出

```
cd E:\youxiworkspace\game-2a-wave1\serve
mvn -B test -pl game-server -am -Dtest=WorldBossServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B -pl game-server -am compile -DskipTests
```

（实测输出见下节。）

---

## 六、边界与遗留

### 伤害口径与客户端一致性怎么保证

1. **单一数据源**：伤害只从 `report.events` 累加，服务端不另算一套；客户端播放的也是这份事件流。
2. **与引擎同口径**：引擎判 `WIN_DAMAGE_RANK` 用的 `damageBySide(1)` 与本服务是同一条规则，榜单分数不会和战报结论打架。
3. **与实验台对拍**：`wave1-world-boss-v2.json` 的 `damageDealt=22285` 与事件流累加逐位一致（见第一节）。
4. **改动风险**：若将来引擎改事件字段（比如 `src` 改名或改成 `srcId`），本服务的累加会静默变成 0。
   兜底是"快照缺失时退回前缀规则"，但字段改名这种情况兜不住。**改事件契约时必须同步改 `WorldBossService.damageOf`**，并重跑实验台的 checksum/replay runner。

### 跨周重置

- 周期在主键里，换周 = 新的一行 → `attempts` 从 0 开始、`damage` 从 0 开始，**不需要定时任务**。
- 边界：ISO 周以**周一**为一周之首。玩家若在周日 23:59 打了第 3 次，周一 00:00 立刻恢复 3 次。
- `world_boss_battle` 的明细**不删**（按周期留着，可复盘上周排行；如需清理另立保留策略）。

### 并发同 rid

- 同 rid 并发：`IdempotentService.claim` 靠 `idem_record` 主键 `(player_id, rid)` 拦住，只有一个请求 `fresh=true` 真正执行，其余回放同一份响应体 → **不会重复累计伤害、不会重复发奖**。
- 不同 rid 并发（同一玩家同时点两次挑战）：次数用条件更新扣，且 `(player_id, boss_id, period)` 行锁串行化，**不会超发次数**。
- 遗留窗口：业务事务已提交、但 `idem.complete` 尚未成功时进程崩溃 → 伤害已入账而 rid 仍停在"处理中"。
  这与 `BattleController` 的既有行为一致（同一个窗口），客户端重试在 `idempotency.processing_timeout_seconds`（600s）后可接管重放。

### 其它遗留 / 待拍板

1. **"按伤害给奖励"尚未实现分档**：当前契约里 `rewards` 是一份固定值，不论输赢都发。
   若要"伤害越高给得越多"，需要新增分档字段（如 `rewardTiers: [{minDamage, rewards]}]`），
   属于配置契约变更，需内容线拍板后再改服务端（本包未擅自扩展契约）。
2. **功能开放闸门未接**：世界 Boss 暂未接 `guide.json` 的功能开放（等级 / 关卡条件），现在只要有合法阵容就能打。
3. **排行只回前 20**：玩家若不在前 20，接口不返回他的名次。要"我的排名"需要再加一段（当前 `ranking` 之外没有返回自己的名次）。
4. **世界 Boss 不消耗体力**：当前实现不扣体力（产品口径未拍板）。
5. **无 WS 通道**：本次只交付 REST（`/api/worldboss/*`），未做 WS cmd 迁移。

---

## 附：本次改动文件

| 文件 | 说明 |
|---|---|
| `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossDef.java` | 配置形状（worldboss.json） |
| `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossService.java` | 业务：列表/排行、挑战、伤害统计、落库、发奖、幂等 |
| `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossController.java` | `/api/worldboss/list`、`/api/worldboss/challenge` |
| `serve/game-server/src/test/java/com/game/biz/WorldBossServiceIntegrationTest.java` | 集成测试（连真库）：1 正例 + 3 反例 |
| `doc/reports/2a-wave1-3-世界Boss.md` | 本报告 |
