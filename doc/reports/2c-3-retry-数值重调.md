# 2c-3-retry：R19 治疗系数重调（Claude 接手，权威扫描器驱动）

- 结论：**达标**。HEAL coef 统一 ×0.7 后，权威 BalanceSweepMain 六判据全 PASS；两道墙验收通过；全量 468 测试绿。
- 分支：`2c-3-value-retry`（基线 main `f003671`）→ 合入 main
- 背景：D5 集成时 2c-3 原方案打回（合并后独立复跑治疗队 70.8% > 55%，其报告的 51.3%/6 判据用的是旧版扫描器，不可采信）

## 1. 调参过程（权威扫描器驱动，每步实测）

| 迭代 | HEAL coef（相对 2c-3 原方案） | 治疗队 / 输出队综合胜率 | 摘 HEAL 对照 | 治疗贡献 | 判据 |
|---|---|---|---|---|---|
| 0（2c-3 原方案） | ×1.0 | 70.8% / 29.2% | 50.4% | +20.4pp | ❌ FAIL |
| 1 | ×0.6 | 50.0% / 50.0% | 50.4% | -0.4pp | ✅ 6/6 |
| 2（**定稿**） | **×0.7** | **50.0% / 50.0%** | 50.4% | -0.4pp | ✅ 6/6 |

- ×0.6 与 ×0.7 在确定性 seed 下结果相同（战斗胜负对治疗量不敏感区间）→ 取 ×0.7（保留治疗位存在感）；
- 保留 2c-3 的其它修复：502/506 削攻 -2000/-2500 → **-500/-600**（R19 根因）、`def_const` 20000→**6000**（减伤判据达标 10.4%）。

## 2. 最终判据（6/6 PASS）

| 判据 | 结果 |
|---|---|
| 配平后物攻可用 | ✅ |
| 配平后法攻可用 | ✅ |
| 混合队不敌纯物攻队 | ✅ |
| 防御影响胜负（1 级最低减伤 ≥10%） | ✅ 10.40% |
| 治疗队综合胜率 ≤55% | ✅ 50.0% |
| 输出队与治疗差 ≤5pp | ✅ |

**两道墙**：203 三英战吕布 / 403 官渡决战，位置未后移，AcceptanceTest 通过。
**全量**：468/468（含更新后的 BattleSpecV2Test / SkillAssemblerIntegrationTest 断言、CompatChecksumBaselineTest 18 项重生成、battle-report-v1.json 重新生成）。

## 3. 基线同步明细

| 文件 | 改动 |
|---|---|
| `shared-config/skill.json` | HEAL coef ×0.7（8 处） |
| `shared-config/buff.json` | 502/506 削攻 -500/-600（沿 2c-3） |
| `shared-config/const.json` | def_const=6000（沿 2c-3） |
| `serve/config-loader/.../BattleSpecV2Test.java` | 502/506 期望值更新 |
| `serve/game-server/.../SkillAssemblerIntegrationTest.java` | 502 断言 -2000→-500 |
| `serve/tools/.../CompatChecksumBaselineTest.java` | 18 项 checksum 重生成 |
| `doc/fixtures/battle-report-v1.json` | BattleFixtureMain 重新生成（0.20.0） |

## 4. 公网部署与修复验证（部署完成）

main `db5b0e1` 的 jar（含阵容空位修复 + 新数值）+ shared-config 已刷公网并重启（`/health`=0.20.0/sql14）。
REST 冒烟（guest playerId=16）：

| 步骤 | 结果 |
|---|---|
| 保存阵容（空位传空串 `"9"` 后全空串） | ✅ code=0，**响应与读回均已归一为 null** |
| 挑战关卡 101（修复前此处必 500） | ✅ code=0，WIN、首通奖励发放（元宝+50 银两+1300）、战斗即新数值 |

阵容空位修复闭环确认。

## 5. 移交

- 待部署：新数值 + 阵容空位修复一起刷公网（部署后模拟器复验一轮战斗节奏与墙体验）；
- MiniMax 的 2a-balance"后"对比可直接引用本报告数据（或独立复跑确认）；
- BalanceSweep 输出为 GBK 编码，跨工具读取按 GBK 解码。
