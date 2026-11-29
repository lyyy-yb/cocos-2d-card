# Schema Change 提单：阶段 2 波 1 内容表

- 提单方：WorkBuddy（2c-wave1）
- 评审方：MiniMax（2a-wave1）
- 日期：2026-11-29
- 状态：待评审
- 依据：计划 §2.5 E4「schema change 流程」——禁止在导表工具里悄悄改表结构，必须评审 config-loader 实现。

## 1. 新增表（3 张）

| 表 | 文件 | 行数 | 主键 | 说明 |
|---|---|---|---|---|
| dungeon | `shared-config/dungeon.json` | 9 | id | 日常副本 3 种 × 3 档（经验/金币/装备） |
| tower | `shared-config/tower.json` | 100 | id | 试炼塔 100 层，指数成长 + 每 10 层关底上浮 |
| worldBoss | `shared-config/world-boss.json` | 3 | id | 世界 Boss，周 3 次，全服伤害排名 |

## 2. 需要 MiniMax 侧支持

1. **ConfigLoader 加载新表**：`SharedConfig` 增 `dungeons/towers/worldBosses` 三个 Map（或 List），按 id 升序，与现有表一致。
2. **ConfigValidator 校验**：
   - `dungeon.type ∈ {EXP, COIN, EQUIP}`；`modeId` 与 BattleMode 配置匹配；`stamina>0`；`dropId/firstDropId` 必须在 drop.json 存在。
   - `tower` 100 层连续无断号；`enemyPower` 严格递增（允许每 10 层关底回落但须高于前一层）；`dropId` 存在。
   - `worldBoss.openDays ⊆ [1..7]`；`weeklyAttempts=3`；`rankDropIds/participateDropId` 存在；`bossPhases[].buffId` 存在。
3. **orphanTerms 扩展**：把三张新表的 `nameTerm/descTerm` 计入已用词条，否则 124 条新词条会被判孤立。
4. **BattleMode 对齐（modeId 契约）**：

| modeId | 玩法 | winRule | allowEnergy | allowAlternate | maxRounds |
|---|---|---|---|---|---|
| 11 | 经验副本 | ANNIHILATE | false | false | 20/25 |
| 12 | 金币副本 | ANNIHILATE | false | false | 20/25 |
| 13 | 装备副本 | ANNIHILATE | false | false | 25/30 |
| 21 | 试炼塔 | SURVIVE_ROUNDS | false | false | 20/22/25 |
| 31 | 世界 Boss | DAMAGE_RANK | true | true | 30 |

> 数值表中的 `modeId` 为内容侧契约编号，MiniMax 的 BattleMode 配置若用不同编号，请在评审时回写本单，内容侧按最终编号改表。

## 3. 内容侧已交付

- `shared-config/dungeon.json`（9 行）、`tower.json`（100 行）、`world-boss.json`（3 行）
- `config-excel/` 对应源表待补（当前 3 张新表仅 JSON 落盘，Excel 源表按评审后补）
- **`shared-config/term-wave1.json` 124 条独立扩展词条**（主 `term.json` 保持 212 条不动）
  - 原因：`ConfigValidator.orphanTerms` 会把没有配置表引用的新词条判为孤立；三张新表尚未被 ConfigLoader 加载，直接并入主表会让 `config-loader` 测试失败。
  - MiniMax 加载新表时，把 `term-wave1.json` 的 rows 合并进主 `term.json`（id 18001~18313 无冲突），届时孤儿校验自然通过。
- `shared-config/drop.json` 179 行（原 43 + 136 新 drop，已走 `config-excel/drop.xlsx` → `ExportMain` 正规链路）
- `version.json`：drop 行数声明同步为 179；term 保持 212（扩展表暂不进版本门禁）

## 4. 不修改

- `app/**`、`serve/**` 业务实现（本单只提需求）
- 数值终态（def_const=6000、HEAL coef ×0.7、502=-500、506=-600 保持 main）
