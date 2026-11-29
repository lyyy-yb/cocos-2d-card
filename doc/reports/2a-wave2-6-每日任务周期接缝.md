# 2a 波 2 · 每日任务「周期 05:00」与「计数窗口 00:00」接缝（上线风险清单 #9）

- 日期：2026-11-29
- 分支：`2a-wave2b`（worktree `E:\youxiworkspace\game-2a-wave2b`，基线 main `33d9b37`）
- 范围：每日任务的**周期**与**计数窗口**口径统一；口径只有一处
- 状态：✅ 已落地并实测（13/13 绿）

---

## 一、问题复述

### 1.1 两个口径错开 5 小时

| 概念 | 原口径 | 出处 |
| --- | --- | --- |
| 每日任务的**周期** | **05:00** 切 | 内容线权威表 `daily-task.json` 写「每天 05:00 重置」；`DailyPeriod.periodDate()`（05:00 之前算前一天） |
| 「当日累计」的**计数窗口** | **自然日 00:00** 切 | `Wave1DailyCounter.dayStart()` = 当天零点；`DailyPeriod.eventWindowStart()` 也返回当天零点 |

周期标签（`period` 列）是 05:00 口径，进度数字却是 00:00 口径 —— 同一个「今天」，两个答案。

### 1.2 后果方向一：重复计数（活跃度提前够到宝箱档位）

复现步骤：

1. D-1 日 05:00 起进入周期 `D-1`；
2. D 日 **04:00** 推关（战报 `created_at = D 04:00`）；
3. 04:00~05:00 之间查每日任务：这 1 场计入周期 D-1（窗口起点 D-1 05:00 ≤ D 04:00）✅；
4. D 日 **05:00** 周期切到 D，而窗口起点仍按自然日 = D 00:00 → **同一场战报仍在窗口里** → 又被算一遍；
5. 结果：同一件事在两个周期各算一次。活跃度是「领每日任务奖励时给的 activity 之和」，进度虚高就会让玩家**提前够到 `activity-box.json` 的宝箱档位**，等于白送一档。

### 1.3 后果方向二：进度白丢（玩家明明做完了，看到的却是 0）

复现步骤：

1. D-1 日 **23:50** 推关；
2. D 日 00:00 窗口滑动，起点变成 D 00:00 → 23:50 的事**掉出计数窗口**；
3. 但周期 D-1 还没关（要等 D 日 05:00）→ 玩家面板上这条任务是「进度 0 / 未完成」，而他明明做完了；
4. 玩家要么投诉「进度丢了」，要么在 05:00 之后被硬切一刀，两种都是客诉。

> 两个方向的共同根因：**「当日累计」这件事必须和「当日」用同一个口径**。周期按 05:00 切、窗口按 00:00 切，中间那 5 小时必然出戏。

---

## 二、三种方案的取舍

| 方案 | 做法 | 代价 / 风险 | 结论 |
| --- | --- | --- | --- |
| **A. 计数窗口跟随周期**（窗口起点 = 周期起点 = 05:00） | 窗口定义收敛到 `DailyPeriod` 一处，起点就是当前周期起点 | 事件流水的「当日」语义从自然日变成「05:00 日」，与日历直觉差 5 小时（运营统计需同步说明） | ✅ **选它** |
| **B. 周期改回自然日 00:00** | 把 `DailyPeriod` 的周期也切成 00:00 | 与内容线权威表 `daily-task.json` / `activity-box.json` 的「每天 05:00 重置」**直接冲突**，要改内容表；凌晨活跃玩家被硬切一刀（当天任务清零、没领的奖励作废）；还要改 `activity-box` 的周期键 | ✗ |
| **C. 保留两个口径，只在切换时对齐** | 周期切换那一刻把计数窗口同步切过去 | 仍要两套规则 + 切换点对齐逻辑；切点前 5 小时的事件仍必须二选一（算前一个还是后一个周期）——本质还是要回答「窗口 = 周期」这个问题；复杂度换不来正确性，还多一个能写错的地方 | ✗ |

### 为什么选 A

- **一个口径只有一处**：`DailyPeriod.RESET_TIME` 是 05:00 规则的唯一来源，窗口起点直接取周期起点，不存在第二份 05:00 规则可写歪。
- **玩家心里的「今天」就是周期**：面板上的 period、领奖记录、活跃度、计数窗口全部落在同一个 05:00 日切上，天然自洽。
- **5 小时错位自动消失**：00:00~05:00 的事只算进前一个周期（不重复）；23:50 的事在次日 05:00 前一直留在窗口里（不丢）。
- **不动内容表、不动别的玩法**：副本 / 试炼塔 / 世界 Boss 仍按自然日（`Wave1Time.todayPeriod()` 没动）；只改每日任务这一条链。
- **C 其实绕不开 A 要回答的问题**：无论怎么「切换时对齐」，跨切点的事件归哪个周期只有「窗口 = 周期」这一个自洽答案。

---

## 三、最终口径与理由

| 项 | 口径 |
| --- | --- |
| 周期标签 `period` | 周期**起始那一天**的日期（`yyyy-MM-dd`），05:00 之前算前一天（**不变**） |
| 计数窗口起点 | **当前周期的起点**（运营时区 05:00） |
| 唯一来源 | `com.game.wave1.daily.DailyPeriod` |

周期 ↔ 窗口对照（窗口 = 周期起点，所以两者永远同进同退）：

- 11-29 04:59 → 周期 `2026-11-28`，窗口 `2026-11-28 05:00` ~ `2026-11-29 05:00`
- 11-29 05:01 → 周期 `2026-11-29`，窗口 `2026-11-29 05:00` ~ `2026-11-30 05:00`

---

## 四、实现的改动点（口径只有一处）

| 文件 | 改动 |
| --- | --- |
| `serve/game-server/src/main/java/com/game/wave1/daily/DailyPeriod.java` | ① `eventWindowStart()`：由「当天零点」改为「**当前周期起点（05:00）**」；② 新增重载 `eventWindowStart(LocalDateTime now)`（纯函数，给测试与推算用）；③ `today()` / `periodStart()` 统一走新的 `now()`；④ 新增可注入时钟 `useClock(Clock)` / `resetClock()`（**仅测试用**，生产默认系统时钟）——05:00 规则仍只有 `RESET_TIME` 一处 |
| `serve/game-server/src/main/java/com/game/wave1/Wave1DailyCounter.java` | `dayStart()`：**不再自己算** `LocalDate.now(ZONE).atStartOfDay()`，改为直接调 `DailyPeriod.eventWindowStart()`；本地那份 00:00 规则删除 |
| `serve/game-server/src/test/java/com/game/biz/DailyPeriodSeamIntegrationTest.java` | 新增（3 例，见 `五） |
| `doc/reports/2a-wave2-6-每日任务周期接缝.md` | 本文件 |

**读后确认、确认不需要改的**（都是「读，别改」范围，本轮只读）：

| 文件 | 结论 |
| --- | --- |
| `wave1/daily/DailyTaskProgress.java` | 两处兜底 SQL（通关任意关卡 / 挂机领取）本来就调 `DailyPeriod.eventWindowStart()` → **自动跟随新窗口**，无需改代码。⚠️ 它的类注释仍写「窗口与公共类一致（**自然日零点**…）」→ 注释漂移，见 `六-2 |
| `wave1/activity/ActivityBoxService.java` | 周期键就是 `DailyPeriod.today()`（05:00 口径），**没有另算一份** → 与每日任务**同一个周期键**，本次不需要改 |
| `wave1/daily/DailyTaskService.java` | 周期键 `DailyPeriod.today()`，不变 |
| `wave1/Wave1Time.java` | 自然日口径**不动**（副本 / 塔 / 世界 Boss 还在用） |

**影响面**：`Wave1DailyCounter.countToday()` 全仓只被 `DailyTaskProgress`（即每日任务链）调用（grep 确认）；主线任务与成就是终身累计，不走这条链 → **不受影响**。领奖记录、`period` 列、活跃度口径都没变。

---

## 五、测试

新增 `DailyPeriodSeamIntegrationTest`（3 例）：

| 用例 | 钉住什么 |
| --- | --- |
| `fiveAmSplitsPeriodAndWindow` | 04:59 与 05:01 **分属两个周期**；窗口起点 = 周期起点（不是自然日零点）；活跃度宝箱与每日任务**同一个周期键**、同一时刻一起翻页 |
| `eventBeforeFiveIsCountedOnlyInPreviousPeriod` | **04:00 做的事只被算进前一个周期**：切周期后进度里**不再**包含它（不重复计数） |
| `eventBeforeMidnightSurvivesUntilPeriodSwitch` | **23:50 的事在次日 05:00 前仍算前一个周期**（不白丢），05:01 周期切换后才切走 |

**时间怎么造**：给 `DailyPeriod` 注入一个可拨动的 `Clock`（沿用项目里 `AcceptanceTest` / `PlaytimeGuardIntegrationTest` 的 `MutableClock` 先例），战报 `created_at` 直接写死到指定时刻。**不改系统时间、不 sleep 等 05:00**；用例结束 `DailyPeriod.resetClock()` 复原，不影响同一 JVM 里的其它用例。

### 实测结果行

在仓库根按任务书给的命令跑（另两个 worker 的 WIP 文件当时已就位，`test-compile` 通过）：

```
[INFO] Tests run: 3, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 8.334 s -- in com.game.biz.DailyPeriodSeamIntegrationTest
[INFO] Tests run: 10, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 0.547 s -- in com.game.biz.DailyTaskAchievementSigninIntegrationTest
[INFO] Tests run: 13, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

同样两个类在**隔离副本目录**（`serve/seam-run/`，源码与仓库完全一致）里跑也是同一结果：13/13 全绿。

### 红测反证（用例确实咬住这条口径，不是空跑）

把窗口**临时**改回自然日零点（只在一次性副本目录里做，仓库源码未动）后重跑：

```
[ERROR] Tests run: 3, Failures: 3, Errors: 0, Skipped: 0
  eventBeforeFiveIsCountedOnlyInPreviousPeriod ==> expected: <0> but was: <1>            （重复计数）
  eventBeforeMidnightSurvivesUntilPeriodSwitch ==> expected: <1> but was: <0>            （进度白丢）
  fiveAmSplitsPeriodAndWindow ==> expected: <2026-11-28 05:00:00.0> but was: <2026-11-29 00:00:00.0>（窗口起点不是周期起点）
[INFO] BUILD FAILURE
```

→ 三个方向（重复计数 / 白丢 / 窗口起点）都被用例咬住。

### 跑法与并发说明

```powershell
cd E:\youxiworkspace\game-2a-wave2b\serve
mvn -B test -pl game-server -am '-Dtest=DailyTaskAchievementSigninIntegrationTest,DailyPeriodSeamIntegrationTest' '-Dsurefire.failIfNoSpecifiedTests=false'
```

- `+` 不是 surefire 的分隔符（本项目用的是 `,`），上面已按 `,` 写；两个类**同时跑**与**分别跑**都全绿。
- PowerShell 里 `-Dxxx=yyy` 必须**加引号**，否则 `-Dsurefire.failIfNoSpecifiedTests=false` 会被拆成两个参数、报「Unknown lifecycle phase」。
- **并发干扰**：同仓库另有两个 worker 在并行改 `com/game/ws/**`、`protocol/**` 各自的新文件，并发 maven 会互踩 `target/` —— 本轮撞到过两次「protocol 生成源被覆盖 → `com/game/ws/**` 编译找不到符号」与「别的 WIP 测试文件编译不过 → 整个模块 `test-compile` 失败」。为此中途有一段实测是在仓库内的一次性副本目录 `serve/seam-run/`（源码与仓库完全一致）里跑的，用完已移入回收站；等他们的 WIP 落位后，仓库根的标准命令也复跑通过（见上）。**未改动他们的任何文件。**

---

## 六、已知仍不一致的地方（本轮未改）

### 1. 签到的周期仍是自然月 `yyyy-MM`，「今天」是自然日 —— 与每日任务的 05:00 口径在 00:00~05:00 错开一天

- 签到：`Wave1Time.monthPeriod()`（自然月 `yyyy-MM`）+ `SigninService.today()` = `Wave1Time.today()`（自然日）。
- 每日任务：05:00 口径（周期 + 计数窗口）。
- **影响**：玩家在 D 日 04:00 签到，签到系统记在 D 日；而每日任务此刻仍属于 D-1 周期。
  ① 若内容线启用 `SIGNIN` 条件的每日任务（`TaskDef.CONDS` 里有 `SIGNIN`，`daily-task.json` 当前没有该行），玩家「今天签没签」在 00:00~05:00 会与每日任务面板对不上；
  ② 连续签到（streak）与补签按自然日推进，与每日任务的 05:00 日切不同步。
- **建议**：签到保持自然月 / 自然日（它是「日历」玩法，改成 05:00 会牵动补签、连续签到、跨月补签）；若内容线要用 `SIGNIN` 条件做每日任务，需显式写清「签到的今天」取哪个口径。短期由内容线**避免在每日任务里使用 `SIGNIN` 条件**。
- 状态：**既有口径，本轮未改**。

### 2. `DailyTaskProgress` 的类注释漂移

该文件本轮不在我的独占范围，未改。类注释仍写「窗口与公共类一致（**自然日零点**，见 `DailyPeriod#eventWindowStart()`）」——**代码行为已是周期窗口**，只有注释还是旧的。请该文件 owner 把注释改成「周期窗口（05:00）」。

### 3. 事件流水的「当日」语义变了（运营口径需同步）

`battle_report` / `asset_log` / `gacha_log` 的「当日」现在是 **05:00 日**。若运营日报 / 数据看板仍按自然日统计「今日通关数 / 今日活跃」，与游戏内面板会差 5 小时（同一批流水可能被算进前一天或后一天）。建议运营统计口径显式写明「每日任务口径 = 05:00 日」。

### 4. `Wave1Time.todayPeriod()`（自然日）仍被副本 / 塔 / 世界 Boss 用着

**本来就该如此，不要动**（动了会把那几个玩法的重置时间一起挪走）。

---

## 七、边界与遗留

### 本轮改动文件（4 个）

1. `serve/game-server/src/main/java/com/game/wave1/daily/DailyPeriod.java`（改）
2. `serve/game-server/src/main/java/com/game/wave1/Wave1DailyCounter.java`（改）
3. `serve/game-server/src/test/java/com/game/biz/DailyPeriodSeamIntegrationTest.java`（新增）
4. `doc/reports/2a-wave2-6-每日任务周期接缝.md`（新增，本文件）

未 `git add` / `commit` / `push`；未动 `app/**`、`lab/**`、`shared-config/**`、`serve/config-loader/**`、`serve/sim-core/**`、`wave1/` 下其它包、`wave2/**`、`serve/game-server/src/main/java/com/game/ws/**`、`db/migration/**`、`protocol/**`。

### 遗留

1. **把 `DailyPeriod` 的时钟接成应用的 `Clock` bean**（与挂机 / 体力恢复共用同一个可拨时钟，参考 `WorldBossClock`）。现在的 `useClock()` 是静态注入，语义上更接近「测试专用开关」；接上 bean 之后，生产与测试用同一套时间源，更符合 `ClockConfiguration` 的约定。
2. **包级循环依赖**：`wave1.Wave1DailyCounter` → `wave1.daily.DailyPeriod`，而 `wave1.daily.DailyTaskProgress` → `wave1.Wave1DailyCounter`（Java 允许）。可选重构：把窗口口径下沉到 `wave1` 下的独立类，或把计数器挪进 `daily` 包。
3. **内容线建议**：`daily-task.json` 的注释「goal 为**当日累计**目标」现在有歧义 —— 建议写明「当日 = 05:00 日（与 period 一致）」。

### 风险评估

**低**。改动只影响每日任务的**进度计数窗口**：周期标签、领奖记录、活跃度、宝箱档位、其它玩法的重置时间都没变；口径从两份收敛为一份。