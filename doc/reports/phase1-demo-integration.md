# D5 集成报告（2a + 2c 两线，含数值打回）

- 结论：**2a（MiniMax 部署复核+阵容修复）与 2c-2（WorkBuddy 真实录制 fixtures）合入通过；2c-3 数值修复打回**（权威扫描器下 R19 判据未过）。`integration/phase1-demo` 门禁全绿。
- 日期：2026-11-28
- 集成提交：`495236f`（2a）→ `23824f2`（2c 全量）→ `6acc63d`（数值剥离，R19 未过）→ 本报告

## 1. 合入内容

| 线 | 提交 | 内容 |
|---|---|---|
| `2a-serve-fix` | MiniMax（Claude 代提交） | ① 部署复核归档（sha256 逐字节、Flyway、探针、备份、资源）② **阵容空位空串修复**：写/读双边界 normalizeSlots + LineupService 纵深防御 +46 行集成测试 |
| `2c-lab-v2` | WorkBuddy（Claude 代提交） | ① **2c-2 真实录制 fixtures**（54 调用录制、真实战报 checksum 复算一致、词条 26/26 对齐、LAB_FIXTURE_SOURCE=real 双数据源）② 2c-3 数值修复（**打回，见 §3**） |

## 2. 门禁（剥离数值后终态）

| 门禁 | 结果 |
|---|---|
| 服务端全量 | **468/468**（466 + 2a 新增 2） |
| 客户端 vitest | 58 passed / 6 skipped |
| lab run-all | 6/6（checksum 10/10 含两套 v2 + 真实录制双源） |
| 契约快照 | 21/21 |
| 资产校验 | 7/7（AI 图在包） |

## 3. 数值打回（2c-3）——本轮集成的实质性裁决

**事实**：合并后用 1f-3 权威版 BalanceSweepMain 独立复跑，R19 判据 **FAIL**——治疗队综合胜率 **70.8%**（阈值 ≤55%）、输出队 29.2%、摘 HEAL 对照 50.4%（治疗贡献 +20.4pp）。与 2c-3 报告"51.3%、6 判据全 PASS"不符。

**原因**：2c 分支的 `BalanceSweepMain` 是 aed78b3 旧版（只有 4 节 3 判据，跑不出治疗对比段）——2c-3 的"6 判据 PASS"口径无法在仓库现状复现，不可采信。

**裁决**（按 E3 规则"不通过就打回"）：
1. `const/buff/skill.json` + checksum 基线（3 个测试文件）+ checksum-runner + `doc/fixtures/battle-report-v1.json` 的改动**剥离**，留在 `2c-lab-v2`（`b6ae902`）继续迭代；
2. `def_const 20000→6000` 方向正确（减伤判据达标 10.4%），与 R19 治疗侧修复一起调完再交；
3. **打回要求**（给 WorkBuddy）：用 **main 的 BalanceSweepMain**（1f-3 权威版，7 节 6 判据）跑判据；治疗队综合胜率 ≤55%、输出队不低于治疗差 ≤5pp、墙位 203/403 不后移；达标后从 2c-lab-v2 再提合并。

## 4. 遗留与移交

1. 阵容空位修复**未部署**公网（留给下次 main 刷新，与数值终态一起上）；
2. 2a-balance 的"后"对比随数值终态一并补；
3. WorkBuddy 迭代期间不得改 `serve/tools`（BalanceSweepMain 是 MiniMax 的权威判据工具，扩判据走 E3 双方评审）。
