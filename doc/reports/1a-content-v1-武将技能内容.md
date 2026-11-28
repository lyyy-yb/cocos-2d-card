# 1a-content-v1：阶段 1 武将与技能内容 v1

- 日期：2026-11-28
- 分支：`1a-content-v1`（基于最新本地 `main` `fdb8d2b`）
- 边界：只改 `shared-config/**`、`config-excel/**`、`serve/config-pipeline/**` 及其测试、`doc/assets/content-asset-contract.json`、本报告；未改客户端逻辑、未处理图片、未改数值表之外的玩法代码。

## 1. 结论

阶段 1 内容 v1 已完成并可复现：32 个武将 ID 与 79 个技能 ID 冻结，13 张内容表全部具备 Excel 源；技能能量消耗由隐式默认值改为显式配置，成长/星级/突破/能量/行动条口径以常量形式进入配置；`configVersion` 升至 `0.20.0`。全量测试 453 项、导表测试 14 项、checksum 正向 9/9 与负向 5/5、两道墙验收机器人均通过。**不阻塞联调。**

## 2. 改动清单

### 2.1 内容资产契约（冻结）

`doc/assets/content-asset-contract.json`：`status` 由 `provisional` 改为 `frozen`，`source=1a-content-v1@shared-config`，`configVersion=0.20.0`，写入 ID 只追加不改的规则。保留 32 个 roleId、79 个 skillId、7 类图片槽位（role icon/card/battle/spine/atlas，skill icon/effect）与 fallback 定义。资产线生成器的「非 provisional 即跳过」规则保证冻结契约不会被临时契约覆盖。

### 2.2 配置表（`shared-config/**`）

| 文件 | 改动 |
|---|---|
| `skill.json` | 79/79 行新增显式 `energyCost: 0`；除此之外与旧表语义完全一致（已用 JSON 逐行对比验证）。 |
| `const.json` | 55 → 61 行，新增 `card.max_star=5`、`card.max_breakthrough=5`、`growth.star_attr_pct=1200`、`growth.breakthrough_attr_pct=800`、`battle.energy_start=0`、`battle.action_bar_start=0`；原有 55 项逐项未变。 |
| `version.json` | `version` 20→21，`configVersion` 0.19.0→0.20.0，`clientVersion` 0.15.0→0.16.0，`const.rows` 55→61；`version-baseline.json` 按发布纪律未推进。 |

### 2.3 Excel 源表（`config-excel/**`）

新增 11 张源表：`role.xlsx`、`skill.xlsx`、`buff.xlsx`、`camp.xlsx`、`const.xlsx`、`chapter.xlsx`、`stage.xlsx`、`drop.xlsx`、`gacha.xlsx`、`task.xlsx`、`guide.xlsx`。`person.xlsx`/`term.xlsx` 原有内容未变，已恢复为 HEAD 字节。

### 2.4 导表工具（`serve/config-pipeline/**`）

| 文件 | 作用 |
|---|---|
| `ContentV1Main.java`（新增） | 从现有配置一次性生成全部 13 张 Excel 源；只写 Excel，不写 JSON；幂等补 `energyCost` 与 6 个常量。 |
| `ExportMain.java` | 放行已评审的 `skill.energyCost` 新列；导表时保留「原本没有该字段」的行不补 `null`；保留每行原有字段顺序。 |
| `ExcelReader.java` | 支持 JSON 数组单元格（此前只还原对象，导致 `role.skills` 导表炸在 staging 校验）。 |
| `JsonTables.java` / `JsonTableWriter.java` | 逐行记录紧凑/展开排版，避免混合排版的表被整表重写。 |
| `ContentV1Test.java`（新增） | 7 项：源表齐全、工具重建、`energyCost` 显式为 0、常量齐全、武将字段完整、契约 ID 一致、未评审新列必须被拒。 |

复现命令（均在 `E:/youxiworkspace/game/serve`）：

```bash
mvn -q -pl config-pipeline exec:java -Dexec.mainClass=com.game.pipeline.ContentV1Main -Dexec.args=E:/youxiworkspace/game/shared-config E:/youxiworkspace/game/config-excel
mvn -q -pl config-pipeline exec:java -Dexec.mainClass=com.game.pipeline.ExportMain -Dexec.args=E:/youxiworkspace/game/config-excel E:/youxiworkspace/game/shared-config skill const
mvn -q test -pl config-pipeline -am
```

> 第二次命令只导 `skill`、`const`：其余 11 张表本次无内容变化，不做无意义重导。`ExportMain` 的 staging 校验始终加载整份配置，因此即使只导两张表也跑全量校验。

## 3. 验收结果

| # | 验收项 | 结果 |
|---|---|---|
| 1 | 导表 + `ConfigLoader` 全量校验 | 通过；写回前 staging 校验失败时一个字节都不落（本次数组字段缺陷已实际触发过一次，验证有效）。 |
| 2 | 导表模块测试 | 14/14（`ContentV1Test` 7 + `PipelineTest` 7），含 person/term 逐字节 round-trip。 |
| 3 | 服务端全量测试 | `mvn -q test`：41 个 suite、453 项，0 失败、0 错误。 |
| 4 | checksum 正向 | 重新生成 9 场（5 纯普攻 + 4 技能）全部一致，例：`BR_SKILL_2` = `65d011805924a210`。 |
| 5 | checksum 负向 | 伤害 +1 / 删除事件 / 调换字段顺序全部被检出；原始战报仍通过且 checksum 可重复。 |
| 6 | 两道墙验收 | `AcceptanceTest` 1/1 通过；203 三英战吕布、403 官渡决战 6 个新号全部「首战失败、养成/调阵后通过」，例：号 1 在 6.0h 过第一墙（输 2 次）、36.0h 过第二墙（输 7 次）。证据：`serve/game-server/target/acceptance.txt`。 |

验收机器人命令（注意 `failIfNoSpecifiedTests`，否则上游模块因无同名测试而中断）：

```bash
cd E:/youxiworkspace/game/serve
mvn test -pl game-server -am '-Dsurefire.excludedGroups=' '-Dtest=AcceptanceTest' '-Dsurefire.failIfNoSpecifiedTests=false'
```

## 4. 负向测试

1. 未评审新列：`const` 表塞入 `bogus` 列，导表必须报「多了列」并被拒。
2. 数组单元格缺陷：修复前 `role.skills` 被读成字符串，staging 全量校验失败且 `shared-config` 未被写入；修复后导表正常。
3. checksum 三类篡改全部被检出（见 3.5）。
4. 版本对齐：单独升 `configVersion` 不升 `clientVersion`/`sqlVersion` 会被 `VersionAlignmentChecker` 拦下；本次同时升了 `clientVersion`。

## 5. 已知问题与取舍

1. **星级/突破不是角色表字段**：`RoleDef` 没有 `star`/`breakthrough`，且 `ConfigLoader` 严格解析会拒绝未知 JSON 字段。为遵守「只改 shared-config / config-excel / config-pipeline」的边界，本次用 `rarity` 表达初始星级，用新增 `card.max_star`、`card.max_breakthrough`、`growth.*_attr_pct` 表达养成口径；若要每个武将独立星级/突破字段，需要后续在 config-loader 做结构评审并同步客户端。
2. **能量消耗全为 0**：现行 `BattleMode.allowEnergy=false` 下 `energyCost != 0` 会在装配期被拒。本次只把 0 显式写入配置；启用能量制需另行改战斗模式并重跑验收。
3. **行动条仍为效果级**：`PUSH_BAR` 已在技能 `21004` 中存在；本次不新增行动条效果，避免改变战报 checksum 与两道墙平衡。
4. `skill.json` 因导表写出风格与原手写「半紧凑」排版不同，出现纯排版 diff；JSON 语义与旧表逐行一致（仅多 `energyCost`），已脚本验证。
5. 资产线在 `1d-art-pipeline` / `game-art` 工作树并行产出 `doc/assets`、`app/assets/bundles`；本次只写冻结契约文件，未触碰图片目录与 `asset-manifest.json`。

## 6. 是否阻塞联调

不阻塞。契约已冻结，ID 集合未变；资产线可直接消费 `frozen` 契约生成/校验占位图。

## 7. 需要对方配合

- **WorkBuddy 资产线**：`build-contract.cjs` 检测到 `status=frozen` 会自动跳过，请勿用 `--force` 覆盖；如正式契约与冻结稿有差异，只追加新 ID，不改已有 roleId/skillId。
- **Claude 客户端**：读取 `configVersion=0.20.0` 与冻结契约；`energyCost` 目前全 0，展示层不要据此推导玩法。
- **MiniMax 战斗线**：若后续启用能量制或新增 per-role 星级/突破字段，需同步 `shared-config`、config-loader 与本契约，并重跑 checksum 与验收机器人。
