# 波 5b · 签到合并配套表 + Spine 全量复验 + 阶段 3 内容规划

- 分支：`2c-wave5b`
- 日期：2026-11-30
- 任务书：计划 v2.1 §7「给 WorkBuddy（波 5b）」第 2、3、4 项

## 1. 签到合并配套表（第 3 项）

按 `doc/contracts/wave5-signin-merge-plan.md`（波 5 方案：SigninService 唯一权威 + ActivityService 适配分支），配套表已出，`enabled` 保持 0，等 Claude 适配分支落地后翻 1。

### 1.1 activity-template.json SIGNIN params 调整

新增 6 个声明字段 + 5 个文案词条引用：

| 字段 | 值 | 语义 |
| --- | --- | --- |
| `authority` | `SIGNIN_SERVICE` | 唯一发奖/状态源是波 1 SigninService |
| `mirrorRecord` | `activity_signin_record` | 镜像表只作兼容，不参与判定（方案 §2.2 铁律） |
| `cycleDays` | 7 | 与 SigninService「本月第 N 次 `((N-1)%7)+1`」同口径，不是窗口自然日 |
| `makeupTipTerm` | 18970 | 补签可领昨日奖励 |
| `signedTipTerm` | 18971 | 今日已签到 |
| `makeupSuccessTerm` | 18972 | 补签成功 |
| `cycleTipTerm` | 18973 | 签到7天一轮循环 |
| `syncTipTerm` | 18974 | 奖励与签到面板同步 |

保留字段：`source=signin.json`、`makeupCostKey=coin`、`resetHour=0`（自然日，方案 §4 明确不改 05:00）、`days[7]`（dropId 9901~9907 与 signin.json 完全一致，runner 已断言）。

### 1.2 词条落表

- `term.json` 820 → 825（18970~18974，type=TASK_DESC，均 ≤16 字符合 `TermDef.TASK_DESC_MAX_CHARS`）；
- 走正规链路：`wave5b-signin-terms.py` 写 term.xlsx → `ExportMain term` 导回；
- `version.json` term 行数登记同步 825；
- 新增 `wave5b-term-refs.json` 引用台账（服务端不加载），`noOrphanTerms` 不误报。

### 1.3 窗口说明

31 天窗口 + 7 天循环的「第 8 天起只能补签」问题维持波 5 结论：**待产品拍板**（缩小窗口或延长循环），本波只把循环语义显式化为 `cycleDays=7`，不替产品做决定。

## 2. Spine 四肢 30 将全量（第 2 项）

波 5 合并态已包含全量 34 将（先行 5 将 + 三批 25/29 将），本波做**合并态全量复验**：

| 批次 | 将数 | 件数 | 良品率 | 耗时 |
| --- | --- | --- | --- | --- |
| 5-lead（10001/10002/10004/10007/10011） | 5 | 60/60 | 100% | 13.2s |
| batch1（10011~10020） | 10 | 120/120 | 100% | 25.5s |
| batch2（10021~10030） | 10 | 120/120 | 100% | 25.7s |
| batch3（10031~10040） | 10 | 120/120 | 100% | 25.2s |

合并态官方 Spine 3.8 解析器复验（`verify-limb-spine.cjs`，日志 `doc/reports/spine-limb-verify-wave5b.txt`）：

- **34/34 全过**，每将 12 槽（基础 4 + 四肢 8）、7 动作（idle/attack/skill/hit/die/cast-win/enter）、region 全命中；
- 版本提示 `3.8.75 is deprecated` 与既有管线一致，非阻断。

结论：四肢分层量产路线在合并态无回归；任务书「推剩余 25 将」在波 5 已实际完成，本波以复验证据收口，无需重新量产。

## 3. 阶段 3 内容规划（第 4 项）

规划文档：`doc/contracts/wave5b-stage3-content-plan.md`（评审稿，不落表）。要点：

1. **主线 11~15 章**：chapter id 11~15（12011~12015）、stage 1101~1503（13046~13060）、首通/普掉 5301~5704、扫荡 9046~9060、剧情词条 15023~15037（预留到 15052）；墙位建议 ch12-3 与 ch15-3，需服务端扩 `wall-index` 枚举（归波 6）。
2. **数值评审点**：ch10 墙位怪已到 106 级（=card.max_level），推荐「维持 106 级抬阵容与战力」，若随第二批卡上调等级上限需同步复核 1003 定稿与四墙验收。
3. **第二批 30 卡**：role 10041~10070、person 541~570、卡名词条 10041~10070（已核实未占用）、技能 ACTIVE 对 **20401~20460**（2 技能/卡；203xx 段仅剩 39 个装不下 60 个）、被动复用 201xx 池（如需新被动启用 20501~20530）、碎片 `shard.card10041~10070`。
4. **阵容分布建议**：5 星 6 / 4 星 10 / 3 星 14；职业 WARRIOR 9 / GUARD 6 / STRATEGIST 8 / SUPPORT 7，补首批偏斜。

## 4. 门禁结果

| 门禁 | 结果 |
| --- | --- |
| `lab run-all` | 18/18（check-chat-content 23 → 30 项） |
| `SettleServiceIntegrationTest` | 9/9（词库真词 + 插空格 + ASCII 词） |
| `AcceptanceTest` wall 0/1/2/3 | 各 2/2，隔离库 `sanguo_w5b` |
| Spine 官方解析器复验 | 34/34，12 槽 / 7 动作全命中 |
| `ExportMain` term 导回 | 通过，仅存量 skill 21001 警告（波前已有） |

环境注：新工作树各执行一次 `protocol/` 与 `verify/` 的 `npm ci`（依赖不进提交）；wall3 首次随批跑被超时截断，单独复跑通过，非测试问题。
