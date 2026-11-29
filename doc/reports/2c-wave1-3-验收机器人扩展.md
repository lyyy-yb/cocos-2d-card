# 2c-wave1-3 验收机器人扩展报告

日期：2026-11-29
分支：`2c-wave1`（基于 `origin/main@28162a1`）
边界：不改 `app/**`、`serve/**` 业务实现；不碰 `BalanceSweepMain`。

## 1. 交付物

| 文件 | 说明 |
|---|---|
| `lab/runners/wave1-balance/wave1-balance-runner.cjs` | 波 1 副本/塔/Boss 判据 runner |
| `lab/reports/latest/wave1-balance.json` | 判据报告（含真实引擎复跑契约） |
| `lab/runners/run-all.cjs` | 接入 wave1-balance，全套从 6 项扩为 7 项 |

## 2. 判据定义

### 静态判据（本 runner 直接校验）

- **副本**：3 种各 3 档；档间 enemyPower 倍数 3~6；体力逐档递增。
- **试炼塔**：100 层连续；指数系数 CAGR ∈ [1.095, 1.105]（实测 1.098）；每 10 层关底上浮 ≥15%；关底后一层回落但仍高于关底前一层。
- **世界 Boss**：单次伤害上限 hp/10 可配置；阶段数 2~3；阶段阈值递减。

### 真实引擎复跑判据（交 MiniMax）

runner 报告的 `realEngineCriteria` 段给出契约与命令：

- 副本：推荐战力下 3~5 回合通关；扫荡与手动结算一致；modeId 11/12/13 的 `allowEnergy=false`。
- 塔：第 1/10/50/100 层可通关、第 101 层不存在；关底回合数 ≤22；modeId=21 的 `winRule=SURVIVE_ROUNDS`。
- Boss：单次伤害 ≤ hp/10；全服伤害排名结算幂等；modeId=31 的 `winRule=DAMAGE_RANK`。

> 按 §7 分工，数值改动交 MiniMax 独立复跑；本 runner 只交付判据与静态校验，不调用 serve 业务实现。

## 3. 验收

```
node lab/runners/wave1-balance/wave1-balance-runner.cjs
→ 全部 OK（副本 9 项 + 塔 100+ 项 + Boss 9 项）

node lab/runners/run-all.cjs
→ 7/7 全部通过（新增 wave1-balance）
```

## 4. 限制

- 静态判据验证的是内容表自洽，不证明真实战斗数值平衡；
- 真实引擎复跑依赖 MiniMax 的 BattleMode 配置（modeId 11/12/13/21/31），未对齐前判据的 modeId 字段可能需回写。
