# 2a-wave3-3：世界 Boss 伤害分档 与 签到口径统一

- 基线：main `d84f0ac`；分支：`2a-wave3`
- 范围：只改 `serve/game-server/src/main/java/com/game/wave1/{worldboss,signin,daily}/**`、`Wave1Progress.java`、两个新测试类与本报告；
  **不改** `app/**`、`lab/**`、`shared-config/**`（内容线权威表，只读）、`serve/config-loader/**`、`serve/sim-core/**`、`protocol/**`、`db/migration/**`、`ws/**`
- 上游契约：`doc/contracts/wave2b-content-gaps.md` §5（世界 Boss 伤害分档字段）、§4（enemyPower 口径，本轮服务端不需改）

---

## 0. 本次校验结论（先看这里）

| 事项 | 结论 |
| --- | --- |
| Boss 结算默认口径 | **名次口径**（`rankDropIds[rank-1]`），与表注「全服按累计伤害排名结算」一致，**零回归** |
| 伤害分档 | **可切换的备选口径**，默认关；开关 = 服务端配置 `game.world-boss.settle-mode` |
| 两套口径关系 | **二选一，绝不叠加**（同一玩家同一周期最多一份奖励）——确认用户意见：分档口径下**不发**名次奖 |
| 分档占比口径 | **该玩家本周期累计伤害 ÷ boss.hp**（不是单次伤害）——理由见 §1.5 |
| 签到面板 | **保持自然日历**（自然月 `yyyy-MM` + 自然日「今天」），不动 |
| 每日任务 SIGNIN | 改按**当前每日任务周期窗口**判定（`sign_date ≥ 周期起点`），不再按自然日 today |
| `daily-task.json` 现状 | **没有 SIGNIN 条件**（10 条 cond 全是其它七种）；服务端口径已备好，内容线随时可加 |
| 测试 | `WorldBossDamageTierIntegrationTest` 6/6 通过、`SigninPeriodIntegrationTest` 5/5 通过（连真库，合计 11/11，见 §4） |
| 待拍板 | **阈值分母的可达性**（第 1 档 50% 在现有约束下无人可达，见 §1.8）、补签算不算本周期签到（§2.4）、客户端展示与协议扩展（§5） |

---

## 一、世界 Boss 伤害分档：决定

### 1.1 默认口径：名次（不动）

内容线权威表 `shared-config/world-boss.json` 的表注写的是
「**全服按累计伤害排名结算**」，契约 §5 也写明「未启用前契约仍以 `rankDropIds` 为准」。

所以**默认口径保持名次**：`WorldBossRankSettler` 按 `world_boss_battle` 的 `SUM(damage)`
降序排名（同分按 `player_id` 升序，名次必须稳定），第 n 名拿 `rankDropIds[n-1]`。
本轮**默认路径与既有实现逐条相同**——测试 `defaultModeIsRank` 把「谁拿哪一档、
结算来源是哪个 reason、发过几份」都断言了，防止以后有人手滑改到默认路径上。

### 1.2 分档口径：可切换的备选，不是第二套并行结算

内容线在表里加了 `damageTierThresholds`（万分比，降序，`[5000, 2000, 1000, 500, 100]`
= 50% / 20% / 10% / 5% / 1% of `boss.hp`），与 `rankDropIds` **一一对应**。

决定：**做成一个开关，默认关**。开关打开时按「伤害占比达阈值」给档；
**两种口径绝不叠加**——一次 `settle` 只走一条路径，同一玩家同一周期只会拿到一份奖励。

### 1.3 开关放哪、叫什么、怎么配

| 项 | 值 |
| --- | --- |
| 位置 | **服务端配置**（Spring 属性） |
| 配置键 | `game.world-boss.settle-mode` |
| 取值 | `rank`（**默认**） / `damage-tier` |
| 实现 | `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossSettleMode.java` |
| 生效粒度 | 全局（但表里没配阈值的 Boss 仍走名次口径，见 §1.6） |

**为什么放服务端配置，而不是 const 表 / 活动参数：**

1. **它不是数值平衡，是发布口径。** 契约原文「是否需要启用由 MiniMax 在 E4 评审时定」——
   这是灰度/回滚决策，改动频率在发布流程里，不在内容线的数值迭代里。
   放进 const 表会让「改一个开关」也要走导表 + 全服发版。
2. **单一真相来源。** const 表与活动参数都能表达「用哪套口径」时，会出现「表里说 A、配置说 B」，
   排查时先要问「到底听谁的」。开关只留一个出处。
3. **能按环境覆盖。** Spring 属性可以在 `application-<profile>.yml` 里按环境改：
   灰度只改配置，不改表、不改代码、不用重新导表。
4. **不用活动参数**：活动参数表带生命周期与活动开关语义，而 Boss 结算口径是全服常驻行为。
   借用活动机制会出现「活动下线时结算口径跟着回退」这种意外。

**配置值写错就启动失败**（`WorldBossSettleMode.Mode.parse` 抛 `IllegalStateException`）：
一个拼错的开关如果静默回落到默认，运营会以为已经切了分档、实际发的一直是名次奖——
这种「以为切了其实没切」最难发现。

### 1.4 开关打开时，分档怎么与 `rankDropIds` 对应

- 第 1 档 = 伤害占比 **≥ 最高阈值（5000 = 50%）** 的那一档 → 拿 `rankDropIds[0]`；依次往下。
- **取「满足条件的最大阈值」而不是「数组里第一个满足的」**：契约写的是降序，
  但按「最大阈值 ≤ 占比」算，表里哪天顺序写反了档位也不会判错。
- 占比 **低于最低阈值（100 = 1%）** → 结算**什么都不发**；
  玩家只拿**参战奖**（`participateDropId`，挑战成功当场发，与结算无关，见 `WorldBossService`）。
- **分档口径下名次奖还要不要发？不发。** 确认用户意见：二选一不是「名次奖照发、再多发一份分档奖」。
  契约 §5 原文也是「启用后与名次口径二选一，不可叠加发两份」。
- 分档口径**不截前 N 名**：全服每个打过的人都参与判定。
  按名次截断会把「排第 87 名但打掉了 5% 血条」的人直接漏掉——分档看的是「你打掉了多少血条」。

### 1.5 占比口径：选「本周累计伤害」，不是「单次挑战伤害」

分子取**该玩家本周期对该 Boss 的累计伤害**（`SUM(world_boss_battle.damage)`），
分母是 `boss.hp`（全服共享血条总量）。

**理由一（口径一致）**：内容线表注口径是「全服按累计伤害排名结算」，分档是它的**备选**。
两套口径必须看同一份数据，否则玩家会看到「榜单第 1 名却只拿到第 4 档」这种自相矛盾的结果。

**理由二（决定性）**：单次挑战的伤害被 `hp/10` 封顶（表注「防止一人秒杀」），
即单次最多打掉 10% 血条。而阈值第 1 档是 50%、第 2 档是 20%。
**用单次占比，第 1、2 档永远拿不到**——5 档设计直接废掉 2 档。
累计口径下玩家一周 3 次机会最多累计 30%，第 2 档（20%）可达、第 1 档（50%）不可达（见 §1.8）。

**理由三（体感）**：单次占比会让运气型玩家反复拿高档——每周 3 次机会，
一次暴击打出 10% 血条就等于「单次就够第 3 档」，与「全服按累计伤害」的意图冲突。

### 1.6 兜底：表里没配阈值 = 一律走名次口径

`WorldBossDef.Boss.damageTierThresholds` 是**可选字段**（没有就是空 → 不报错、不猜、不发空奖）。
开关是全局的，表是逐 Boss 的，两者取交集才生效：
**开关打开但某个 Boss 没配阈值 → 该 Boss 仍走名次口径**。
测试 `bossWithoutThresholdsFallsBackToRank` 钉住了这一条。

### 1.7 「不可叠加 + 幂等」怎么落地（本轮最关键的技术点）

两套口径发奖**共用同一个可复算 rid**：`worldboss-rank:{bossId}:{period}:{playerId}`，
而「发过没有」的判断**只看这个 rid、不看 reason**。

于是：

- 名次口径发过了 → 切到分档口径再结算一次，**发不出去**（反之亦然）；
- 运维在周期中途拨动开关，**不会出现两份奖励**（测试 `switchingModeMidSeasonDoesNotDoubleGrant`）；
- 同一个玩家在同一周期**最多拿一份**奖励。

**rid 前缀为什么不改**（仍是 `worldboss-rank:`）：它就是「这个玩家这一周期发过没有」的凭据，
改名会让**已经结算过的历史周期重新发一遍**——那是真实的重复发奖事故。
名次/分档的区别体现在 `asset_log.reason` 上，不体现在 rid 上：

| 口径 | `asset_log.reason` |
| --- | --- |
| 名次 | `WORLD_BOSS_RANK`（既有值，不变） |
| 分档 | `WORLD_BOSS_DAMAGE_TIER`（新增） |

两个 reason 分开，是为了日报/客诉能分开统计「按名次发了多少」与「按分档发了多少」。

### 1.8 待内容线/产品拍板：第 1 档（50%）在现有约束下**无人可达**

按契约实现（分母 = `boss.hp`）后，算一下可达性：

| 约束 | 值 | 来源 |
| --- | --- | --- |
| Boss 血条总量 | 120,000,000 | `world-boss.json` hp |
| 单次伤害上限 | hp/10 = 12,000,000（10%） | `WorldBossHp.cap`，表注「防止一人秒杀」 |
| 每周挑战次数 | 3 | `world-boss.json` weeklyAttempts |
| **单玩家单周期累计伤害上限** | **36,000,000 = 30%** | 3 × 10% |
| 第 1 档阈值 | 50% | `damageTierThresholds[0]` |
| 第 2 档阈值 | 20% | `damageTierThresholds[1]` |

**结论：第 1 档（50%）任何玩家都达不到**（上限 30%）；第 2 档（20%）可达。
这不是实现问题，是阈值设计与「每周 3 次 + 单次封顶 10%」两条既有约束的冲突。

可选方向（服务端已按契约实现，改法需内容线/产品定）：

1. **降阈值**：例如 `[2000, 1000, 500, 250, 100]`（20%/10%/5%/2.5%/1%），与 30% 上限相容；
2. **改分母**：分母改成「全服本周期总伤害」，玩家的「伤害占比」= 个人/全服
   （此时 50% 表示「一个人打掉全服一半的伤害」）；需要服务端另加一个分母口径，**本轮未实现**；
3. **放宽约束**：提高 `weeklyAttempts` 或放宽单次 `hp/10` 上限（会影响表注「防止一人秒杀」的意图）。

**本轮按契约实现（分母 = `boss.hp`，累计分子），把这三条摆出来给内容线拍板。**

---

## 二、签到口径统一：决定

### 2.1 两条口径并存，各司其职

| 场景 | 口径 | 判据 |
| --- | --- | --- |
| **签到面板** | **自然日历**（不动） | `period` 列 = 自然月 `yyyy-MM`；「今天签没签」按自然日 |
| **每日任务 SIGNIN 条件** | **每日任务周期窗口**（本轮改） | `signin_day_record.sign_date ≥ 周期起点` |

### 2.2 为什么面板保持自然日历

- 玩家的心智是「今天签了没」，面板按自然日历回答；
- 改它牵动**补签**（只能补昨天）与**跨月补签**（自然月边界），收益远小于风险；
- 冲突的根源是「每日任务周期按 05:00 切」这一侧的错位，
  在**任务侧**修就够了，没必要动更老的、玩家有心智的口径。

### 2.3 为什么任务侧按周期窗口

每日任务的周期按 **05:00** 切（`daily-task.json` 表注「每天 05:00 重置」，
口径见 `DailyPeriod`），而签到记在自然日。于是 00:00~05:00 之间：
**签到记在自然日 D，每日任务此刻却属 D−1 周期**——两套口径错开 5 小时，
同一件事会算出两个答案。

所以每日任务的 SIGNIN 判据改成「**这个周期内（`sign_date ≥ 周期起点`）签过没有**」，
**不按自然日 today 判**。两边不冲突：

- 00:00~05:00 签到（`sign_date = D`）→ 周期起点是 D−1，`D ≥ D−1` 成立 → 进度 1（任务没让玩家的签到白做）；
- 上一周期签过（`sign_date = D−1`）、本周期没签 → `D−1 < D` 不成立 → 进度 0。

### 2.4 两条口径的边界（含粒度说明）

1. **周期起点是「日期」**：周期标签（`yyyy-MM-dd`）本身就是周期**起始那一天**，
   与 `sign_date` 同为 `yyyy-MM-dd`，可直接按字符串比较，不需要解析时间。
2. **跨切分点的同一天签到，在相邻两个周期都算**：
   04:59 的签到 `sign_date = 当天`，在 D−1 周期（起点 D−1）算已签；
   05:00 切到 D 周期（起点 D）后 `当天 ≥ 当天` 仍算已签。
   这是**天粒度**的必然（见第 4 点），不是 bug。
3. **补签**：补的是「昨天」，`sign_date = 昨天`。在 D 周期里（起点 D）`昨天 < D`
   → **不算本周期签过**。理由：补签花 coin 买的是「那天算签到了」，
   而任务问的是「这个周期内签过没有」。若产品希望「今天补了签就算今天签过」，
   那是另一条口径，要单独拍板（见 §5）。
4. **为什么不用 `created_at` 精确到时刻**：`signin_day_record` 有 `created_at`，
   用它能精确到「周期起点时刻」，但会把**补签**算进今天（补的是昨天、记录写在今天），
   与「这天签没签」不是一回事。故本轮按 `sign_date` 判——这也正是需求指定的判据。
   要精确到时刻，前提是逐日记录能区分「签到发生的时刻」与「补签写入的时刻」，
   需要表结构增加一列（属 `db/migration/**`，本轮不动）。

### 2.5 `daily-task.json` 现在**没有** SIGNIN 条件

实测确认：10 条任务的 cond 是 `CLEAR_STAGE / IDLE_CLAIM / SWEEP / GACHA_DRAWS /
LORD_LEVEL / LINEUP_SIZE / POWER`，**没有 SIGNIN**（`achievement.json` 也没有）。

因此：

- 服务端**口径先备好**：`DailyTaskProgress` 遇到 SIGNIN 条件就走**周期窗口**这条新路，
  不再走自然日那条（表里一加条件就是对的，不会算出一个错答案）；
- `Wave1Progress.SIGNIN` **保留**，但只服务**成就**：成就是终身累计口径，
  没有「本周期」这个概念，仍按自然日 today 判。
  同一个条件名在两处用两种窗口是**刻意的**（窗口体系不同），不是口径漂移，
  两处 Javadoc 都写明了；
- 本轮把这条口径写进了本报告与两处 Javadoc（见 §3）。

---

## 三、实现改动点

### 3.1 清单

| 文件 | 改了什么 |
| --- | --- |
| `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossSettleMode.java` | **新增**。结算口径开关（`rank` / `damage-tier`），读 `game.world-boss.settle-mode`（默认 `rank`）；值不认识 → 启动失败；提供 `use()`/`reset()` 供运维灰度与测试 |
| `.../worldboss/WorldBossDef.java` | `Boss` 增**可选**字段 `damageTierThresholds`（万分比，降序，与 `rankDropIds` 一一对应；空 = 只走名次口径）；新增 `damageTierOf(damage)`：按「累计伤害 ÷ hp」算万分比，取**满足条件的最大阈值**对应的档位，低于最低阈值返回 0 |
| `.../worldboss/WorldBossRankSettler.java` | 新增 `REASON_WORLD_BOSS_DAMAGE_TIER`；按 Boss 选口径（开关 ∧ 该 Boss 配了阈值）；新增分档结算（全服参与、不截名次、按 `player_id` 升序加锁）；发奖抽出 `grantSettleReward` 供两套口径共用；`alreadyGranted` **改为只看 rid 不看 reason**（这是「不叠加」的落点） |
| `.../worldboss/WorldBossService.java` | Boss 视图额外下发 `settleMode` 与 `damageTierThresholds`（客户端要按当前口径展示奖励表） |
| `.../signin/SigninService.java` | 新增 `signedSince(playerId, periodStartDate)`：按 `signin_day_record.sign_date ≥ 周期起点` 判；`signedToday` 补口径注释（面板用） |
| `.../daily/DailyTaskProgress.java` | SIGNIN 条件**单独分支**走 `SigninService#signedSince`（周期窗口），不再走 `Wave1Progress` 的自然日口径 |
| `.../daily/DailyTaskService.java` | Javadoc 更新（SIGNIN 的真相来源与窗口） |
| `.../Wave1Progress.java` | Javadoc 更新（SIGNIN 在每日任务与成就两处的窗口差异） |
| `serve/game-server/src/test/java/com/game/biz/WorldBossDamageTierIntegrationTest.java` | **新增** 6 个用例（见 §4） |
| `serve/game-server/src/test/java/com/game/biz/SigninPeriodIntegrationTest.java` | **新增** 5 个用例（见 §4） |
| `doc/reports/2a-wave3-3-Boss分档与签到口径.md` | **新增** 本报告 |

### 3.2 明确没动的

- `shared-config/**`（内容线权威表，只读）：表里已有 `damageTierThresholds`，服务端只消费；
- `protocol/**`、`db/migration/**`、`ws/**`、`serve/config-loader/**`、`serve/sim-core/**`、
  `app/**`、`lab/**`、`wave1/exp/**`、`wave1/dungeon/**`、`wave2/**`；
- `serve/game-server/src/main/resources/wave1/world-boss.json`（jar 内 provisional 兜底表）：
  新字段是可选的，provisional 缺它就是「空 → 走名次口径」，与默认口径一致；
  按「形状逐字段一致」的仓库约定，这条留给内容线/下一次导表时补（见 §5）。

---

## 四、测试实测结果

**跑法**（surefire 多类用**逗号**分隔；PowerShell 下 `-Dtest=...` 需整体加引号，
否则逗号会被当成数组分隔符）：

``§powershell
cd E:\youxiworkspace\game-2a-wave3\serve
mvn -B test -pl game-server -am '-Dtest=WorldBossDamageTierIntegrationTest,SigninPeriodIntegrationTest' '-Dsurefire.failIfNoSpecifiedTests=false'
``§

> **本轮实际执行时的偏差（并行构建干扰，非本轮改动引入）**：仓库里另有 worker 在并行改
> `wave2/**`、`config-loader/**`、`protocol/**`，其在途改动会让 `mvn -am` 先在
> protocol 模块的**测试编译**上失败（`BattleReportRoundTripTest` 找不到符号，与本轮无关），
> 且 game-server 的 `target/classes` 会被并发清理。
> 因此实际跑的是：先用 `mvn -pl sim-core,config-loader,protocol -Dmaven.test.skip=true install`
> 刷新依赖 jar，再跑 `mvn -f serve/pom.xml -pl game-server '-Dtest=...' test`（等同去掉 `-am`）。
> 结果行如下。

### 4.1 实测结果行

本轮两个新测试类：

``§
[INFO] Tests run: 5, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.SigninPeriodIntegrationTest
[INFO] Tests run: 6, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.WorldBossDamageTierIntegrationTest
[INFO] Tests run: 11, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
``§

连同回归套件一起跑（最终一次合并执行）：

``§
[INFO] Tests run: 3,  Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.DailyPeriodSeamIntegrationTest
[INFO] Tests run: 10, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.DailyTaskAchievementSigninIntegrationTest
[INFO] Tests run: 11, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.SigninIntegrationTest
[INFO] Tests run: 5,  Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.SigninPeriodIntegrationTest
[INFO] Tests run: 6,  Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.WorldBossDamageTierIntegrationTest
[INFO] Tests run: 13, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.WorldBossServiceIntegrationTest
[INFO] Tests run: 48, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
``§

（连本机 MySQL `sanguo`，真实配置 `shared-config/world-boss.json` / `shared-config/signin.json`。）

### 4.2 `WorldBossDamageTierIntegrationTest`（6 个用例）

| 用例 | 钉住的事 |
| --- | --- |
| `defaultModeIsRank` | 默认（开关关）仍按名次发 `rankDropIds[rank-1]`；结算来源是 `WORLD_BOSS_RANK`；只发过 **1 份**奖励（`COUNT(DISTINCT rid)=1`） |
| `damageTierModeGrantsByDamageRatio` | 开关开：50%→第 1 档、20.8%→第 2 档、5%→**第 4 档**（不是名次口径的第 3 档）、0.5%→不发；且 `WORLD_BOSS_RANK` 流水 **0 行**（互斥） |
| `switchingModeMidSeasonDoesNotDoubleGrant` | 名次口径发过（9501）后切到分档口径再结算：**不再发**（不会补发 9504），整个周期只有 1 个 rid |
| `bossWithoutThresholdsFallsBackToRank` | 表里没配 `damageTierThresholds` 的 Boss，即便开关打开也走名次口径（可选字段，不报错） |
| `belowLowestThresholdOnlyGetsParticipationReward` | 真实挑战一次拿参战奖（9506）→ 上一周期只有 0.5% 伤害 → 结算**不发任何东西**，余额只多了参战奖那一份 |
| `settlementIsIdempotent` | 同一赛季第二次结算 `grantedPlayers=0`、余额不变 |

**档位与名次故意错开**（这是断言能证明「互斥」的关键）：
表里 `hp=120000000`、阈值 `[5000,2000,1000,500,100]`，于是 5% 伤害 = 600 万 = **第 4 档**，
而同样的 5% 伤害按名次只排到**第 3 名**——
名次口径发 9503（coin 140）、分档口径发 9504（coin 110），数额不同才分得清「发的到底是哪一份、且只有一份」。

### 4.3 回归：本轮改动触及的既有套件

改动动了 `WorldBossRankSettler`、`WorldBossService`、`SigninService`、`DailyTaskProgress`、
`Wave1Progress`，所以把既有相关套件一起跑，确认没有回归：

``§
[INFO] Tests run: 11, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.SigninIntegrationTest
[INFO] Tests run: 13, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.WorldBossServiceIntegrationTest
[INFO] Tests run: 3,  Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.DailyPeriodSeamIntegrationTest
[INFO] Tests run: 10, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.DailyTaskAchievementSigninIntegrationTest
[INFO] BUILD SUCCESS
``§

其中既有套件里最关键的一条是 `WorldBossServiceIntegrationTest#rankRewardsAreGrantedAfterSettlement`
（名次口径结算 + 结算过一次不重复发）——它与本轮新增的 `defaultModeIsRank` 一起，
把「默认口径零回归」这件事从两个方向钉住。

### 4.4 `SigninPeriodIntegrationTest`（5 个用例）

| 用例 | 钉住的事 |
| --- | --- |
| `fiveAmSplitsPeriod` | 04:59 属 11-28 周期、05:00 起翻到 11-29 周期（周期标签 = 周期起始那一天） |
| `signedInPeriodCounts` | 周期内签过一次 → SIGNIN 进度 **1**；周期翻页后同一笔签到 → **0** |
| `signedInPreviousPeriodDoesNotCount` | 上一周期签过、本周期没签 → 进度 **0**（不把上一周期的签到算进来）；签到当天的周期里是 1 |
| `signinBeforeFiveStillCountsInCurrentPeriod` | 11-30 凌晨 04:30（任务仍属 11-29 周期）签到记在 11-29 → 进度 **1**；对照「自然日今天（11-30）无签到记录」——旧口径正是在这里会错算成 0 |
| `panelKeepsNaturalCalendar` | 面板 `period` 是自然月（7 位 `yyyy-MM`）、且 04:59 与 05:01 两次取值相同 → 面板**不随**每日任务的 05:00 切日而变 |

**时间怎么造**：给 `DailyPeriod` 注入可拨动的 `Clock`（与项目里挂机/体力恢复同一个 `Clock` 的先例一致），
签到明细直接写死 `sign_date`。**不改系统时间、不 sleep**。
Boss 侧同理：注入可拨动的 `Clock`，周期标签跟着 `WorldBossClock.weekPeriodOf` 走，不依赖墙上时间。

---

## 五、遗留与需要拍板

| # | 事项 | 需要谁拍板 | 说明 |
| --- | --- | --- | --- |
| 1 | **第 1 档（50%）无人可达** | 内容线 / 产品 | 现有约束下（每周 3 次 × 单次上限 hp/10）单玩家单周期最多 30%。可选：降阈值 / 改分母（全服总伤害）/ 放宽次数或单次上限。详见 §1.8 |
| 2 | **分档口径是否启用** | MiniMax（E4 评审） | 契约写明「是否需要启用由 MiniMax 在 E4 评审时定」。启用只需改 `game.world-boss.settle-mode=damage-tier`，不用改表、不用改代码 |
| 3 | **补签算不算本周期签到** | 产品 | 本轮按「补的是昨天，不算本周期」实现。若要「今天补签就算今天签过」，需另定口径 |
| 4 | **成就的 SIGNIN 口径** | 内容线 | `Wave1Progress.SIGNIN` 仍按自然日 today（终身累计口径）。若成就将来要用 SIGNIN，请确认「累计签到天数 ≥ N」还是「签过就算」 |
| 5 | **客户端展示与协议扩展** | 客户端 / 协议 | 服务端已在 Boss 视图下发 `settleMode` 与 `damageTierThresholds`，但 WS 层（`ws/**`）是显式字段映射，**本轮未改协议**，客户端仍按名次展示奖励表。切分档口径前需要一次协议扩展 |
| 6 | **provisional 兜底表补字段** | 内容线 / 下次导表 | `serve/game-server/src/main/resources/wave1/world-boss.json` 缺 `damageTierThresholds`（按「形状逐字段一致」的仓库约定应补）。当前不影响：缺字段 = 空 = 走名次口径 = 默认口径 |
| 7 | **协议模块测试编译** | 协议 owner | `serve/protocol/src/test/java/protocol/BattleReportRoundTripTest.java` 在本轮开始前就编译不过（`mvn -am` 会被它挡住）。不在本轮范围，未改动 |

---

## 六、与上游契约的对应

- 契约 `wave2b-content-gaps.md` §5：服务端默认仍以 `rankDropIds` 为准 ✓；
  `damageTierThresholds` 作为**可切换的备选口径**落地，二选一不叠加 ✓。
- 契约 §4（`enemyPower` 口径）：本轮服务端不需改，未触碰 ✓。
- 契约 §6 / §7：擂台、guest / device 不在本轮范围，未触碰 ✓。
