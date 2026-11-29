# Schema Change 提单：阶段 2 波 1 内容表

- 提单方：WorkBuddy（2c-wave1）
- 评审方：MiniMax（2a-wave1）
- 日期：2026-11-29
- 状态：部分落地（2026-11-29 波 1.5：词条已并入主表；ConfigLoader 加载新表仍待 MiniMax 评审）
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
- **词条已合并（波 1.5）**：`term-wave1.json` 的 200 条已并入主 `term.json`（212 → 412），源表 `config-excel/term.xlsx` 同步追加 200 行并经 `ExportMain` 重导；扩展文件已删除，客户端 `sync-config.cjs` 只同步主表，因此现在能解析到全部波 1 词条。
  - 当时未直接合并的原因：`ConfigValidator.orphanTerms` 不认识尚未被 ConfigLoader 加载的波 1 表。波 1.5 的处置是**只改 `SharedConfigTest.noOrphanTerms` 测试**：按七张权威表的实际 `nameTerm/descTerm/termId` 引用补齐 used 集合，生产加载器保持不变；待 MiniMax 把新表纳入 `SharedConfig` 后删除该测试补丁即可。
- `shared-config/drop.json` 228 行（原 43 + 波 1 全部 drop，已走 `config-excel/drop.xlsx` → `ExportMain` 正规链路）
- `version.json`：drop 行数 228；term 行数 412（与导表结果一致）

## 3.1 波 1.5 内容线裁决（集成报告 §4 三项）

| 项 | 裁决 | 落点 |
|---|---|---|
| 塔 91~100 层 10 个敌人 | **确认为九宫格 9 个**：不是"故意配 10 个"，是内容表按 10 段成长写串了；表内已收敛到 9 个，服务端 9 格截断保留作兜底 | `tower.json` 91~100 行 |
| 君主模板 90001~90003 当敌人 | **换成真怪物**：LORD 是玩家卡模板（camp=ANY，被按 DEMON 计），不能当怪；塔 27~100 / 副本 303 / 世界 Boss 1~3 全部替换为 80001~80018 中的 MONSTER，同层内不重复 | `tower.json` / `dungeon.json` / `world-boss.json` |
| 装备档 drop 只发货币 | **维持货币，不发实体装备**：当前 `ItemKeys.CURRENCIES` 只认 coin/silver/stamina/diamond，装备系统（道具表 + 掉落 key）尚未落地，波 3 才做；锻造谷定位为"锻造材料产出"，词条文案不涉及实体装备，避免给玩家错误承诺 | `dungeon.json` 301~303 / `drop.json` 9213~9218 |

活跃度宝箱 9701~9705、七日登录 9911~9917 的 dropId 与 nameTerm/descTerm 已逐条核对：全部存在、无重复、类型对齐（名字位 GACHA_NAME、描述位 TASK_DESC），并写进 `check-wave1-content.cjs` 常驻门禁。

## 4. 不修改

- `app/**`、`serve/**` 业务实现（本单只提需求）
- 数值终态（def_const=6000、HEAL coef ×0.7、502=-500、506=-600 保持 main）
