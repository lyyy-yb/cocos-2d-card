# 2c-wave4b-1 · C1~C5 出表定案与装备属性表

- 分支：`2c-wave4b`（基线 main `6d24ac7`，已先 merge main）
- 日期：2026-11-30
- 边界：不改 `app/**`、`serve/**`（schema/契约文档除外）；服务端已按「读 const / 按表聚合」实现，本轮零服务端改动。
- 契约先行：`doc/contracts/wave4b-content-decisions.md`

## 1. 结论

| 项 | 定案 |
| --- | --- |
| C1 星级上限 | `card.max_star` 5 → **6**；星属性上限 `6×1200=7200`（72%） |
| C2 突破与等级上限 | **不提等级上限**；改掉「解锁新的等级段」误导文案 |
| C3 第 4 部位 | **HELMET**；新增 `equip.helmet.t1~t4`，首通档追加 t1/t2/t3 |
| C4 装备分解口径 | 按档位给强化石 + 银两，强化投入 50% 返还（草案表） |
| C5 道具 key | `shard.card<roleId>`（40 张）、`item.breakthrough.stone`、`item.enhance.stone` |
| 装备属性 | 4 部位 × 4 档（t1~t3 为 MVP，t4 预留）主/副属性入 `item-proposal.json` |
| 新表 | `card-growth` 40 行、`equip-set` 1 行、`equip-enhance` 3 行 |
| 行数变化 | term 748→792、item 12→58、const 65（值/文案修改）、drop 6 行追加头盔 |

## 2. 决策依据

### C1 星级上限 = 6

- DB `player_card.star` 注释写 0~6；`role.rarity` 实际分布为 4(23 张)/5(16 张)/6(1 张，10008)，`max_star=5` 会让 6 稀有卡出生即触顶。
- `growth.star_attr_pct` 保留 1200；与突破 `5×800=4000` 组合，天花板为 `1.72×1.4=2.408×` 等级属性。
- `card-growth.starCost` 每组 6 项，满足 V4；默认账号 star=0，墙位与 BalanceSweep 基线不变。

### C2 突破不提等级上限

- 服务端 `GrowthCurve.checkLevel` 只读 `card.max_level`；新增等级段 const 需要服务端改动，违背「零改动生效」。
- `card.max_breakthrough` desc 改为：「每次突破只提供属性加成，不提高等级上限；等级上限由 card.max_level 决定」。

### C3 HELMET 第 4 部位

- 新词条 18943「头盔」；`equip.helmet.t1~t4` 四档齐全，`slot=HELMET`、`setId=1`、`enhanceMax=3`。
- `equip-drop-proposal.json` 与正式 `drop.json` 的 9214/9216/9218 各追加对应档位头盔，固定必掉；两表逐行一致。
- `equip-set.json` 一套 `setId=1`「玄铁套装」（词条 18944），覆盖 WEAPON/ARMOR/HELMET/ACCESSORY，满足 2 件/4 件档。
- `equip-enhance.json` 三级累计 `attrPct=500/1100/1800`，成本按 schema 样例，强化石 key 为 `item.enhance.stone`。

### C4 装备分解口径（草案，服务端波 5 接）

| tier | 强化石 | 银两 | 强化银两返还 | 强化石返还 |
| --- | --- | --- | --- | --- |
| 1 | 1 | 200 | 50% | 50% |
| 2 | 2 | 800 | 50% | 50% |
| 3 | 4 | 3200 | 50% | 50% |
| 4 | 8 | 12800 | 50% | 50% |

`返还 = 基础 + floor(已投入 × 5000/10000)`，走 `SettleService`。落表 `shared-config/equip-decompose-proposal.json`，服务端本波不读，不登记 `version.json.tables`。

### C5 道具 key 与词条段位

- 40 张武将卡（10001~10040）各一行 `shard.card<roleId>`，其中 10011~10040 为本波新增 30 张；段首字母，避免 `shard.card.10001` 被 key 正则拦下。
- 18901~18940：`<武将名>碎片`；18941 突破石；18942 强化石；18943 头盔；18944 玄铁套装。全部 `type=NAME`。
- `SharedConfigTest.noOrphanTerms` 扫描跳过文件名含 `proposal` 的表，因此另出 `shared-config/wave4b-term-refs.json` 登记 44 个新词条的引用来源（服务端不加载）。

## 3. 装备属性表

| 部位 | 主属性 | t1 / t2 / t3 / t4 |
| --- | --- | --- |
| WEAPON | atk | 900 / 1800 / 3600 / 7200 |
| ARMOR | hp | 2600 / 5200 / 10400 / 20800 |
| HELMET | pdef | 320 / 640 / 1280 / 2560 |
| ACCESSORY | mdef | 260 / 520 / 1040 / 2080 |

副属性按部位分配（WEAPON: hp/pdef/mdef；ARMOR: pdef/mdef；HELMET: hp/mdef；ACCESSORY: spd/hp），明细见 `shared-config/equip-attr-proposal.json`；同口径属性写入 `item-proposal.json` 的 `hp/atk/pdef/mdef/spd` 字段，服务端零改动读取。

## 4. 落表链路

```bash
node tools/content/wave4b-tables.cjs
C:/Python314/python.exe tools/content/wave4b-xlsx.py
cd serve
mvn -q -pl config-pipeline -am compile -DskipTests
mvn -q -pl config-pipeline exec:java \
  -Dexec.mainClass=com.game.pipeline.GenExcelMain \
  -Dexec.args="<root>/shared-config <root>/config-excel card-growth equip-set equip-enhance"
mvn -q -pl config-pipeline exec:java \
  -Dexec.mainClass=com.game.pipeline.ExportMain \
  -Dexec.args="<root>/config-excel <root>/shared-config const term drop card-growth equip-set equip-enhance"
```

`const.xlsx` / `term.xlsx` / `drop.xlsx` 由 Python 脚本改 Excel 源，`ExportMain` 先全量校验再写回；新表先生成 JSON 样例，再由 `GenExcelMain` 建 xlsx，最后 `ExportMain` 导回，保证「Excel 是唯一内容入口」。

## 5. 门禁结果

| 门禁 | 结果 |
| --- | --- |
| `lab run-all` | **17/17**（新增 `check-wave4b-content`，30 项静态判据全绿） |
| `check-wave4b-content` | 30/30：key 段首、碎片/石材登记、属性覆盖、套装部位、头盔掉落、分解草案、version 行数 |
| `config-loader test` | **85/85**（含 `noOrphanTerms`；词条台账消除草案表引用误报） |
| `BalanceSweepMain` | **6/6 PASS**（物防/法防/混合/防御常数/R19 两项）；输出 `doc/reports/balance-sweep-wave4b.txt` |
| `AcceptanceTest` 四墙位 | wall 0/1/2/3 各 2/2 通过（203/403/703/1003），隔离库 `sanguo_w4b`，日志 `acceptance-wave4b-wall0~3.txt` |
| `ExportMain` | 6 张表导回成功，全量配置校验无错误（旧技能名类警告为存量） |

BalanceSweep 关键数字与 `balance-sweep-2a-after.txt` 一致：物攻 vs 物防 0.0%、法攻 vs 法防 0.0%、混合 vs 物防 100.0%、R19 治疗/输出综合胜率各 50.0%、打满 0.0%；正文仅因 40 卡池比旧基线多 30 行减伤明细而不同。

## 6. 已知陈旧测试（边界内未改）

| 测试 | 现象 | 原因 / 交接 |
| --- | --- | --- |
| `ItemRegistryIntegrationTest` | 2 failures：`registryLoadsTwelveEquipments` / `dropWithRegisteredEquipKeyPassesValidation` 仍断言 `item=12` | 行已扩到 58；需集成方把断言改为读 `version.json.tables.item.rows` 或按 `isEquip()` 分组计数 |
| `CardGrowthServiceIntegrationTest` | 11 errors：`配置表存在重复 key: shard.card10001` | 测试用临时配置「复制 shared-config 再补碎片/石材」；现在正式表已有这些 key，注入逻辑重复。需改为幂等补齐 |
| `EquipmentIntegrationTest` | 10 errors：`配置表存在重复 key: item.enhance.stone` | 同上：临时配置注入与正式表重复 |

这三类失败均为**测试夹具过期**，不是配置表或服务端业务错误；`config-loader` 全量校验、四墙位验收与 `BalanceSweep` 均以正式 `shared-config` 跑通。本轮边界禁止改 `serve/**`，故只记录并交接 MiniMax 波 4b 合入时同步修正。

## 7. 证据索引

- 契约：`doc/contracts/wave4b-content-decisions.md`
- 生成器：`tools/content/wave4b-tables.cjs`、`tools/content/wave4b-xlsx.py`
- 新表：`shared-config/{card-growth,equip-attr-proposal,equip-decompose-proposal,equip-set,equip-enhance,wave4b-term-refs}.json`
- 表源：`config-excel/{card-growth,equip-set,equip-enhance,const,term,drop}.xlsx`
- 门禁：`lab/reports/latest/check-wave4b-content.json`、`lab/reports/latest/all.json`
- 测试日志：`doc/reports/{config-loader-test-wave4b,balance-sweep-wave4b,acceptance-wave4b-wall0~3,item-registry-test-wave4b,wave4-integration-test-wave4b}.txt`
