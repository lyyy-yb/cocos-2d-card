# 2c-wave1-1 副本 / 塔 / Boss 数值表与词条报告

日期：2026-11-29
分支：`2c-wave1`（基于 `origin/main@28162a1`）
边界：不改 `app/**`、`serve/**` 业务实现；数值终态保持 main（def_const=6000、HEAL ×0.7、502=-500、506=-600）。

## 1. 交付物

| 文件 | 内容 |
|---|---|
| `shared-config/dungeon.json` | 日常副本 9 行（经验/金币/装备 × 3 档），modeId 11/12/13 |
| `shared-config/tower.json` | 试炼塔 100 层，modeId 21，指数成长 + 每 10 层关底上浮 |
| `shared-config/world-boss.json` | 世界 Boss 3 个，modeId 31，周 3 次 + 全服伤害排名 |
| `shared-config/term-wave1.json` | 124 条扩展词条（18001~18019 副本、18101~18200 塔层、18301~18313 Boss） |
| `shared-config/drop.json` | 179 行（原 43 + 136 新 drop），已走 Excel → ExportMain 正规导表 |
| `config-excel/drop.xlsx` | 源表同步追加 136 行 |
| `doc/contracts/schema-change-wave1-content.md` | E4 schema change 提单（待 MiniMax 评审） |
| `lab/runners/check-wave1-content.cjs` | 内容表校验（term/drop/modeId/数值单调性） |

## 2. 数值设计

### 副本（3 种 × 3 档）

| 类型 | modeId | 解锁等级 | 体力 | 每日次数 | enemyPower（初/中/高） |
|---|---|---|---|---|---|
| 经验 EXP | 11 | 5/20/35 | 6/9/12 | 3 | 90k / 420k / 1.5M |
| 金币 COIN | 12 | 5/20/35 | 6/9/12 | 3 | 100k / 460k / 1.65M |
| 装备 EQUIP | 13 | 10/25/40 | 10/12/15 | 2 | 260k / 780k / 2.4M |

三档 enemyPower 约 ×4.5 递增，与 1~40 级武将成长曲线（growth.k_*）同量级。

### 试炼塔 100 层

- 第 1 层 120k → 第 100 层 1.776G，指数系数 ≈1.098（每 8 层翻倍）；
- 每 10 层关底上浮 25%、每 20 层上浮 45%，关底后一层回落但高于关底前一层（校验器已覆盖）；
- enemyRoles 从 2 人逐步扩到 10 人，40 层后引入神魔卡（90001~90003）。

### 世界 Boss

| Boss | 等级 | HP | ATK | 开放日 | 阶段 buff |
|---|---|---|---|---|---|
| 赤兔魔将 | 30 | 120M | 80k | 一/三/五 | 50% 506、20% 505 |
| 宛城怨魂 | 50 | 900M | 240k | 二/四/六 | 60% 512、25% 506 |
| 虎牢战神 | 70 | 6.5G | 720k | 一/四/七 | 70% 512、40% 506、15% 505 |

## 3. E4 跨线依赖（待 MiniMax）

三张新表需 MiniMax 在 2a-wave1 侧：
1. ConfigLoader 加载 dungeon/tower/worldBoss；
2. ConfigValidator 增加对应校验；
3. **把 `term-wave1.json` 合并进主 `term.json`**（当前放独立表避开 orphanTerms，主表测试全绿）；
4. BattleMode 配置对齐 modeId 11/12/13/21/31（契约见 E4 提单），若编号不同回写提单，内容侧改表。

## 4. 验收

```
node lab/runners/check-wave1-content.cjs
→ [波1内容][OK] 副本 9 / 塔 100 / Boss 3，term/drop/modeId 与数值单调性全部通过

node lab/runners/check-term-coverage.cjs
→ [词条覆盖][OK] 336 条，配置/fixtures 全部 termId 可解析

mvn -q test -pl config-loader -am
→ exit=0（主 term 表未被污染，无孤儿）

node lab/runners/run-all.cjs
→ 6/6 全部通过
```

## 5. 限制

- 三张新表为内容侧交付，**未接入 ConfigLoader**（属 serve 业务实现，边界禁止本线修改）；
- 词条暂放独立表，客户端在读新表时需同步加载 `term-wave1.json`，由集成阶段处理；
- enemyPower 为内容侧估值，需 MiniMax 用真实 BattleMode 跑 BalanceSweep 复验（波 1-3 判据扩展由本线提供）。
