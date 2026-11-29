# 2a-wave3-1 玩家经验曲线接入（经验 → 等级 → 等级榜）

- 日期：2026-11-29
- 分支：`2a-wave3`（worktree `E:\youxiworkspace\game-2a-wave3`，基线 main `d84f0ac`）
- 契约：`doc/contracts/wave2b-content-gaps.md` §1（经验来源）、§2（等级经验曲线）
- 执行：MiniMax（2a 线，wave3-1）

> 本包只做**服务端经验/等级链**：把内容线给的经验曲线接进服务端，让经验真的能推进 `player.level`，
> 并在升级时写等级榜。客户端显示、`shared-config/**` 内容表、协议 proto 都不是本包的活。

---

## 1. 本次校验结论（先看这段）

- **升级口径只有一处**：新增 `PlayerExpService` 是全仓**唯一**的经验入口，副本（挑战 / 扫荡）不再自己算升级。
- **曲线常量只从 `const.json` 读**：`player.exp_base / exp_step / exp_quad_pct / max_level`，
  一个字都没写死在代码里；缺 key 在**启动期**就炸（`SharedConfig.requireConst` 抛 `ConfigValidationException` → bean 构造失败 → 应用起不来），不会静默按 0 算。
- **升级与经验累加同事务**：`SELECT ... FOR UPDATE` 锁行 → 循环升级 → 一条 `UPDATE player SET exp = ?, level = ?` 落库，
  不存在「经验加了但没升级」或「升级了但经验没扣」的中间态。
- **满级不再吃经验**：`level == 100` 后发经验，等级不变、经验条不增长，多余经验丢弃（并单独回一个 `expDiscarded`）。
- **等级榜写点**：每升一级写一次 `RankService.putLevel`（Redis 热榜，MySQL `player.level` 为真相）。
- **副本响应口径没坏**：`expGained` 仍是「本次实际入账的经验」，`playerLevel` 仍是 `max(player.level, 君主等级)`（过渡口径未动）。
- **实测**：`PlayerExpServiceIntegrationTest` **9/9 通过**（连本机 MySQL，真 `shared-config/const.json`）。

---

## 2. 文件清单

| 文件 | 动作 | 说明 |
|---|---|---|
| `serve/game-server/src/main/java/com/game/wave1/exp/ExpCurve.java` | 新增 | 经验曲线：`expToNext(level)` / `totalExpTo(level)`，常量从 `SharedConfig.requireConst` 读 |
| `serve/game-server/src/main/java/com/game/wave1/exp/PlayerExpService.java` | 新增 | 唯一经验入口：加经验 + 循环升级 + 写等级榜（同事务） |
| `serve/game-server/src/main/java/com/game/wave1/dungeon/DungeonService.java` | 改 | 删掉私有的 `grantExp`，改为委托 `PlayerExpService`（**只改经验/等级相关**） |
| `serve/game-server/src/test/java/com/game/biz/PlayerExpServiceIntegrationTest.java` | 新增 | 集成测试（连本机 MySQL） |
| `doc/reports/2a-wave3-1-经验曲线与等级.md` | 新增 | 本报告 |

**没有新增迁移文件**（`player.level` / `player.exp` 列 V1 就有），没有改 `shared-config/**`、没有动既有 `protocol/*.proto`、没有碰 `app/**`、`lab/**`。

---

## 3. 曲线公式与锚点自测

### 3.1 公式（照契约 §2，一个字没改）

```
expToNext(L) = player.exp_base
             + player.exp_step × (L − 1)
             + floor(player.exp_quad_pct × (L − 1)² / 10000)
```

- `L ∈ [1, player.max_level − 1]`（即 1..99），到 99→100 为止；
- 四个常量：`player.exp_base=200`、`player.exp_step=30`、`player.exp_quad_pct=300`（万分比）、`player.max_level=100`；
- 代码实现：`ExpCurve.computeExpToNext()`（`serve/game-server/src/main/java/com/game/wave1/exp/ExpCurve.java:181`），
  二次项用 `Math.floorDiv(quadPct × k², 10000)`，全程整数、不出现浮点；
  公开入口 `expToNext`（`ExpCurve.java:143`）与 `totalExpTo`（`ExpCurve.java:165`）。

### 3.2 锚点自测（对着内容线给的数直接断言）

| 锚点 | 期望 | 实测 | 结果 |
|---|---|---|---|
| 1→2 | 200 | 200 | ✅ |
| 40→41 | 1415 | 1415 | ✅ |
| 1→40 累计 | 30582 | 30582 | ✅ |
| 1→100 累计 | 174841 | 174841 | ✅ |
| 99→100（次档差） | 3428 | 3428 | ✅ |
| 1 级起点累计 | 0 | 0 | ✅ |
| 满级（100）`.expToNext` | 0（没有下一档） | 0 | ✅ |

断言写在 `PlayerExpServiceIntegrationTest#curveAnchorsMatchContentContract`，**直接对着上面的数断言**，
没有用实现算出来的值当期望值（那样测的只是「代码等于代码」，表改错了它一样绿）。

### 3.3 越界与非法值的明确行为

| 输入 | 行为 | 理由 |
|---|---|---|
| `expToNext(L)`，`L < 1` | 抛 `BizException(PARAM_INVALID)` | 非法等级是调用方的 bug，不该被兜底吞掉 |
| `expToNext(L)`，`L == maxLevel` | 返回 **0** | 满级没有「下一档」；「还差多少经验」在满级时的自然答案就是 0（客户端据此显示「已满级」），不是错误 |
| `expToNext(L)`，`L > maxLevel` | 抛 `BizException(PARAM_INVALID)` | 越界说明调用方算错了，按上限截断会把 bug 藏起来 |
| `totalExpTo(L)`，`L < 1` 或 `L > maxLevel` | 抛 `BizException(PARAM_INVALID)` | 同上 |
| 常量缺失 / 非法（`base<=0`、`step<0`、`quadPct<0`、`maxLevel<2` 或 > 10000） | 构造期抛 `ConfigValidationException` → **启动失败** | 「配置漏了一个常量」如果被默认值兜住，上线后表现为某个旋钮怎么调都不动，比启动失败难查一百倍 |

`ExpCurve` 是 Spring bean（`@Component @Profile("!local")`），常量在**构造期**读 → 缺 key 时应用起不来，而不是第一次打副本才炸。

---

## 4. 升级的事务边界（为什么必须同事务）

**问题**：升级如果和经验累加分两次写，中间崩一次就会留下「经验加了但没升级」或「升级了但经验没扣」的中间态——
玩家看到经验条涨了却没升级（或者等级上去了、经验还留在那儿），而这种错在日志里很难还原。

**本包的做法**（`PlayerExpService#grantExp`）：

1. `SELECT level, exp FROM player WHERE id = ? FOR UPDATE` —— **加锁读**。普通读走事务快照，
   两个并发发经验会各自读到同一个旧值、各自「加经验 + 升级」，后写的把先写的覆盖掉（经验凭空少一截、等级永远上不去）。
   `FOR UPDATE` 让同一玩家的并发发经验排队，第二个拿到的是第一个提交后的值。
   （`FOR UPDATE` 是本仓既有写法：`GachaService` 的保底计数、`SigninService` 的签到、`IdleService` 的体力都是这么加锁的。）
2. 在内存里算：`credited = min(发放量, 距满级的余量)` → `expAfter = expBefore + credited` → 循环升级
   （每级扣掉 `expToNext(level)`）→ `levelAfter`。
3. **一条 UPDATE 落库**：`UPDATE player SET exp = ?, level = ? WHERE id = ?`。
   经验与等级是同一列组、同一条语句、同一事务 → 不存在中间态。
4. `@Transactional`（`REQUIRED`）：副本挑战 / 扫荡本身已经是事务，两边合成**一个**事务，一起提交 / 一起回滚。

**为什么不是「先加经验、再单独升级」**：那正是全仓长期没有升级的原因——加经验是 `DungeonService` 的私有方法，
升级是「以后再说」的事，两处分开就等于没有。本包把两者合并成一次调用、一次落库。

**等级榜写点在事务内、库更新之后**：Redis 不是事务资源，热榜天然可能与 MySQL 短暂不一致
（事务回滚时热榜会偏高一两档）。这是「MySQL 是真相、Redis 是热榜」这套设计的固有代价，
与 `LineupService` 写战力榜同一个口径（写榜失败自己吞异常，不影响业务），靠重建榜纠正。

---

## 5. 满级行为

**口径：满级（`player.level == player.max_level`，即 100）后不再吃经验。**

| 场景 | 结果 |
|---|---|
| 满级后再发经验 | 等级不变、经验条**不增长**（`player.exp` 一个字节都不动），多余经验丢弃并记在 `expDiscarded` 里 |
| 一次给够升到满级 | 正好到 100 级，经验条清零（余量被「距满级余量」截掉，不会留半截经验在满级号上） |
| 满级后再发 | `expGained = 0`（不是把发放量原样回给客户端——那会让客户端显示「+9999 经验」而玩家什么也没拿到） |

**为什么丢弃而不是保留**：满级后经验没有任何去处（没有 100→101 这一档），
留着只会让玩家看到「我还有 8 万经验」却换不来任何东西；清零之后「还差多少经验」在满级时天然是 0，客户端不用再特判。

**为什么 `expGained` 是「实际入账」而不是「发放量」**：`expGained = min(发放量, 距满级的余量)`。
离满级还远时它就等于发放量（与旧口径完全一致，副本响应的常规表现没变）；
一次发超了才截断，截掉的部分单独回 `expDiscarded`，不藏。

---

## 6. 等级榜写点

- 写点：`PlayerExpService#grantExp` 里，**每升一级写一次** `RankService.putLevel(playerId, level)`。
  榜是 ZSET，同一玩家后写覆盖先写，所以最后落到榜上的是**最终等级**（中间的等级只是顺带写一遍，留痕用）。
- 真相：`player.level`（`RankType.LEVEL` 的 MySQL 真值 SQL 就是 `SELECT level FROM player ...`），
  Redis 只是热榜；Redis 不可用时读榜自动降级读 MySQL（本机无 Redis，实测走的就是这条路径）。
- 写榜失败不影响业务：`RankService.put` 自己吞异常并打 WARN（真相在 MySQL，热榜晚点补上就行）。
- 效果：等级榜不再是一整张 1 分——玩家升一级，榜上的分数就跟着涨。

---

## 7. 接口字段口径（expGained / playerLevel）

| 字段 | 位置 | 口径 | 是否变化 |
|---|---|---|---|
| `expGained` | 副本挑战 / 扫荡响应 | 本次**实际入账**的经验（= `min(发放量, 距满级余量)`）。常规情况 = 表里配的 exp（如 101 档 = 300） | **口径不变**（离满级远时与旧口径一致），只是现在会真的推进等级 |
| `playerLevel` | 副本挑战 / 扫荡响应、面板 | `max(player.level, 君主等级)`（`DungeonService#playerLevelOf`） | **口径不变**。君主等级会随卡升级走，玩家等级补上来后这道门槛自动跟着走 |
| `playerLevel` | 等级榜 `myScore` | `player.level` | 由「恒为 1」变成真实等级（本包开始维护它） |

**`DungeonService#playerLevelOf` 的过渡口径原样保留**（`max(player.level, 君主等级)`）：
玩家等级是攒经验慢慢追上来，君主等级是升卡立刻涨，单读任何一个都会让解锁门槛忽高忽低；
两者取大值，玩家等级追上后这道门槛自然跟着走，服务端不用再改。

**服务端内部返回**（`PlayerExpService.GrantResult`，不下发给客户端）：
`expGained`（实际入账）/ `expDiscarded`（满级丢弃）/ `expRemaining`（经验条剩余）/
`levelBefore` / `levelAfter` / `levelsGained`（升了几级）/ `maxLevel`（是否满级）。

---

## 8. 测试

### 8.1 新增测试

`serve/game-server/src/test/java/com/game/biz/PlayerExpServiceIntegrationTest.java`
（`@SpringBootTest(properties = "game.config-dir=../../shared-config")` + `@ActiveProfiles("db")`，连本机 MySQL `sanguo`）：

| # | 用例 | 覆盖点 |
|---|---|---|
| 1 | `curveAnchorsMatchContentContract` | 曲线锚点：200 / 1415 / 30582 / 174841 / 3428 / 0 / 100 |
| 2 | `grantEnoughForManyLevelsLevelsUp` | 一次给够跨多级：连升到 40 级、经验刚好扣完、`player.level`/`player.exp` 落库 |
| 3 | `grantNotEnoughKeepsExpAndLevel` | 差一点点不够升级（199 < 200）：经验保留、等级不变 |
| 4 | `grantAcrossLevelBoundaryKeepsRemainder` | 199 + 201 跨档：升到 2 级、余 200 |
| 5 | `nonPositiveExpIsIgnored` | 发 0 / 负数：什么都不写 |
| 6 | `expAfterMaxLevelIsDiscarded` | 满级后再发：等级不变、经验不增长、多余丢弃 |
| 7 | `grantExactlyToMaxLevel` | 一次给够到满级（174841）：到 100 级、经验清零；之后再发仍不涨 |
| 8 | `levelBoardShowsUpgradedLevel` | 升级后等级榜查得到我的名次与分数（`myScore` = 新等级、`ranked` = true、名次 ≥ 1） |
| 9 | `dungeonResponseMatchesDatabase` | 副本打一次：响应 `expGained` = 库里经验增量、响应 `playerLevel` = 库里玩家等级 |

### 8.2 实测结果行

```
cd E:\youxiworkspace\game-2a-wave3\serve
mvn -B test -pl game-server -am "-Dtest=PlayerExpServiceIntegrationTest" "-Dsurefire.failIfNoSpecifiedTests=false"

Tests run: 9, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.PlayerExpServiceIntegrationTest
BUILD SUCCESS
```

> 注：PowerShell 5.1 下 `-Dsurefire.failIfNoSpecifiedTests=false` 必须带引号，否则会被拆成
> `"Unknown lifecycle phase .failIfNoSpecifiedTests=false"`。

### 8.3 回归（同一次构建里连跑）

```
mvn -B test -pl game-server -am "-Dtest=PlayerExpServiceIntegrationTest,DungeonServiceIntegrationTest,RankServiceIntegrationTest" "-Dsurefire.failIfNoSpecifiedTests=false"

Tests run: 16, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 17.01 s -- in com.game.biz.DungeonServiceIntegrationTest
Tests run:  9, Failures: 0, Errors: 0, Skipped: 0, Time elapsed:  0.70 s -- in com.game.biz.PlayerExpServiceIntegrationTest
Tests run: 10, Failures: 0, Errors: 0, Skipped: 0, Time elapsed:  1.56 s -- in com.game.biz.RankServiceIntegrationTest
Tests run: 35, Failures: 0, Errors: 0, Skipped: 0
BUILD SUCCESS
```

> 副本与排行榜两个既有测试类**零回归**（副本 16 个、排行榜 10 个）。

### 8.4 关于「全量 game-server 套件」

全量套件在本包里**没有跑绿**，但**失败点全部不在本包**，原因是并行 worker 在同一台机、同一套 `target/` 上互相踩：

| 现象 | 归属 |
|---|--- |
| `NoClassDefFoundError: net/Mail$AnnouncePushMessage`、`ClassNotFoundException: net/Card`、`net/Gacha`、`net/Formation`、`net.Idle.IdleQuickResponse` | `protocol` 模块的生成类在别的 worker 重建 `serve/protocol/target` 的窗口里被读走（`net.*` 是 `protocol/*.proto` 的 protobuf 生成包，本包一行 proto 都没动） |
| `NoClassDefFoundError: com/game/wave2/rank/RankType$1` | 同一个现象，落在**基线类**上（`RankType` 是波 2 的既有代码），证明与本包无关 |
| `Deadlock found when trying to get lock`（`INSERT INTO session`） | 共享测试库上多个 maven JVM 并行登录的死锁；本包的测试已对登录做重试兜底（见 `newPlayer()` 的注释） |
| `CommercialIntegrationTest.vipIsRecorded` 失败 | 另一个 worker 的在写功能（商业化 VIP），与本包无关 |

**本包自己的口径**：`PlayerExpServiceIntegrationTest` 单独跑 **9/9 绿**（连跑 4 次都是绿）；
`+ DungeonServiceIntegrationTest + RankServiceIntegrationTest` 连跑 **35/35 绿**（连跑 3 次都是绿）。
被环境噪声打断时重跑即可——这与波 3 其它包遇到的是同一件事。

> **顺带清理了一条共享测试库的垃圾（需要知情）**：并行重跑 `RankServiceIntegrationTest` 时，它的 `setUp`
> 会先插一行 `server`（名字 `RANK_TEST_<固定值>`，每个 JVM 都一样），再按名字 `queryForObject` 取 id；
> 两个 JVM 并行时名字撞车 → `setUp` 在赋值 `serverId` 之前就抛 `IncorrectResultSizeDataAccessException`
> → `tearDown` 拿着 `serverId = 0` 删不掉自己那行 → 行越积越多，下一次跑这个测试直接 `actual N` 失败。
> 本包重跑期间在共享库 `sanguo` 里留下了 7 行这种垃圾（`players = 0`，18:11~18:20），
> 已按「名字像 `RANK_TEST%` 且没有玩家且创建超过 60 秒」删掉，**删完再跑该测试 10/10 绿**。
> 该测试类本身（`server` 名字跨 JVM 冲突 + `setUp` 失败导致 `tearDown` 删不掉行）**不在本包范围，未改**。

---

## 9. 边界与遗留

1. **客户端「还差多少经验」还没下发**（→ 归 Claude）。
   本包只在服务端维护曲线常量（`shared-config/const.json`），客户端的 `app/tools/sync-config.cjs` 的 TABLES
   尚未包含 const 表，客户端拿不到 `exp_base / exp_step / exp_quad_pct / max_level`。
   两条路二选一：① Claude 侧把 const 表加进同步，客户端自己算曲线；
   ② 服务端接口下发「当前等级 / 升级所需 / 剩余经验」——本包已经在 `ExpCurve` 里备好了
   `expToNext(level)` / `totalExpTo(level)`，接口要下发随时可加（**需要动 proto，不在本包范围内**）。
2. **经验没有 `asset_log` 流水**（沿用既有口径，未改）。
   `asset_log` 记的是钱包余额语义，经验塞进去会被当成道具落进 `player_item`。
   代价：经验来源只能看战报与接口响应里的 `expGained`，玩家报「经验没到」时查不到流水。
   本包沿用旧口径（副本里把「不走结算」的理由原样搬到了 `PlayerExpService` 的注释里），没有新造流水表。
3. **等级榜的 Redis 写点不在事务内可回滚范围**。
   事务回滚时热榜可能短暂偏高 1~2 档，靠 `RankService#rebuild` 纠正；MySQL 是真相，不影响正确性。
4. **`player.level` 与君主等级的过渡口径仍并存**。
   `playerLevelOf` 取两者较大值，代码未改，只是 `player.level` 从「恒为 1」变成了真实值。
   如果后续要让玩家等级**完全接管**解锁门槛，需要单独一轮（那时玩家等级普遍高于君主等级，取大值会变成取小值）。
5. **热榜上的旧分数不会被自动清掉**：升级只写新分数（ZSET 同 key 覆盖），行为与战力榜一致。
6. **本包没有改动任何内容表**：曲线常量全部来自内容线已交付的 `shared-config/const.json`，
   内容线若调整 `player.exp_*`，服务端自动跟上（无需改代码），但**客户端必须同步拿到新常量**（见第 1 条）。
