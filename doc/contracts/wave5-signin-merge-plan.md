# 波 5 · 签到两套口径合并方案（只出方案，不动表）

- 分支：`2c-wave5`
- 日期：2026-11-30
- 状态：供 Claude 波 5 服务端实现参考；本波不修改 `app/**`、`serve/**`、配置表。
- 涉及实现：`SigninService`（波 1）、`SigninTemplate`（活动 3）、`DailyTaskService`（05:00 周期）。

## 1. 两套口径现状

| 维度 | 波 1 `SigninService` | 活动 3 `SigninTemplate` |
| --- | --- | --- |
| 权威表 | `signin.json`（7 行，循环轮次） | `activity-template.json` SIGNIN 行的 `params.days` |
| 「第几天」 | 本月第 N 次签到：`day=((N-1)%7)+1` | 活动窗口内第几个自然日：`start + day - 1` |
| 切天 | 自然日 00:00（`Asia/Shanghai`） | 自然日 00:00，`resetHour=0` |
| 记录周期 | `period=yyyy-MM`，`signin_record` | `activityId`，`activity_signin_record(player_id, activity_id, day)` |
| 判重 | `last_day <> 今天` 条件更新 + 月主键 | `INSERT IGNORE activity_signin_record` |
| 补签 | 只能补昨天，50 coin | 可补窗口内任意过去档位，50 coin |
| 连续签到 | `streak` 跨月续连 | 无 streak 概念 |
| 位图 | 无 | `activity_record.claimed` 只作「当日已领」兜底镜像 |
| 每日任务 | `signedSince` 读 `signin_day_record`，按 05:00 周期起点判 | 不写 `signin_day_record`，每日任务读不到 |

结论：两套不是同一套业务的两层皮，而是**两套不同的时间语义**。若都独立发奖，玩家会在活动页和签到面板各领一份，且每日任务只认其中一份。

## 2. 推荐方案：以波 1 `SigninService` 为唯一权威

### 2.1 选型理由

1. 波 1 已上线且有真实 `signin_record` / `signin_day_record` 数据；活动模板 `enabled=0`，生产侧没有需要保留的独立数据。
2. 波 1 已有 streak、跨月续连、补昨天、幂等与每日任务 `signedSince` 适配；改成活动模板口径要重写这些语义。
3. 活动页可以由适配层提供展示，不必成为第二个发奖源。

### 2.2 目标架构

```text
活动页（ActivityView）
  └─ /api/activity/describe?type=SIGNIN
       └─ ActivityService 适配分支
            └─ SigninService.state()        ← 唯一状态源

活动页领取
  └─ /api/activity/claim?type=SIGNIN
       └─ ActivityService 适配分支
            └─ SigninService.claim()        ← 唯一发奖源
                 ├─ signin_record（权威）
                 ├─ signin_day_record（逐日明细）
                 └─ 可选：镜像写 activity_signin_record（仅兼容，不参与判定）

SigninTemplate.claim() 不再独立发奖；保留类型注册用于活动列表展示与窗口校验。
```

**铁律**：`activity_signin_record` 不是第二套真相。若保留，只能由 `SigninService` 成功后同步写入，且判重仍以 `signin_record`/`signin_day_record` 为准。

## 3. 数据迁移

### 3.1 生产环境

活动模板 `enabled=0`，`activity_signin_record` 预期为空。部署前先跑一次核对：

```sql
SELECT COUNT(*) FROM activity_signin_record;
```

- 返回 0：迁移为 no-op，只需在发布说明登记。
- 返回 >0（仅可能来自灰度/测试）：按下表折叠进波 1。

### 3.2 折叠规则

对每一条 `activity_signin_record(player_id, activity_id, day)`：

| 目标字段 | 取值 |
| --- | --- |
| `signin_day_record.sign_date` | `activity.window.start` 的日期 + `(day - 1)` 天 |
| `signin_day_record.day_no` | `day` |
| `signin_day_record.makeup` | 该档领取时是否晚于目标日；无流水时按 `day > 1` 保守记为 1 |
| `signin_day_record.makeup_cost` | 补签档填 `params.days[day-1].makeupCost`，否则 0 |
| `signin_record.period` | `sign_date` 所属自然月 `yyyy-MM` |
| `signin_record.sign_days` | 该玩家该月 `makeup=0` 的明细行数（正常签到数） |
| `signin_record.streak` | 按 `sign_date` 连续段重算，跨月沿用上月最后一天 |
| `signin_record.last_day` | 该月最大 `sign_date` |

实现要求：

- 用 `INSERT IGNORE` 写 `signin_day_record`，重复键保留首次记录；
- `signin_record` 先汇总再写，不要逐条 `+1`，避免重复迁移翻倍；
- 迁移事务与发奖流水无关，不调用 `SettleService`，不产生新的 `asset_log`；
- 迁移脚本可重复执行，结果幂等。

### 3.3 奖励口径

`activity-template.json` 的 dropId 与 `signin.json` 完全一致（9901~9907），折叠不需要补发或回收。若后续活动模板配了不同 dropId，则不允许折叠，必须单独结算后再迁移。

## 4. 每日任务 05:00 周期的处理

**保留现状，不改 `signedSince` 语义。**

- 签到面板仍按自然日 00:00 显示「今天签没签」。
- 每日任务周期仍按 05:00 切（`DailyPeriod`）。
- `SigninService.signedSince(playerId, cycleStart)` 判据仍是 `signin_day_record.sign_date >= cycleStart`，不改成「今天」。

由此产生的已知行为：

- 00:00~05:00 签到：面板记为自然日 D 的签到；每日任务算进 D−1 周期。这是当前线上已经存在的口径，改动会牵动补签与跨月边界，收益低于风险。
- 活动页若复用波 1 状态，也显示自然日 D；活动窗口按 `start` 的自然日第几天算，与 05:00 无关。
- 若未来要统一到 05:00，需要新增 const `signin.cycle_hour=5`、把 `period` 从自然月改成「周期月」，并迁移历史 `signin_record`。属于独立改版，不在波 5 范围。

## 5. Claude 实现清单

1. `ActivityService` 的 SIGNIN 分支改为委托 `SigninService.state()/claim()`；窗口校验仍由 `ActivityService` 做。
2. `SigninTemplate.claim()` 停用独立发奖；`describe()` 可保留用于活动列表，但数据源改为 `SigninService.state()`。
3. 新增幂等迁移脚本（按 §3.2），发布前先跑 `COUNT(*)`。
4. 负向测试补齐：
   - 同一自然日重复领取只发一次；
   - 00:30 签到计入前一每日任务周期；
   - 补昨天只扣一次 50 coin；
   - 活动页与签到面板并行打开时状态一致；
   - `activity_signin_record` 镜像失败不影响主流程发奖。
5. 客户端活动页联调完成后，再把 `activity-template.json` 的 SIGNIN `enabled` 翻为 1；ACCUMULATE / EXCHANGE 可按各自联调进度独立翻转。

## 6. 不采用的方案

| 方案 | 不采用原因 |
| --- | --- |
| 以活动 3 模板为准，波 1 数据迁入 activity_signin_record | 活动模板无 streak / 跨月续连；每日任务要改读新表；生产数据迁移面更大 |
| 两套并存、各发各的 | 同日双份奖励；每日任务只认波 1，活动签到不计活跃，玩家认知混乱 |
| 把每日任务改到 00:00 与签到对齐 | 会改动线上每日任务周期和用户习惯，牵动活跃宝箱结算，风险高于收益 |
