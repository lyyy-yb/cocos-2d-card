# 波 2.5 签到周期口径：内容侧建议

## 1. 问题

签到与每日任务用了两条不同的「日」：

| 系统 | 日切点 | 代码依据 | 表 |
|---|---|---|---|
| 每日任务 / 活跃度宝箱 | **05:00** | `DailyPeriod.periodOf()`，窗口起点跟随周期 | `daily-task.json`、`activity-box.json` |
| 签到（含补签） | **自然日 00:00** | `SigninService.today() = Wave1Time.today()`，`monthPeriod()` 按月 | `signin.json` |

00:00~05:00 之间：玩家已经"今天签到"了，但每日任务周期还算前一天。

## 2. 现状：接缝是惰性的

`daily-task.json` 10 条任务的 cond 是 `CLEAR_STAGE / IDLE_CLAIM / SWEEP / GACHA_DRAWS / LORD_LEVEL / LINEUP_SIZE / POWER`——
**没有一条是 `SIGNIN`**。`DailyTaskService` 保留了 `SIGNIN → SigninService#signedToday` 的映射（"内容线随时可以加"），但权威表没用它。
所以当前不存在「签到了但今日任务不认」的玩家可见问题。

## 3. 内容侧建议：**每日任务不加 SIGNIN 条件**（保持现状），签到不改 05:00

理由：

1. **改签到的成本高、收益低**。签到用 `monthPeriod()` 按月存一行 + `sign_days`/`streak`/`last_day`，
   切到 05:00 要动 `SigninService` 的 today/yesterday 与跨月续连判定，还会改 `signin_record` 的 period 语义；
   而当前没有任何玩家可感知的错误。这是服务端改动，不在内容线边界内。
2. **"每日签到"本身已有专属奖励链**（7 天一轮、第 7 天大奖、补签 50 coin），
   不需要再在每日任务里发一份重复牵引。10 条任务已经覆盖战斗/挂机/扫荡/招募/养成，牵引足够。
3. **把接缝焊死**：`check-wave1-content.cjs` 新增判据，一旦有人给 `daily-task.json` 加 `cond=SIGNIN` 就立刻失败，
   迫使他先去和 MiniMax 对齐周期，而不是上线后才在 00:00~05:00 被玩家发现。

## 4. 如果将来确实需要"今日已签到"型每日任务

按以下顺序做，不要跳步：

1. MiniMax 在 `2a-wave25` 把 `SigninService.today()/yesterday()` 改为 `DailyPeriod.today()` 口径（period 仍按月，但 last_day 用 05:00 日）；
2. 补签 `makeup` 的"昨天"也同步改口径，否则 00:00~05:00 会补到错误的日期；
3. 内容线删掉 `check-wave1-content.cjs` 的 SIGNIN 禁令，再加每日任务行；
4. 跑 `DailyTaskProgressTest` + 签到的跨月/跨 05:00 用例。

## 5. 结论

本轮内容侧**不改任何表**，只加门禁锁住现状。MiniMax 的 `2a-wave25` 任务 6 可以按本建议回复「每日任务不用 SIGNIN 条件」，无需改服务端。
