# 波 3c 内容收口：墙位回正与商业化权益表

- 分支：`2c-wave3c`（基于 main `2f5f2e0`）
- 依据：`docs/阶段1收尾与阶段2整体计划.md` v1.7 §7 给 WorkBuddy 的波 3c 任务书、`doc/reports/phase2-midterm-audit.md` §4
- 任务书 7 条：P0×2 + P1×4 + P2×1，全部处理完毕（详见下文逐条对照）

---

## 1. 【P0】墙位回正 203 / 403 / 703 / 1003 ✅

用户 2026-11-29 拍板，不再讨论。契约修正见 `doc/contracts/wave3b-mainline-walls.md`（v2 全文重写，含 v1 误读根因）。

### a. wall 列进 Excel

- `stage.json` 全部 30 行显式 `wall` 布尔：203/403/703/1003 = true，其余 = false
- `GenExcelMain` 重生成 `config-excel/stage.xlsx`（wall 列为布尔类型）→ `ExportMain` 导表回写，往返逐行一致
- 验收启动日志打出 `配置显式声明（wall:true）`（AcceptanceTest.wallSource，见 §4 日志证据）

### b. 703 恢复 Boss 关 + 1003 尖峰

| 墙 | 构成 | 等级 | 现算战力 |
|---|---|---|---|
| 703 | 80009×3（物防 40000 盾墙）+ 80010×2（法伤）+ 80008（重物攻） | **76**（702=67 → +9，403 口径） | 6,439,189 |
| 1003 | 80009×3 + 80008 + 80010×2（403 同构满编 Boss） | **100** | 8,225,374 |

- 603 / 803 回归普通章末（`wall:false`），怪物构成不动。
- **偏差记录**：任务书建议 1003 做 105~107 级（97+9=106），但 `GrowthCurve.checkLevel` 硬上限 = `const.card.max_level=100`（卡牌养成同用），怪物 106 级会直接抛"等级越界"。提上限牵动卡牌升级/经验曲线/一批测试，属数值定稿（Claude 线），本轮不动；1003 用 100 级满编 Boss 承担尖峰，**已由验收实测证明卡得住**（见下）。若波 4 提 `card.max_level`，只需同步改 1003 的 6 个 level 值。

### c. 验收机器人自验（AcceptanceTest，判据未动）

`-Dgame.acceptance.wall-index` 语义为 **0 起**（`walls=[203,403,703,1003]`）：任务书写的 "=3（703）/=4（1003）" 是 1 起口径，换算后为 **2 / 3**；=4 会按设计断言"越界"拒绝。三次运行全部粘贴在 `serve/game-server/target/acceptance-{403,703,1003}.txt`：

| 运行 | wall-index | 墙 | 首战 | 过墙 | 结果 |
|---|---|---|---|---|---|
| acceptance-403.txt | 默认 1 | 403 | 0/6 赢 | 输 1~2 次即过（1.0~3.4 天） | **全部通过** |
| acceptance-703.txt | 2 | 703 | **0/6 赢** | 输 31~38 次，78~80 级过关（8.0~10.1 天） | **全部通过** |
| acceptance-1003.txt | 3 | 1003 | **0/6 赢** | 输 6~21 次，91~95 级过关（9.5~12.4 天） | **全部通过** |

- 703 首次构成（含 80018）实测 4/6 首战即赢，判墙不够硬后收紧为 403 同构满配（80009×3+80010×2+80008），复测 0/6 赢、输 30+ 次过关——"先卡住再能过"成立，未放宽任何判据。
- **403 已知翻面问题**（非本包引入）：首跑曾出现 2/6 首战赢判红，重跑全绿。这就是 MiniMax 波 3b 报告与中期验收都点名的"阈值过紧 + 1/3 翻面概率"，加固（RUNS 12 + 比例判据）在 Claude 波 3c 任务书第 4 条，本包按边界未动 AcceptanceTest。

### d. 附带修复：主线兼容模式必炸的怪物技能（main 既有缺陷）

自验时暴露：怪物技能 **21003（SWAP_POS）/ 21004（PUSH_BAR）/ 21005（ALTERNATE）** 在主线战斗兼容模式下会抛 `IllegalArgumentException`（`SkillExecutor.applyAlternateEffect`："兼容模式没有替补位"）。引用范围：

- 80015（技能含 21005）：`stage.json` 801/802/901/902/903/1001/1002 + tower + dungeon —— **任何打到这些关/塔层/副本的战斗，只要 80015 血量降到 30% 以下就必炸**
- 80014（技能含 21004/21003）：tower + dungeon

内容侧修复（`role.json`，boss 池与技能表不动）：
- 80014：`[21001,21002,21004,21003]` → `[21001,21002,21025,21016]`（受击反伤 + 单体物伤，GUARD 口径）
- 80015：`[21005,21006,21015,21016]` → `[21018,21006,21015,21016]`（暴击追伤被动，WARRIOR 口径）

三个位移/替补技能本身保留在 skill.json（其它战斗模式可用），仅从怪物卡上摘除。修复后 703/1003 两轮完整验收（每轮 6 号 × 全 30 关）零异常。

## 2. 【P0】commercial-benefit.json 迁权威表 ✅

- 新增 `shared-config/commercial-benefit.json`：7 行，字段与 `CommercialBenefitDef` 一一对应，**dropId 全部填实**（引用 drop.json 现有行）：

| 权益 | refId/tier | dropId | 内容 |
|---|---|---|---|
| FIRST_RECHARGE | 1 | 9942 | 钻石 50 |
| MONTH_CARD_DAILY | 5 | 9941 | 银两 5000 |
| FUND_TIER | tier 1/2/3（10/20/30 级） | 9911 | 银两 5000 + 元宝 50 |
| VIP_BENEFIT | refId 7，needVipLevel 1 | 9943 | 钻石 150 + 银两 30000 |
| GIFT_CLAIM | refId 11，2026-12-01 → 12-08 | 9912 | 银两 10000 + 元宝 100 |

- 取值口径与服务端测试夹具 `commercial-benefit-test.json` 一致（夹具的 2020~2099 窗口是测试用，权威表用 provisional 的真实第 1 期窗口）。
- **加载证据**：AcceptanceTest Spring 上下文（`game.config-dir=../../shared-config`）启动日志：
  `商业化领取权益表加载完成 source=shared-config rows=7`
- 服务端 jar 内 provisional 改 fail-fast 归 Claude（任务书明确"你只管表"），本轮未动。

## 3. 【P1】四项

1. **equip-rollout 对齐** ✅：main 上已对齐——`equip-rollout.json` status=`ENABLE_EQUIP_DROPS`，`drop.json` 9213~9218 含 `equip.*` 且逐行等于草案（`check-wave2b-content` ENABLED 判据绿）。无需改动。
2. **activity-template 参数** ✅：main 上三模板（SIGNIN 7 天/ACCUMULATE 4 档/EXCHANGE 3 档）参数已填实，`enabled` 保持 0（`check-wave3b-content` 绿）。无需改动。
3. **CommercialDef 纳入 descTerm** ✅：`serve/game-server/src/main/java/com/game/wave2/commercial/CommercialDef.java` record 增加 `int descTerm`（任务书原文写"config-loader 加字段"，实际该 record 在 game-server/wave2 包，按实际位置落改；`@JsonIgnoreProperties` 保留，此前 descTerm 被静默丢弃，现在是正式解析字段）。词条 18801~18810 波 3b 已出，无需新增。编译 + 62 项商业化/活动测试全绿。
4. **check-walls.cjs** ✅：新增 `lab/runners/check-walls.cjs`（纯结构：wall=true 集合 == {203,403,703,1003}；30 行字段显式布尔；**解析 stage.xlsx 中央目录**核 wall 列存在且逐行与 json 一致；每道墙=章末关），接入 `run-all`。

## 4. 【P2】check-wave1-content 确认 ✅

该 runner 无 stage/chapter 断言（30/10 检查在 `check-wave3b-mainline`，本轮已随墙位更新），无需改动。

## 5. 验证汇总

| 门禁/测试 | 结果 |
|---|---|
| `run-all.cjs` | **15/15 全绿**（新增 check-walls 后） |
| `check-walls.cjs` | 13 项检查全绿 |
| `check-wave3b-mainline.cjs` | 墙位口径全绿（新 703/1003 判据） |
| `check-term-coverage.cjs` | 748 条全部可解析 |
| `ExportMain`（stage/role 重导） | 校验通过，无新增 ERROR |
| `mvn -pl config-loader test` | 通过（exit=0） |
| `Commercial*/Activity*` 集成测试 | 62/62 通过 |
| AcceptanceTest 403/703/1003 | 三道墙全部"先卡住再能过" |

## 6. 交接项（给 Claude / 集成方）

1. **provisional fail-fast**（任务书 P2-5）：`commercial-benefit.json` 权威表已就位，jar 内 `wave3/commercial-benefit.json` 可按计划改 fail-fast。
2. **AcceptanceTest 加固**（任务书 P1-4）：RUNS 12 + 比例判据，压掉 403 的 1/3 翻面；本轮三次验收文本在 `serve/game-server/target/acceptance-*.txt` 可直接对照。
3. **怪物技能面收口**：21003/21004/21005 摘除后，若后续战斗模式需要"换位/替补"机制，怪物卡再挂回时需同步开 `mode.allowAlternate` 一类开关；REVIVE/SHIELD/ENERGY 引擎原生支持，未动。
4. **1003 尖峰遗留**：若设计确要 106 级怪，波 4 提 `card.max_level`（数值定稿）后改 1003 六个 level 即可，契约已写明。
5. 公网部署刷本分支合入后的 main 时，`/health` 应显示 terms=748（行数无变化，stage 结构变更是字段级）。
