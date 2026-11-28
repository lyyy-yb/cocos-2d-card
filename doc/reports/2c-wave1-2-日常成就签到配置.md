# 2c-wave1-2 每日任务 / 活跃度 / 成就 / 签到 / 七日配置报告

日期：2026-11-29
分支：`2c-wave1`（基于 `origin/main@28162a1`）
边界：不改 `app/**`、`serve/**` 业务实现；不碰数值终态。

## 1. 交付物

| 文件 | 行数 | 说明 |
|---|---|---|
| `shared-config/daily-task.json` | 10 | 每日任务，05:00 重置，cond 复用 TaskDef.CONDS |
| `shared-config/activity-box.json` | 5 | 活跃度宝箱（20/40/60/90/120） |
| `shared-config/achievement.json` | 20 | 成就，5 类（GROWTH/STAGE/GACHA/BATTLE/IDLE），永久记录 |
| `shared-config/signin.json` | 7 | 每日签到 7 天一轮，第 7 天大奖，补签 50 coin |
| `shared-config/seven-day.json` | 7 | 七日目标（新手），按天解锁 |
| `shared-config/term-wave1.json` | +76 条 | 扩展词条 18401~18497（累计 200 条） |
| `shared-config/drop.json` | +49 行 | 新 drop 9601~9917（累计 228 行），走 Excel → ExportMain 正规导表 |
| `config-excel/drop.xlsx` | +49 行 | 源表同步 |
| `lab/runners/check-wave1-content.cjs` | — | 扩展校验覆盖波 1-2 五张表 |

## 2. 设计要点

- **cond 复用现状类口径**：全部 `cond` 取自 `TaskDef.CONDS`（CLEAR_STAGE / LORD_LEVEL / POWER / GACHA_DRAWS / LINEUP_SIZE / IDLE_CLAIM / SWEEP），不需要业务埋点，服务端复用现有 task 骨架即可结算。
- **活跃度闭环**：10 条任务满活跃度 120，宝箱 5 档阈值 20/40/60/90/120，恰好覆盖「做 2 条 / 4 条 / 6 条 / 8 条 / 全做」五个节点。
- **成就分层**：等级 5/10/20、战力 1e5/1e6/2.5e6/5e6、关卡 101/203/303/403、抽卡 1/10/50、阵容 3/6、挂机 1/10/50，覆盖成长全过程。
- **签到/七日分离**：签到按自然日循环（含补签），七日目标按建号后第 N 天解锁且不补发，两者不共用进度。
- **词条隔离**：沿用波 1-1 的 E4 策略，新词条放 `term-wave1.json` 独立表；主 `term.json` 保持 212 条不动，`config-loader` 测试无孤儿。

## 3. E4 跨线依赖（待 MiniMax）

五张新表需 MiniMax 在 2a-wave1 侧：
1. ConfigLoader 加载 dailyTask/activityBox/achievement/signin/sevenDay；
2. ConfigValidator 增加 cond/category/阈值校验；
3. 合并 `term-wave1.json`（现 200 条，id 18001~18497）进主 `term.json`；
4. 确认 `daily-task.json` 的「每日累计」语义与 task 骨架的「终身累计」不冲突——若服务端 cond 统计是终身累计，需新增「日重置计数」口径（这是服务端实现，属 MiniMax 边界）。

## 4. 验收

```
node lab/runners/check-wave1-content.cjs
→ [波1内容][OK] 副本 9 / 塔 100 / Boss 3 / 日常 10 / 宝箱 5 / 成就 20 / 签到 7 / 七日 7，term/drop/modeId 与数值单调性全部通过

node lab/runners/check-term-coverage.cjs
→ [词条覆盖][OK] 412 条（212 主 + 200 扩展），全部 termId 可解析

mvn -q test -pl config-loader -am
→ exit=0

node lab/runners/run-all.cjs
→ 6/6 全部通过
```

## 5. 限制

- 五张新表未接入 ConfigLoader（属 serve 业务实现，边界禁止本线修改）；
- 「每日累计」cond 口径需 MiniMax 确认实现，当前表结构按理想口径设计；
- drop 奖励为内容侧估值，需集成阶段用真实经济模型复验。
