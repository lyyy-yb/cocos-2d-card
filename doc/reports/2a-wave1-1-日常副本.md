# 2a 波 1 工作包 1：日常副本（经验 / 金币 / 装备）服务端

- 日期：2026-11-29
- 范围：`serve/game-server/src/main/java/com/game/wave1/dungeon/**`（新建）、`serve/game-server/src/test/java/com/game/biz/DungeonServiceIntegrationTest.java`（新建）、本报告
- 分支：`2a-wave1`（worktree `E:\youxiworkspace\game-2a-wave1`，基线 main `28162a1`）
- 状态：**服务端已落地并跑通真库集成测试；数值仍为 provisional，等内容线出 `shared-config/dungeon.json`**

---

## 一、做了什么

日常副本三种（经验 / 金币 / 装备）共用的服务端闭环：校验 → 开战 → 结算 → 记账 → 面板查询。

| 文件 | 职责 |
| --- | --- |
| `serve/game-server/src/main/java/com/game/wave1/dungeon/DungeonDef.java` | 配置形状（`dungeon.json` → record）：三种副本 / 每层（层号、经验、常规奖励、首通奖励、敌人） |
| `serve/game-server/src/main/java/com/game/wave1/dungeon/DungeonService.java` | 业务逻辑：次数与体力校验、开战、结算、经验、次数与首通记账、面板查询 |
| `serve/game-server/src/main/java/com/game/wave1/dungeon/DungeonController.java` | REST 接口 + rid 幂等（`claim / complete / release`） |
| `serve/game-server/src/test/java/com/game/biz/DungeonServiceIntegrationTest.java` | 连本机 MySQL 的集成测试（7 个用例） |

**没有新建任何迁移、也没有改共享骨架**：`dungeon_record` / `dungeon_floor_log` 复用已写好的 `V15__wave1_dungeon_tower.sql`；
`Wave1Config` / `Wave1Time` / `Wave1Mode` / `BattleService.challengeWave1` 一律只读引用。

### 三种副本的差异（全部在配置里，代码只有一份）

| | 经验副本 | 金币副本 | 装备副本 |
| --- | --- | --- | --- |
| `modeId` | 2 | 3 | 4 |
| `key` | EXP | GOLD | EQUIP |
| 每日次数（provisional） | 3 | 3 | 2 |
| 体力/次（provisional） | 5 | 5 | 8 |
| 主要产出 | 玩家经验（`level.exp`）+ 少量银两 | 银两 | 银两 + 装备道具（`player_item`） |
| 敌方（provisional 第 1 层） | `roleId=10001` lv3 | `roleId=10002` lv3 | `roleId=10003` lv3 |

> provisional 数值出处：`serve/game-server/src/main/resources/wave1/dungeon.json`（内容线出 `shared-config/dungeon.json` 即覆盖）。

三种副本的**流程完全相同**，差别只在配置：发什么、发多少、每天几次、每次多少体力。
写成三份实现早晚会走偏——一种副本漏扣体力、另一种漏记次数，而玩家只会看到"这个副本的规矩怎么和别的副本不一样"。

### 与主线一致的六条口径

1. **失败不扣体力、不发奖、不发经验**（`DungeonService` 扣体力只在 WIN 分支）；
2. **体力在开打前就查**（打赢了才发现扣不动，玩家看到的是"胜利了却没结算"）；
3. **敌方属性走 `LineupService.enemySide`**——副本怪物与主线怪物同一套数值算法，不存在两套数值真相；
4. **开战统一走 `BattleService.challengeWave1`**——战报外形、种子派生、结算、落库只有一份实现；
5. **战报 `stage_id=0`、`battle_mode=副本 modeId`**（非关卡玩法没有主线关卡号）；
6. **rid 幂等**：`同一 rid 重放 = 同一份战报 + 同一份结算`，业务失败必须 release。

---

## 二、接口清单

统一外壳 `ApiResponse`（`code=0` 为成功；`traceId` 随响应返回）。会话走请求头 `X-Auth-Token`。

### 1. `GET /api/dungeon/list`

| 项 | 内容 |
| --- | --- |
| 入参 | 只有请求头 `X-Auth-Token` |
| 返回 `data` | `period`（今日 yyyy-MM-dd）、`stamina`（当前体力）、`modes[]` |
| `modes[]` 每项 | `modeId` / `key` / `name` / `dailyLimit` / `staminaCost` / `attempts`（今日已挑战）/ `clears`（今日通关）/ `remaining`（剩余次数，-1 = 不限）/ `levels[]` |
| `levels[]` 每项 | `level`（层号）/ `exp`（该层给的经验）/ `firstClear`（**是否已首通**）/ `rewards`（常规奖励）/ `firstRewards`（首通额外奖励，未配时为空） |

> 次数与首通**真读库**（`dungeon_record` / `dungeon_floor_log`），不返回假数据：面板是玩家决定"今天还打不打"的唯一依据。

### 2. `POST /api/dungeon/challenge`

| 项 | 内容 |
| --- | --- |
| 请求体 | `{rid, modeId, level}`：`rid` 必填（幂等键）、`modeId` = 2/3/4、`level` = 层号（从 1 开始） |
| 返回 `data` | 见下 |
| 错误 | 参数非法（副本不存在 / 层不存在 / 缺 rid）→ `40001`；次数用完 / 体力不足 → `50000`（均带中文提示） |

`data` 字段：

| 字段 | 含义 |
| --- | --- |
| `result` | `WIN` / `LOSE` / `DRAW`（**打输也是 code=0**，不是请求失败） |
| `modeId` / `level` | 本次副本与层号 |
| `firstClear` | 本次是否首通（打赢且该层第一次通关） |
| `rewards` | 本次实际发放（首通 = 常规 + 首通额外，同 key 已合并） |
| `balances` | 变动后余额（含 stamina） |
| `expGained` / `exp` | 本次获得经验 / 当前总经验 |
| `playerLevel` | 玩家当前等级（`player.level`，见 §六 边界） |
| `attempts` / `clears` / `remaining` | 今日次数与剩余 |
| `battleMode` | 战斗模式 id（= `modeId`） |
| `rounds` / `report` | 回合数与完整战报（与主线同形） |

---

## 三、数据表用法

| 表 | 记什么 | 写入点 |
| --- | --- | --- |
| `dungeon_record` | **今日次数**：`(player_id, mode_id, period)` 一行，`attempts` = 今日挑战次数（打赢打输都记），`clears` = 今日通关次数 | 每次挑战 `INSERT ... ON DUPLICATE KEY UPDATE attempts = attempts + 1` |
| `dungeon_floor_log` | **每层首通**：`(player_id, mode_id, level)` 一行，`battle_id` = 首通那一场的战报 id | 开战前 `INSERT IGNORE` 占位（插入成功 = 首通），打输则删掉占位 |
| `battle_report` | 战报落库：`battle_mode` = 副本 modeId（2/3/4），`stage_id` = 0 | 由 `BattleService.challengeWave1` 统一落库 |
| `asset_log` | 结算流水，`reason` = `DUNGEON`（本次新增的结算来源常量） | `SettleService.settle`（体力扣减 + 奖励发放） |
| `player_item` | 装备道具（`rewards[].key` 不是四种货币时） | `SettleService.settle` 的道具分支 |
| `player.exp` | 玩家经验（**不是结算资产**，见 §六） | `DungeonService` 直接 `UPDATE player SET exp = exp + ?` |

**为什么首通要"先占位、输了再撤"**：奖励清单是开战的入参，首通必须在开战前判定；
如果按"先查有没有再插"的老写法，两个并发请求会同时判定为首通，首通奖励发两份。
占位写在同一事务里，并发的第二个请求会卡在主键上等第一个事务结束——首通因此只发一次。

**为什么 attempts 记打输的**：迁移注释里 `attempts` 的语义是"今日已挑战次数"，`clears` 是"今日通关次数"，两者分开。
产品若要求"打输不占次数"，只需改 `DungeonService#bumpProgress` 一处（把 `attempts + 1` 挪进 won 分支）。

---

## 四、配置契约（给 WorkBuddy）

### 4.1 契约与优先级

- 文件名：`shared-config/dungeon.json`（**内容线出这个文件即覆盖服务端内置的 provisional 表**，字段同名同义，不用改服务端代码）；
- 服务端读取顺序：`shared-config/dungeon.json` 优先 → 没有则读 jar 内 `wave1/dungeon.json`（provisional，仅兜底，上线前必须被覆盖）；
- 改表**要重启服务端**（数值表是"改表即重启"的量级，不做热更，避免一半请求用新表一半用旧表）。

### 4.2 字段说明

| 字段 | 类型 | 必填 | 含义 |
| --- | --- | --- | --- |
| `modes[]` | 数组 | 是 | 三种副本；顺序即客户端展示顺序 |
| `modes[].modeId` | int | 是 | 战斗模式 id，**只能取 2 / 3 / 4**（2 经验、3 金币、4 装备），会进战报表 `battle_mode` 与种子派生，**只能追加不能改写** |
| `modes[].key` | string | 是 | 业务键（`EXP` / `GOLD` / `EQUIP`），客户端按它取图标与文案 |
| `modes[].name` | string | 是 | 中文名，服务端原样下发 |
| `modes[].dailyLimit` | int | 是 | 每日挑战次数上限；`<= 0` 表示不限次 |
| `modes[].staminaCost` | int | 是 | 每次挑战消耗体力；**打输不扣**（与主线同口径） |
| `modes[].maxRounds` | int | 是 | 回合上限；`<= 0` 回落到 `const.battle.max_rounds`（30） |
| `modes[].levels[]` | 数组 | 是 | 层列表（难度档） |
| `levels[].level` | int | 是 | 层号，从 1 开始 |
| `levels[].exp` | long | 否 | 胜利获得的**玩家经验**（走 `player.exp`，不走结算）；`0` = 不给经验 |
| `levels[].rewards[]` | 数组 | 否 | 常规奖励，每次胜利都发 |
| `levels[].rewards[].key` | string | 是 | `coin` / `silver` / `stamina` / `diamond` 走钱包；**其它 key 一律当道具落 `player_item`** |
| `levels[].rewards[].count` | long | 是 | 数量（正数） |
| `levels[].firstRewards[]` | 数组 | 否 | **首通额外**奖励；不写时首通按"额外再发一份常规奖励"处理 |
| `levels[].enemies[]` | 数组 | 是 | 敌人 |
| `levels[].enemies[].slot` | int | 是 | 九宫格站位 0~8 |
| `levels[].enemies[].roleId` | int | 是 | `role.json` 里的卡 id（`roleType=MONSTER` 的 8000x 段，或任何 HERO 卡） |
| `levels[].enemies[].level` | int | 是 | 该怪的等级（属性按 role 基础值 × 等级成长现算） |

### 4.3 完整示例（provisional 现状，可直接覆盖）

```json
{
  "modes": [
    {
      "modeId": 2,
      "key": "EXP",
      "name": "经验副本",
      "dailyLimit": 3,
      "staminaCost": 5,
      "maxRounds": 30,
      "levels": [
        {
          "level": 1,
          "exp": 50,
          "rewards": [{"key": "silver", "count": 200}],
          "enemies": [{"slot": 1, "roleId": 10001, "level": 3}]
        }
      ]
    }
  ]
}
```

### 4.4 需要 WorkBuddy 补的数值

| 项 | 现状 | 需要补 |
| --- | --- | --- |
| 层数 | 每种副本**只有第 1 层** | 每种 3~5 层的层号、敌人等级、站位 |
| 每日次数 / 体力 | 3 / 3 / 2 次；5 / 5 / 8 体力 | 与中后期养成节奏对齐的正式值 |
| 常规奖励 | 银两 200 / 500 / 100（装备副本另有 1 个道具） | 每层的正式数值 |
| 首通奖励 | **未配**（当前按"额外再发一份常规奖励"） | 每层 `firstRewards` |
| 经验 | 只有经验副本第 1 层给 50 | 金币 / 装备副本是否给经验、给多少 |
| 敌人 | `roleId` 10001/10002/10003、`level` 3 | 建议改用 `roleType=MONSTER` 的 8000x 段（10001~10003 是 HERO 卡，会带 4 个技能，强度比杂兵高一档） |

> **实测参考（provisional 数值）**：新手阵容（君主 + 初始卡，**卡 1 级**）能打赢三种副本的第 1 层（服务端实测，三个 modeId 都是 WIN）。
> 也就是说 provisional 第 1 层目前**没有难度门槛**——内容线给第 2 层及以后时，按"第 1 层教学、第 2 层开始要养成"的节奏来抬。

---

## 五、验收命令与实测输出

### 5.1 集成测试（连本机 MySQL `sanguo`）

```
cd E:\youxiworkspace\game-2a-wave1\serve
mvn -B test -pl game-server -am -Dtest=DungeonServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
```

> PowerShell 下带点的 `-D` 参数要加引号（`-Dsurefire.failIfNoSpecifiedTests=false` 不加引号会被拆成两个参数，报 "Unknown lifecycle phase"）。

实测输出（`serve/game-server/target/surefire-reports/com.game.biz.DungeonServiceIntegrationTest.txt` 原文）：

```
-------------------------------------------------------------------------------
Test set: com.game.biz.DungeonServiceIntegrationTest
-------------------------------------------------------------------------------
Tests run: 7, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 8.440 s -- in com.game.biz.DungeonServiceIntegrationTest
```

maven 摘要行：

```
[INFO] Tests run: 7, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 8.440 s -- in com.game.biz.DungeonServiceIntegrationTest
[INFO] Tests run: 7, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

### 5.2 编译

```
cd E:\youxiworkspace\game-2a-wave1\serve
mvn -B -pl game-server -am compile -DskipTests
```

```
[INFO] Reactor Summary for sanguo-server 0.1.0-SNAPSHOT:
[INFO] sanguo-server ...................................... SUCCESS [  0.004 s]
[INFO] sim-core ........................................... SUCCESS [  0.557 s]
[INFO] config-loader ...................................... SUCCESS [  0.076 s]
[INFO] protocol ........................................... SUCCESS [ 27.492 s]
[INFO] game-server ........................................ SUCCESS [ 14.744 s]
[INFO] BUILD SUCCESS
```

### 5.3 七个用例分别验了什么

| 用例 | 断言 |
| --- | --- |
| `newPlayerChallengesExpDungeon` | code=0、`result=WIN`、`battleMode=2`、战报行 `stage_id=0` + `battle_mode=2`、`attempts=1` / `clears=1` / 首通行 1、`player.exp` +50、体力 −5、银两 +400（首通两份 200） |
| `listShowsTodayUsageAndFirstClear` | 面板有三种副本、`period` = 今日、`attempts=1`、`remaining=2`、打过的那层 `firstClear=true`、层上带 `exp` |
| `allThreeModesAreWired` | 2/3/4 三个 modeId 各能开打，各落一份自己的战报（`battle_mode` 分别 2/3/4），次数各记各的；装备副本打赢后背包（`player_item`）里确实有装备 |
| `dailyLimitExceededIsRejected` | 打满 3 次后第 4 次被拒（提示含"次数"）、被拒不占次数、不发奖 |
| `notEnoughStaminaIsRejected` | 体力 0 时被拒（提示含"体力不足"）、不占次数、不落战报、不发经验、体力不变 |
| `levelNotExistsIsRejected` | 第 99 层被拒（提示含"层"）、不占次数、不落战报 |
| `sameRidReplayDoesNotDoubleReward` | 同一 rid 重放：同一份战报 checksum、不重复发奖、不重复发经验、不重复占次数、不落两份战报 |

---

## 六、边界与遗留

### 6.1 经验（exp）不是结算资产

- 结算（`SettleService`）只认 `coin` / `silver` / `stamina` / `diamond` 与道具 id；把 `exp` 塞进去会被当成**道具**落进 `player_item`，而不是玩家经验。
- 所以经验走 `UPDATE player SET exp = exp + ?`，**不写 `asset_log`**——那张表记的是"钱包余额"语义（变动前后各多少），经验是养成进度不是余额，硬塞进去只会让对账口径变脏。
- 代价：经验变动**没有流水**。"我的经验怎么没加上"这类客诉只能看战报（`rewards`/`expGained` 在战报响应里有）。
  若以后要流水，正解是给经验开一张独立的表或把 `exp` 提升为一等资产（改 `ItemKeys` + `SettleService`），而不是在副本里手写一行 `asset_log`。

### 6.2 玩家等级（`player.level`）

- `const.json` 里**没有经验→等级的曲线表**，`player.level` 目前也没有任何代码在推进（全仓只有 `player_card.level` 在动）。
- 所以本次只累计 `player.exp`，响应里回传 `playerLevel`（如实回读当前值），**不猜升级曲线**——数值归内容线，服务端不自己发明成长公式。
- 内容线补上等级曲线后，接入点只有一处：`DungeonService#playerLevelOf` 与加经验那行。

### 6.3 装备道具 id 从哪来

- 由内容线在 `dungeon.json` 的 `rewards[].key` 里给（provisional 写的是 `equip_sword_1`）。
- 服务端的规则很简单：**四种货币之外的一切 key 都当道具**，落进 `player_item`（`item_key` = 该 key）。
- 当前仓库**没有道具表**，所以服务端不校验这个 id 是否"存在"——它只需要稳定且唯一（改名 = 玩家背包里两件装备）。
  等道具表落地后，服务端应在这里补一道 id 存在性校验（否则写错 id 会变成"玩家拿到了一个不存在的道具"）。

### 6.4 跨时区与跨天口径

- 每日次数按 `Wave1Time.todayPeriod()`（`Asia/Shanghai`，与数据库连接时区 `serverTimezone=Asia/Shanghai`、运营口径一致）；**不跟机器时区漂**。
- `dungeon_record` 的 `period` 进主键，跨零点自然换行，不需要定时任务归档。
- 副本战斗走 `Wave1Time` 的统一口径，塔 / 世界 Boss 也用同一套（`com.game.wave1.Wave1Time`）——不会出现"副本按服务器时区、塔按本地时区"差一天的问题。

### 6.5 其它遗留

- **扫荡（sweep）没做**：本次只交付手动挑战。副本扫荡是客户端高频需求，建议下一波加（复用 `BattleService.sweep` 的"一次扣齐体力、一次发齐掉落"口径）。
- **副本没有独立的 `GuideDef` 开放门槛**：不跟主线一样"通关 X 后开放"，进副本只看体力与次数。
- **`dungeon_record` 不做历史归档**：`period` 进主键，每天每副本一行，玩家多了表会慢慢变大；量级上来后再按月归档。
- **配置缓存**：配置首次访问时读入并缓存在 `DungeonService` 里，改表要重启（与 shared-config 其余表同口径）。
- **打输时 `rewards` 返回空清单**（与主线同口径）：奖励是开战前算的（首通必须早判），打输了没发就清空，
  别让客户端显示没拿到的战利品。**这条分支本波没有用例覆盖**——provisional 第 1 层连 1 级新手都打得赢，
  要构造「打输」场景得先由内容线给一层强敌（或临时把敌人等级调高）。
- **失败仍然占一次每日次数**（`attempts` 记「今日已挑战次数」）：失败不扣体力、不发奖，但次数照占。
  若产品口径是「打输不占次数」，改 `DungeonService#bumpProgress` 一处即可。

---

## 七、遇到的问题与处理

| 问题 | 处理 |
| --- | --- |
| 副本战斗第一次想用"兼容模式"跑（`modeId=0`），但引擎把 `modeId=0` 当兼容模式保留值 | 改用副本自己的 modeId（2/3/4），它同时进战报表与种子派生 |
| 首通奖励需要"开战前判定"，但奖励清单是开战的入参 | 改成"开战前 `INSERT IGNORE` 占位、打输删占位"，并发下首通只发一次 |
| `rewards` 里同 key 出现两次（常规 + 首通）时，客户端会看到两条奖励 | 在下发前按 key 合并（`silver 200` + `silver 200` → `silver 400`） |
| 工作树里多个 worker 并行构建，`protocol/target/classes` 在我编译时被清掉，偶发 `NoSuchFileException`（`net.Misc$PingResponseOrBuilder.class` 等） | 判定为**环境竞争、非代码问题**：重试即绿（本报告的实测输出均为重试后的成功运行）。另在 `E:\youxiworkspace\_verify-dungeon`（serve/protocol/shared-config 的独立副本）复跑，同样全绿 |
| PowerShell 把 `-Dsurefire.failIfNoSpecifiedTests=false` 拆成两个参数导致 "Unknown lifecycle phase" | 该参数要加引号 |
