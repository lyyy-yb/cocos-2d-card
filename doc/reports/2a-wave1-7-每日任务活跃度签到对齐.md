# 2a-wave1 对齐遗留包 C：每日任务按天计数 / 活跃度宝箱 / 签到补签

- 状态：**完成**。每日任务进度改为按天累计、每日任务与活跃度宝箱改用 **05:00 切日**、活跃度宝箱与签到补签两个玩法从「没接」到「接上」。
- 分支：`2a-wave2`（基线 main `191c818`），未做任何 git 写操作。
- 本包只动服务端三个包（`wave1/daily`、`wave1/activity`、`wave1/signin`）+ 三个测试类 + 本报告；
  `shared-config/**`、`db/migration/**`、`Wave1Time`、`Wave1Progress`、`Wave1DailyCounter`、`SettleService` 一律未改。

---

## 1. 做了什么

### 1.1 每日任务：终身累计 → 当日累计

`daily-task.json` 的表注释写死了「goal 为**当日累计**目标」，但进度原先走
`Wave1Progress` → `TaskService#progress`，那是**终身累计**——玩家第一天做完的任务第二天永远显示已完成，
每日任务实际退化成了「一次性任务」。

现在的分流（全部集中在 `wave1/daily/DailyTaskProgress` 一处做，**成就那边一行没动**，成就是终身累计）：

| cond | 性质 | 进度来源 | 理由 |
|---|---|---|---|
| `CLEAR_STAGE` / `IDLE_CLAIM` / `SWEEP` / `GACHA_DRAWS` | 事件类 | `Wave1DailyCounter#countToday`（现查 `battle_report` / `asset_log` / `gacha_log` 的 `created_at`，不新增计数表） | 「做几次」必须按天切片 |
| `LORD_LEVEL` / `POWER` / `LINEUP_SIZE` | 状态类 | `Wave1Progress`（取当前值，与主线任务、成就同一份查询） | 「现在是什么」没有「累计」这一说 |
| `SIGNIN`（表外） | 状态类 | `Wave1Progress#SIGNIN` → `signin_record.last_day` | 「今天签没签」只有一个真相来源 |
| 不认识的 cond | — | 交给 `Wave1Progress` 抛 `CONFIG_VERSION_MISMATCH` | 静默当 0 的表现是「这条任务永远完不成」，上线后极难定位 |

> **两处兜底（公共类补齐后可删）**：公共类 `Wave1DailyCounter` 的两个分支与 `TaskDef.CONDS` 的权威口径对不上，
> 本包在 `DailyTaskProgress` 里补齐，补的是**语义**不是窗口：
> 1. `CLEAR_STAGE` 且 `target=0`（=「通关**任意**关卡 3 次」，与主线 `TaskService#progress` 的 target=0 分支同口径）：
>    公共类固定按 `stage_id = target` 精确匹配，target=0 时只会去数 `stage_id=0` 的行——那种关卡不存在，
>    结果恒为 0，这条任务将永远完不成（20 活跃度拿不到，120 档宝箱也就永远开不了）。
> 2. `IDLE_CLAIM`：`TaskDef` 的定义是「累计领取挂机收益次数（**离线领取 + 快速挂机**）」，主线那条 SQL 也是
>    `reason IN ('IDLE','QUICK_IDLE')`；公共类只数 `'IDLE'`，只用快速挂机的玩家进度恒为 0。
>
> 窗口与公共类一致（自然日零点，`DailyPeriod.eventWindowStart()`），不另起一套：两个条件给出两个答案，
> 比一个条件算错更难查。**建议父任务把这两条补进公共类，然后删掉 `DailyTaskProgress` 里的兜底。**

### 1.2 每日任务与活跃度宝箱：05:00 切日

内容线权威表 `daily-task.json` / `activity-box.json` 都写着「每天 05:00 重置」，而
`Wave1Time.todayPeriod()` 是自然日（00:00 切）。两个口径必须挑一个，本包挑 05:00，
新增 `wave1/daily/DailyPeriod`（本包独占，不动 `Wave1Time`——副本 / 塔 / Boss 的每日次数仍用自然日）：

- **周期标签** = 周期起始那一天的日期。11-29 04:59 → `2026-11-28`；11-29 05:01 → `2026-11-29`。
- **为什么是 05:00**：①凌晨 0~5 点还在玩的玩家不会在半夜被硬切一刀（前一天没领的还能领完，
  5 点之后才真正换新任务）；②和运营的日切点对齐，玩家看到的「今天」和运营看到的「今天」是同一天。
- `daily_task_record.period` 与 `activity_box_record.period` 都用这个标签，
  两个玩法同一时刻切换，不会出现「任务刚重置、宝箱还是昨天」的半截状态。

### 1.3 活跃度宝箱（原来没接）

- 配置：`shared-config/activity-box.json`（5 档，id / nameTerm / activity / dropId）。
- 接口：`GET /api/activity-box/list`（各档：是否达标 / 是否已领 / 能否领 / 奖励预览）
  与 `POST /api/activity-box/claim`（`{rid, boxId}`，幂等）。
- **每档每日限领 1 次**：靠主键 `(player_id, box_id, period)` 兜底，不靠「先查再插」。
- **已领过 → 幂等回放**：换 rid 再来，服务层回放同一份业务结果（奖励与已领状态），**不再发第二次奖**；
  同一个 rid 的重放在控制器层逐字节回放上一次响应。
  （表里没有存原始响应，所以服务层的回放给的是**当前**余额，这点在代码注释里写死了。）

### 1.4 签到补签（原来没接）

- 接口：`POST /api/signin/makeup`（`{rid}`，幂等），补的是**昨天**（漏签的那天）。
- 表：`signin_day_record`（`player_id, server_id, sign_date, day_no, makeup, makeup_cost, created_at`，主键 `(player_id, sign_date)`）。
- 既有 `signin_record`（按月行：sign_days / streak / last_day）继续用，「周期内第几天」的判定与既有实现完全一致：
  第 N 次签到对应 `day = ((N-1) % cycleDays) + 1`，补签也吃一个档位。

---

## 2. 口径（结论先行）

### 2.1 活跃度

**当日活跃度 = 当日已领取的每日任务的 `activity` 之和**（口径只有一处实现：`DailyTaskService#activityOf`）。

- 活跃度是**领**每日任务奖励时给的，不是「做完了就给」：玩家做完不领，活跃度不涨。
  否则玩家可以攒着不领、一次性把 120 活跃度全拿到手，宝箱档位就失去了「每天推进一点」的意义。
- 因此活跃度宝箱天然排在每日任务后面：先把每日任务领了，档位才够得着。
- 周期与每日任务同一个（05:00 口径），切日时一起重置。

### 2.2 补签

| 口径 | 结论 | 理由 |
|---|---|---|
| 能补哪天 | **只能补昨天** | 表注释写的是「每日限 1 次」；更早漏掉的不再补 |
| 「每日限 1 次」指什么 | **指补签次数**（不是签到次数） | 「每日限 1 次」如果指签到次数，就和「每天点一次领奖励」自相矛盾 |
| 每日限 1 次怎么保证 | **结构性保证，不需要计数列** | 能补的只有昨天，而一个签到日只有一条记录（主键 `(player_id, sign_date)`），所以一个自然日最多产生一次补签 |
| 消耗 | 被补那天的档位行的 `makeupCost`（当前表全是 50 coin），余额不足由 `SettleService` 抛 | 表说了算，不写死 50 |
| 补签吃档位吗 | **吃**，与正常签到共用同一套档位序列 | 「周期内第几天」的判定必须与既有实现一致 |
| 补签计入连续签到吗 | **计入** | 补签花 coin 买的就是「那天算签到了」；不计入的话玩家看到「我昨天补签了，今天签到还是从 1 开始」，像是白花了 coin |
| 「先签了今天、再补昨天」 | 允许，但**连续天数不追溯修改** | 连续天数是签到当时算出来的历史值，改它就得回算一串历史值；此时只把档位往后挪一格 |
| 补签写哪张表 | `signin_day_record`（`makeup=1` + `makeup_cost`），`signin_record` 同步 `sign_days/streak/last_day` | 只看 `signin_record` 的 `sign_days` 分不出「这天是补的」，补签次数与漏签分析都要靠逐日记录 |
| 正常签到也写逐日记录吗 | **也写**（`makeup=0`、`makeup_cost=0`） | 这张表是「签到**逐日**记录」不是「补签流水」：只写补签的话，「正常签到」与「漏签」同样都没有行，谁也分不出来。写全之后三态清晰：**有行且 `makeup=1` = 补签，有行且 `makeup=0` = 正常签到，没有行 = 漏签**。权威状态仍是 `signin_record`，逐日记录只是可查的明细 |

补签的流水分两笔：扣 coin 用新来源 `SIGNIN_MAKEUP_COST`，发奖励仍用 `SIGNIN`。
分开是因为扣与发方向相反，混在一个来源里，日报按来源聚合时看不出「补签净花了多少」。

---

## 3. 文件清单

### 3.1 新建

| 文件 | 内容 |
|---|---|
| `serve/game-server/src/main/java/com/game/wave1/daily/DailyPeriod.java` | **05:00 切日**的周期口径（`periodOf(LocalDateTime)` 是唯一的「时间 → 周期」换算，测试也只测它） |
| `serve/game-server/src/main/java/com/game/wave1/daily/DailyTaskProgress.java` | 进度分流：事件类按天 / 状态类取当前值（含公共类的两处兜底） |
| `serve/game-server/src/main/java/com/game/wave1/activity/ActivityBoxDef.java` | `activity-box.json` 的形状 |
| `serve/game-server/src/main/java/com/game/wave1/activity/ActivityBoxService.java` | 宝箱列表 + 领奖（每档每日 1 次、幂等回放）；`REASON_ACTIVITY_BOX` |
| `serve/game-server/src/main/java/com/game/wave1/activity/ActivityBoxController.java` | `/api/activity-box/list`、`/api/activity-box/claim` |
| `serve/game-server/src/test/java/com/game/biz/ActivityBoxIntegrationTest.java` | 4 个用例 |
| `doc/reports/2a-wave1-7-每日任务活跃度签到对齐.md` | 本报告 |

### 3.2 改动

| 文件 | 改了什么 |
|---|---|
| `wave1/daily/DailyTaskService.java` | 进度改走 `DailyTaskProgress`；period 改用 `DailyPeriod.today()`（05:00）；新增 `activityOf(playerId, period)` 供宝箱用 |
| `wave1/signin/SigninService.java` | 新增 `makeup(playerId, rid)`、`makeupAvailable(playerId)`；正常签到也写一行 `signin_day_record`（`makeup=0`，见 §2.2）；状态接口加 `makeupAvailable` / `makeupDate`；新来源 `SIGNIN_MAKEUP_COST` |
| `wave1/signin/SigninController.java` | 新增 `POST /api/signin/makeup`（rid 幂等，失败 release） |
| `wave1/signin/SigninDef.java` | 只改注释（`makeupCost` 的说明从「不接」改成「实现见 SigninService#makeup」） |
| `test/.../DailyTaskAchievementSigninIntegrationTest.java` | 追加 2 个用例；**改写 1 个既有用例**（见 §5.2） |
| `test/.../SigninIntegrationTest.java` | 追加 4 个补签用例 |

### 3.3 只读、未改动

`shared-config/**`、`db/migration/**`、`Wave1Time`、`Wave1Progress`、`Wave1DailyCounter`、`Wave1Config`、
`SettleService`、`TaskService`、`biz/**`（除本包测试）、`app/**`、`lab/**`、`serve/config-loader/**`、`serve/sim-core/**`、`protocol/**`。

---

## 4. 接口

| 方法 | 路径 | 请求 | 幂等 |
|---|---|---|---|
| GET | `/api/daily-task/list` | — | — |
| POST | `/api/daily-task/claim` | `{rid, taskId}` | 同 rid 回放；同一天同一任务再领被拒 |
| GET | `/api/activity-box/list` | — | — |
| POST | `/api/activity-box/claim` | `{rid, boxId}` | 同 rid 逐字节回放；换 rid 再领 → 服务层回放同一份结果，不发第二次奖 |
| GET | `/api/signin/state` | — | —（新增 `makeupAvailable` / `makeupDate`） |
| POST | `/api/signin/claim` | `{rid}` | 同 rid 回放 |
| POST | `/api/signin/makeup` | `{rid}` | 同 rid 回放；昨天已签 / 已补过 → 拒 |

---

## 5. 测试

### 5.1 实测结果

真连本机 MySQL（`sanguo`），真实配置 `shared-config/**`，Java 17：

```
[INFO] Tests run: 10, Failures: 0, Errors: 0, Skipped: 0  -- DailyTaskAchievementSigninIntegrationTest
[INFO] Tests run: 11, Failures: 0, Errors: 0, Skipped: 0  -- SigninIntegrationTest
[INFO] Tests run:  4, Failures: 0, Errors: 0, Skipped: 0  -- ActivityBoxIntegrationTest
合计 25 个用例，全绿（0 containers failed）
```

新增用例逐条对应要求：

| 要求 | 用例 | 断言要点 |
|---|---|---|
| 每日任务进度是**当日**累计 | `dailyTaskProgressCountsOnlyToday` | 今天 3 场计入；前天 5 场不计；`player_stage` 的历史累计 9 次也不计（防止有人把终身累计当当日进度） |
| 05:00 边界 | `dailyTaskPeriodResetsAtFiveAm` | 04:59 → `2026-11-28`；05:00 / 05:01 / 23:59 → `2026-11-29`；次日 04:59 仍属前一天；接口下发的 period 与口径一致 |
| 活跃度宝箱：达标可领 | `boxClaimPaysOncePerDay` | 领两条每日任务 → 活跃度 20 → 领第 1 档，银两按 dropId=9701 增加，记录落库 |
| 每档每日 1 次 / 领完再领幂等回放 | 同上 + `boxClaimSameRidReplays` | 换 rid 再领 → `replayed=true` 且余额不再变；同 rid 重放 → 回放同一份响应、不发第二次奖 |
| 不达标被拒 | `boxClaimNeedsEnoughActivity` | 抛 BizException「活跃度不足」，不发奖、不留记录 |
| 补签：补昨天成功并扣 50 coin | `makeupSignsYesterday` | 扣 50 coin（第 1 档奖励另含 10 coin，净 −40）、发昨天那一档奖励、`signin_day_record` 里 `makeup=1`、`makeup_cost=50` |
| 同一天补签第二次被拒 | `makeupTwiceSameDayIsRejected` | 抛 BizException，不扣钱、不发奖、只有一条逐日记录 |
| 补签计入连续签到 | `makeupKeepsStreakChain` | 两天前签过（streak=1）→ 补昨天后 streak=2 |
| 正常签到也进逐日记录 | `firstSignin`（既有用例补断言） | 正常签到写一行 `signin_day_record`：`makeup=0`、`makeup_cost=0` |
| 同一 rid 重放不重复发奖 | `makeupSameRidReplays`、`boxClaimSameRidReplays` | 只扣一次 coin、只发一次奖、只留一条记录 |

### 5.2 改了一个既有用例（必须说明）

`clearStageProgressSupportsBothTargetForms` 原先断言「每日任务的 `CLEAR_STAGE` 进度 = `player_stage.clear_count` 的终身累计」
（插 3 行 `player_stage` 后断言进度 = 3）。这正是本次要改掉的行为——**终身累计当当日进度**，
所以该用例按新口径改写为：每日任务只认**今天**的战报（`battle_report`），历史累计不计入；
成就那一半（终身累计）保持原断言不变。断言意图已在用例的 `@DisplayName` 与注释里写清。

### 5.3 测试为什么不是用 `mvn test` 跑的（环境阻塞，非本包问题）

父任务给的命令 `mvn -B test -pl game-server -am -Dtest=...` 在**当前工作副本**里跑不起来，
三个阻塞点都在别人的地盘上：

1. **`serve/protocol` 模块测试编译失败**（别的 worker 正在改 proto：`battle.Battle` → ?、`net.Frame` → `net.FrameOuterClass`，
   `protocol/src/test/java/protocol/BattleReportRoundTripTest.java` 引用的类已改名）。
   `-am` 会先构建 protocol 模块，于是整个命令在跑我的用例之前就停了。
2. **`serve/game-server` 主代码编译失败**（别的 worker 新增的 `wave2/mail/AnnouncementService.java`、
   `MailService.java` 把 `LocalDateTime.toInstant(ZoneId)` 当成 `toInstant(ZoneOffset)` 用，
   还有 `WsCommandRouter.pushFrame(int, Message)` 尚未存在）。
3. **数据库结构版本对不上**（已由别人修好，但一度挡住所有人）：
   本机库被 Flyway 推到了 **19**（V18 波 1 对齐 = 本包要用的 `activity_box_record` / `signin_day_record`，
   V19 是别的 worker 的 wave2 邮件），而 `shared-config/version.json` 的 `sqlVersion` 当时还是 **17**，
   `SqlVersionChecker` 的规则是「不一致就拒绝启动」，Spring 上下文根本起不来
   （实测：`数据库结构版本与配置声明不一致，拒绝启动：数据库当前 v19（flyway_schema_history），version.json 声明 sqlVersion=17`）。
   按 `SqlVersionChecker` 的注释（「新增一个迁移脚本就把 sqlVersion 加 1」），`version.json` 应改成 19——
   `shared-config/**` 是内容线权威表、**本包未改**，后由别的 worker 改成 19（本包验证是在这之前做的，见下）。

为了让本包能自证，本地验证走了等价的隔离路径（**没有改动任何别人的文件**）：

- 用 `javac -sourcepath` 只编译「本包的 4 个根 + `GameServerApplication`」，
  依赖类由 sourcepath 自动带出，**别的 worker 尚未写完的 `wave2/mail/**` 不进这次编译**；
- 输出到 `serve/game-server/target/agentc-classes` / `agentc-test-classes`（自己的目录，
  避免与别人的 `mvn` 构建互相清 `target/classes`）；
- 验证初期配置目录用 `shared-config` 的**副本**（只把副本里 `version.json` 的 `sqlVersion` 改成 19，与库一致）；
  `shared-config/version.json` 被别人改成 19 之后，**最终一轮验证直接用真实的 `shared-config` 重跑，三个类同样全绿**；
- 用 JUnit Platform Launcher 启动用例（surefire 的 `workingDirectory` 没有可用的 user property，
  改不了相对路径 `../../shared-config` 的解析基准）。
- 辅助脚本都在 `serve/game-server/target/`（git 忽略目录）里，仓库里没有留下任何临时文件。

> 等上面 1、2 条（protocol 模块的 proto 改名、wave2/mail 的编译错）落地后，用父任务给的 `mvn -B test ...` 命令应当可以直接跑通；
> 本包的用例本身不依赖任何上述绕行手段。

**另外**：本机 MySQL 是四个 worker 共享的，并发跑测试时会出现与本包无关的偶发失败——
实测有一次 `makeupTwiceSameDayIsRejected` 挂在 `newPlayer()` 的
`INSERT INTO session ... Deadlock found when trying to get lock`（登录建会话与别人的测试并发插 session 撞了）。
重跑即绿，不是本包代码的问题；但父任务汇总时若看到这类报错，先重跑再判。

---

## 6. 遗留与建议

1. **`shared-config/version.json` 的 `sqlVersion` 要从 17 改成 19**（库已是 v19），
   否则所有真库测试都起不来。这是内容线权威表，本包未改。
2. **`Wave1DailyCounter` 建议补两条分支**（见 §1.1）：`CLEAR_STAGE` 且 `target=0` 时不限关卡；
   `IDLE_CLAIM` 计数 `reason IN ('IDLE','QUICK_IDLE')`。补齐后删掉 `DailyTaskProgress` 里的两处兜底。
3. **00:00–05:00 的接缝（口径已按父任务给定实现，但要写进交付说明）**：
   计数窗口是**自然日零点**（与公共类 `Wave1DailyCounter` 一致），周期标签是 **05:00**。
   于是 0 点到 5 点之间：
   - 事件计数从 0 点起算，而周期标签还是前一天——玩家在这一时段做的事会计入当前周期的进度，
     5 点切日后同一批事又会计入新周期的进度（**同一段时间的活跃度可能被两个周期各算一次**，
     宝箱档位因此可能提前够到）；
   - 反过来，周期开始后到 0 点之间做的事，在 0 点后不再计数——「当天 0 点前做的量」在 0 点后看不到。
   这是「计数窗口=自然日、周期=05:00」两个口径的必然结果，不是 bug，但**建议父任务拍板**：
   要么把计数窗口也改成 05:00（给公共类加一个窗口入参，本包的 `DailyPeriod.eventWindowStart()` 跟着改，
   只有一个地方要动），要么把周期改回自然日。两者选一，边界就消失了。
4. **补签只补昨天**：更早漏掉的不能补，玩家会觉得「漏了两天就全没了」。若要支持补 N 天，
   需要把「每日限 1 次」改成「每日限 N 次」，并给 `signin_day_record` 补一列「操作日」——
   现在 `sign_date` 记的是**被补的那天**，从表里看不出「这次补签是哪天做的」。
5. **签到周期仍是自然日**（`signin_record.period` 是 `yyyy-MM`、`last_day` 是自然日），
   与每日任务 / 活跃度宝箱的 05:00 周期**不一致**：0~5 点之间，签到已经翻页而每日任务还没翻。
   本包没有改签到的周期（既有实现与既有测试都是自然日口径），但客户端要显示「今天」时要注意这个差。
6. 活跃度宝箱的「已领过 → 回放」目前给的是**当前余额**（表里没存原始响应），
   若要逐字节回放，需要在 `activity_box_record` 上加一列存响应体。

---

## 7. 与其他 worker 的交叉

- 本包不碰 `wave1/dungeon`、`wave1/tower`、`wave1/worldboss`、`wave2/**`、`protocol/**`、`shared-config/**`。
- 并发构建会互相清 `target/classes`（maven-compiler-plugin 检测到变更会清空输出目录再重编），
  本包验证时用独立输出目录规避；父任务/其他 worker 直接 `mvn test` 时若遇到莫名其妙的
  `NoClassDefFoundError`，多半就是这个原因，重跑即可。
