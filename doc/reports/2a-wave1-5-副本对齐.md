# 2a 波 2 · 波 1 遗留包 A 对齐：日常副本（解锁门槛 / 经验 / 扫荡）

- 日期：2026-11-29
- 范围：`serve/game-server/src/main/java/com/game/wave1/dungeon/**`、`serve/game-server/src/test/java/com/game/biz/DungeonServiceIntegrationTest.java`、本报告
- 分支：`2a-wave2`（worktree `E:\youxiworkspace\game-2a-wave2`，基线 main `191c818`）
- 状态：**服务端三项已落地并跑通真库集成测试（16/16 全绿）；两项内容线缺口仍未闭合（经验 `exp` 字段、装备副本的装备道具）；标准 maven 命令当前被两个**他人范围**的问题挡住（§六），已用等价的独立编译 + JUnit 启动器实测通过**

> 对应波 1 集成报告（`doc/reports/wave1-integration.md` §4）遗留第 3、7 项：
> 3. 副本 `unlockLevel` 只下发不拦截；无 exp 字段；装备副本不发装备
> 7. 副本扫荡未做

---

## 一、三件事做了什么

### 1. `unlockLevel`：从"只下发"变成"真拦截"

| 改动 | 位置 |
| --- | --- |
| 挑战入口第一道校验：等级不够 → `BizException(ErrorCode.FEATURE_LOCKED, "需要 X 级才能挑战（当前 Y 级）")` | `DungeonService.java:206`（挑战） + `DungeonService.java:535`（`requireUnlocked`） |
| 扫荡同样受这道门约束（副本都没开，谈不上扫荡） | `DungeonService.java:306` |
| 列表下发「是否已解锁 + 差几级」：`unlocked` / `levelGap`（每档）+ `playerLevel`（顶层） | `DungeonService.java:131` |

**为什么用 `FEATURE_LOCKED(40300)` 而不是 `BIZ_ERROR(50000)`**：客户端要靠这个码把按钮置灰、并显示"还差 N 级"；
和"次数用完""体力不足"混在一个码里，客户端只能统一弹一句"打不了"，玩家不知道自己该升级还是该等体力。

**等级口径（与任务书给的口径有一处偏离，理由见下）**：
`playerLevelOf`（`DungeonService.java:519`）= `max(player.level, 君主等级)`，
君主等级取 `MAX(player_card.level) JOIN player_lord`——与 `TaskService` 的 `LORD_LEVEL` **同一条 SQL**。

> **偏离说明（重要）**：任务书写的是"取 `player.level`，与 `TaskService` 的 LORD_LEVEL 一致"，但这两句在当前代码里**并不一致**：
> `TaskService` 的 `LORD_LEVEL` 读的是**链接卡等级**（`TaskService.java:136`），不是 `player.level`；
> 而全仓 **没有任何一处推进 `player.level`**（grep `UPDATE player SET` 只命中 `player.power`，卡升级只动 `player_card.level`），
> 它恒为 1。只按 `player.level` 拦的话，**所有玩家连第 1 档（unlockLevel=5）都进不去，副本功能等于死掉**。
> 因此取两者较大值：现在靠君主等级（真实且随卡升级推进）放行，内容线补上等级曲线并开始维护 `player.level` 之后，这道门槛自动跟随，不用改服务端。
> 这条已同步给内容线（§三·4）。

### 2. `exp`：可选字段 + 明确告警（不静默）

| 改动 | 位置 |
| --- | --- |
| `DungeonDef.Row` 增加**可选** `long exp`（表里没写 = 0 = 不发经验） | `DungeonDef.java:67` |
| 胜利时按 `exp` 加经验：`UPDATE player SET exp = exp + ?`（**不走结算**） | `DungeonService.java:553`（`grantExp`）+ 挑战/扫荡两处调用 |
| 读表时**逐档点名** WARN | `DungeonService.java:408`（`warnMissingExp`） |
| 列表标注：`exp` / `expConfigured` / `expNote="未配经验"` | `DungeonService.java:131` |

实测 WARN（测试运行时真实打出的日志，逐档一行）：

```
WARN  c.game.wave1.dungeon.DungeonService - dungeon.json 的 id=101 没有 exp 字段，经验副本不发经验（type=EXP，modeId=11，第 1 档）
WARN  c.game.wave1.dungeon.DungeonService - dungeon.json 的 id=102 没有 exp 字段，经验副本不发经验（type=EXP，modeId=11，第 2 档）
WARN  c.game.wave1.dungeon.DungeonService - dungeon.json 的 id=103 没有 exp 字段，经验副本不发经验（type=EXP，modeId=11，第 3 档）
WARN  c.game.wave1.dungeon.DungeonService - dungeon.json 的 id=201 没有 exp 字段，金币副本不发经验（type=COIN，modeId=12，第 1 档）
...（201~303 共 9 行，每档一条）
```

**为什么经验不能塞进结算**：结算（`SettleService`）只认 `coin/silver/stamina/diamond` 与道具 id，
塞进去会被当成**道具**落进 `player_item`——玩家背包里凭空多出一个"exp"道具，经验栏纹丝不动。
代价是**经验没有流水**（`asset_log` 记的是钱包余额语义），经验来源只能看战报与接口返回的 `expGained`。

### 3. 扫荡：`POST /api/dungeon/sweep`

请求体 `{rid, dungeonId, times}`；`dungeonId` 直接用权威表的**行 id**（101 / 201 / 301 …），
客户端列表里拿到什么就传什么，少一次"档号 → 行 id"的换算，就少一处对不上的可能。

| 环节 | 口径 |
| --- | --- |
| 幂等 | `IdempotentService` claim / complete / release，**业务失败必须 release**（`DungeonController.java:106`） |
| 次数上限 | `times ∈ [1, const.sweep.max_times=10]`，否则 `PARAM_INVALID` |
| 等级门槛 | 同挑战：`FEATURE_LOCKED` |
| 首通前置 | **没通关过这一档直接拒绝**（"先去打一次再扫荡"）——没打过就发首通奖 = 白送首通奖，没打过就发常规奖 = 跳过战斗白拿掉落 |
| 每日次数 | `attempts + times > dailyCount` → 拒绝（**扫荡按次数扣，绕不过上限**） |
| 体力 | `stamina × times` 一次扣齐，不够则拒绝（"体力不足：扫荡 N 次需要 M 点"） |
| 发奖 | 一次发齐：体力 + `dropId` 的掉落 × times，**不发 `firstDropId`**（首通奖励通关时才有） |
| 经验 | 按 `exp × times` 发（与挑战同口径） |
| 战报 | **不产生战报**（主线扫荡也不产生），不写 `battle_report` |
| 记账 | `dungeon_record`：`attempts += times`、`clears += times` |

---

## 二、接口与字段

### `GET /api/dungeon/list`（新增字段）

| 字段 | 位置 | 含义 |
| --- | --- | --- |
| `playerLevel` | 顶层 | 玩家当前等级（解锁口径） |
| `levels[].unlocked` | 每档 | 是否已解锁（客户端据此置灰） |
| `levels[].levelGap` | 每档 | 还差几级（已解锁为 0） |
| `levels[].exp` | 每档 | 该档给的经验（当前表里全是 0） |
| `levels[].expConfigured` | 每档 | 表里是否配了 `exp` |
| `levels[].expNote` | 每档 | 未配时为 `"未配经验"` |

### `POST /api/dungeon/challenge`

请求体不变（`{rid, modeId, level}`）。新增：等级不足返回 `40300 FEATURE_LOCKED`；
响应新增 `expGained` / `playerLevel`。

### `POST /api/dungeon/sweep`（新）

请求体 `{rid, dungeonId, times}`；返回 `dungeonId / modeId / type / level / times / staminaCost / rewards / expGained / balances / playerLevel / attempts / clears / remaining`。

---

## 三、对内容线的诉求（**必须闭合，否则功能是空的**）

### 1. 经验副本需要 `exp` 字段（或一条"经验 drop"）

- `shared-config/dungeon.json` 现在 **9 行全部没有 `exp` 列**（`101~103` 经验副本也一样）。
- `shared-config/drop.json` 里**没有任何经验道具**（全文 grep `exp` **零命中**），结算只认 coin/silver/stamina/diamond 与道具 id。
- 结论：**当前配置无法表达"经验副本发玩家经验"**。服务端已把 `exp` 做成可选字段并按表发（配了就发），但表里没配 →
  **经验副本现在只发银两，玩家的等级成长在这条线上没有任何来源**。
- 需要内容线二选一：① 在 `dungeon.json` 增列 `exp`（建议 101/102/103 各给一档，服务端已按行取值）；
  ② 或给一个"经验道具 id"并约定结算口径（那样就要把经验提升为一等资产：改 `ItemKeys` + `SettleService`，服务端另开一条线做，不在本次范围）。

### 2. 装备副本当前**发不出装备**（表缺口，不是服务端 bug）

| 档 | dropId | drop.json 实际内容 | firstDropId | drop.json 实际内容 |
| --- | --- | --- | --- | --- |
| 301 | 9213 | `coin 120` | 9214 | `coin 60`、`silver 4000` |
| 302 | 9215 | `coin 264` | 9216 | `coin 132`、`silver 8800` |
| 303 | 9217 | `coin 581` | 9218 | `coin 290`、`silver 19360` |

这几条 drop **只有货币，没有任何装备道具**。服务端按表发奖是对的（不校验道具 id 存在性），
所以**装备副本目前只掉元宝和银两，一件装备都发不出来**。需要内容线在 `drop.json` 里补装备道具项。
服务端**没有自造任何道具 id**（不会写"猜一个装备 id 进去"）。

### 3. `dungeon.json` 的 `unlockLevel` 现在真的生效了

服务端按玩家等级拦截，门槛值 5/10/20/25/35/40 直接来自表。
请内容线确认这套门槛与玩家等级曲线的对应关系——**当前项目里没有经验→等级的曲线表**（`const.json` 里没有），
玩家等级靠君主（链接卡）等级兜底，等级曲线落地后门槛的含义会变（见 §七·1）。

### 4. `shared-config/version.json` 的 `sqlVersion` 与本机库不一致（挡测试）

库已被并行 worker 的迁移推进到 **v19**（`flyway_schema_history`），而 `version.json` 仍声明 **`sqlVersion=17`**，
`SqlVersionChecker` 因此**拒绝启动**（"数据库比代码新，多半是回滚了代码"）。这是内容线/迁移负责人要闭合的项，本次未改（该文件只读）。

---

## 四、测试

文件：`serve/game-server/src/test/java/com/game/biz/DungeonServiceIntegrationTest.java`（在原有 8 条上**追加** 8 条，共 16 条）。
写法照 `FormationServiceIntegrationTest`：`@SpringBootTest(properties = "game.config-dir=../../shared-config")` + `@ActiveProfiles("db")`，真连本机 MySQL `sanguo`。

| # | 用例 | 断言 |
| --- | --- | --- |
| 1 | `challengeBelowUnlockLevelIsRejected`（:288） | 等级不足 → `FEATURE_LOCKED`、提示含"需要 20 级"、不占次数、不落战报、不占首通 |
| 2 | `sweepSettlesInOneBatch`（:311） | 体力**一次扣齐**（`stamina×times`）、掉落**一次发齐**（只发 `dropId`）、响应奖励清单同值、`attempts += times`、**不落战报** |
| 3 | `sweepBeyondDailyCountIsRejected`（:346） | 今日已用 2/3 再扫 2 次 → 被拒（提示含"次数"）、不扣体力、不发奖、不占次数 |
| 4 | `sweepWithoutEnoughStaminaIsRejected`（:368） | 体力 0 → 被拒（提示含"体力不足"）、不占次数、体力仍为 0 |
| 5 | `sweepBeforeFirstClearIsRejected`（:384） | 没通关过 → 被拒（提示含"先去打一次"）、不扣体力、不发奖、不占次数 |
| 6 | `sweepSameRidReplayDoesNotDoubleReward`（:401） | 同一 rid 重放 → 同一份结果、不重复扣体力/发奖、不重复占次数 |
| 7 | `listCarriesUnlockAndExpFlags`（:426） | 面板下发 `playerLevel`、`unlocked`、`levelGap`；未配经验标 `expConfigured=false` + `expNote="未配经验"` |
| 8 | `expFieldIsOptional`（:457） | `DungeonDef` 解析：表里没写 `exp` → 0；写了 → 按值取（可选字段契约） |

**扫荡用例的前置怎么造的**：扫荡要求"这一档已通关"，用例直接写 `dungeon_floor_log` 首通行把前置造出来
（`markCleared`），**不依赖第 1 档今天能不能打赢**——数值平衡归内容线，扫荡的账不该跟着平衡一起飘。
第 5 条用例反过来用"没打过"的默认状态，两条互补。

---

## 五、实测输出

标准命令（任务书给的那条）当前**跑不通**，原因见 §六。实测用等价方式完成：
**javac 独立编译（排除那个在途文件）+ JUnit Platform Launcher 直跑**，
classpath 用 `~/.m2` 的稳定 jar（避开并发构建对 `target/classes` 的冲刷），配置目录用 scratch 副本（把 `sqlVersion` 对齐到库现状 19）。

```
Test run finished after 22241 ms
[         2 containers found      ]
[         2 containers successful ]
[        16 tests found           ]
[        16 tests started         ]
[        16 tests successful      ]
[         0 tests failed          ]

TESTS_FOUND=16 SUCCEEDED=16 FAILED=0
```

（原有 8 条 + 新增 8 条，全绿；运行中真实打出 9 条"没有 exp 字段" WARN，见 §一·2。）

**另有一次独立编译验证**（只编我这 4 个文件，证明代码本身干净）：

```
javac -encoding UTF-8 -d <verify-classes> -cp <deps> \
  DungeonDef.java DungeonService.java DungeonController.java DungeonServiceIntegrationTest.java
JAVAC_MAIN_EXIT=0
JAVAC_TEST_EXIT=0
```

---

## 六、环境：标准命令当前跑不通（**两个都不是我这一包的问题**）

标准命令：

```
cd E:\youxiworkspace\game-2a-wave2\serve
mvn -B test -pl game-server -am -Dtest=DungeonServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
```

当前输出（两次重跑一致）：

1. **编译期**（别人在途的文件，我没动）：
   ```
   [ERROR] .../com/game/wave2/rank/RankStore.java:[161,47] 找不到符号
     符号: 方法 members(java.lang.String)
     位置: 接口 org.springframework.data.redis.core.ZSetOperations<java.lang.String,java.lang.String>
   ```
   `ZSetOperations` 没有 `members(String)`（应为 `range(key, 0, -1)`）。该文件属于**排行榜 worker**，正在编辑中（10:50 改过）。
   我按约定**重跑过两次**，没有改它的文件；我的三个文件单独编译是干净的（§五）。

2. **启动期**（内容线的表，我只读）：
   ```
   数据库结构版本与配置声明不一致，拒绝启动：数据库当前 v19（flyway_schema_history），version.json 声明 sqlVersion=17
   ```
   并行 worker 的 V18/V19 迁移已经把本机库推到 v19，而 `shared-config/version.json` 仍声明 17。
   归属：**迁移 / 内容线**（§三·4）。

> 另：并发 maven 构建会互相清 `target/classes` 与 `protocol/target/classes`（上一波报告记过同样现象），
> 本次实测因此改走独立产物目录，避免把"环境竞争"误判成"代码有问题"。

---

## 七、边界与遗留

1. **等级口径是"过渡口径"**：现在用 `max(player.level, 君主等级)`。等内容线给出经验→等级曲线并开始维护 `player.level`，
   这道门槛自动切到玩家等级（取最大值，不改服务端代码）。**若产品要求严格按玩家等级**，改 `playerLevelOf` 一处即可。
2. **扫荡的 `clears` 也按次数加**（与主线的"扫荡不计通关数"不同）。理由：副本的 `clears` 只用于面板展示，
   首通判定走 `dungeon_floor_log`，不承担解锁职责，不存在"扫荡刷高解锁"的风险；
   而面板上"扫了 3 次却显示通关 0 次"对玩家更像 bug。若产品要严格照主线，改 `bumpProgressBy` 一处即可。
3. **副本扫荡不受主线 guide 开关约束**：主线扫荡要"通关 201"才开放（`GuideDef.SWEEP`），副本扫荡**没有**这道门，
   只受副本自己的等级门槛 + 首通前置约束（任务书列的校验项里没有 guide，故按此实现）。
   若产品要求"全局打通主线才开副本扫荡"，补一次 `guide.requireOpen(playerId, GuideDef.SWEEP)` 即可。
4. **副本扫荡的 `asset_log.reason` 用 `SWEEP`**（与主线扫荡同一来源）。副作用：每日任务表里的 `SWEEP` 条件
   （`daily-task.json` id=3 goal=1、id=9 goal=3）会把**副本扫荡一起计入**（按 rid 去重，一次请求算 1 次，不按 times 算）。
   要拆开需要新增一个 reason，属于另一条线。
5. **扫荡不要求阵容**：扫荡不打，不需要合法阵容（与主线扫荡一致）。
6. **经验没有流水**：见 §一·2。
7. **jar 内 provisional 表**（`serve/game-server/src/main/resources/wave1/dungeon.json`，仅当 `shared-config/dungeon.json` 缺失时兜底）
   **也没有 `exp` 列**，走兜底时同样会打那 9 条 WARN。该文件不在本次改动范围，未动。
8. **`dungeon_record` 不做历史归档**、**副本配置读一次缓住**（改表要重启）：沿用上一波口径，未变。
9. **本次新增的临时产物**（可随手删）：
   - `serve/cp.txt`、`serve/config-loader/cp.txt`、`serve/sim-core/cp.txt`（我用 `dependency:build-classpath` 生成的 classpath 清单；
     删除动作被本机安全策略拦下——它要求走 mavis-trash，而当前环境没有该工具，故残留为未跟踪文件）
   - `serve/game-server/target/verify-*`（独立编译产物目录，在 `target` 下，不进版本库）
   - `E:\youxiworkspace\_dungeon-verify`（scratch 配置目录，仅用于本次实测；不在工作树内）
