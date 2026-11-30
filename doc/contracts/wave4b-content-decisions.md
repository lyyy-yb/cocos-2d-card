# 波 4b 内容线定案（C1~C5 + 装备属性 + Spine 分层预研）

- 分支：`2c-wave4b`（基于 main `6d24ac7`）
- 日期：2026-11-30
- 依据：`docs/阶段1收尾与阶段2整体计划.md` v1.9 §7、`doc/reports/wave4-integration.md` §6、
  `doc/contracts/schema-card-growth.md`、`doc/contracts/schema-equipment.md`
- 原则：服务端已按「读 const / 按表聚合」实现；本轮只改内容侧权威表与 lab 门禁，**不改 `app/**`、`serve/**` 业务代码**。

---

## C1 星级上限：定案 6

- `const.card.max_star`: **5 → 6**。
- 依据：DB `player_card.star` 注释为 0~6；`role.rarity` 实际分布 4/5/6（10008 为 6），现状 5 会让 6 稀有卡出生即触顶。
- `growth.star_attr_pct` 保留 `1200`（每星 12%）。上限处累计 `6×1200=7200`（72%），与 `card.max_breakthrough=5 × 800=4000`（40%）组合为 `1.72×1.4=2.408×` 等级属性，作为养成天花板。
- 影响面：`card-growth.starCost` 每组必须 **6 项**（V4）；默认账号 star=0，墙位与 BalanceSweep 基线不变。

## C2 突破是否提等级上限：定案「不提」

- 不新增 const key；`card.max_level` 仍是唯一卡牌等级上限（106）。
- 改写 `const.card.max_breakthrough` 描述为：**「每次突破只提供属性加成，不提高等级上限；等级上限由 card.max_level 决定」**，消除原「解锁新的等级段」误导。
- 理由：服务端 `GrowthCurve.checkLevel` 只读 `card.max_level`；新增等级段 key 需要服务端改动，违背「零改动生效」边界。
- 突破保留 5 阶，每阶 `growth.breakthrough_attr_pct=800`（8%）。

## C3 装备第 4 部位：定案 HELMET

- `item-proposal.json` 新增 `equip.helmet.t1~t4`，`slot=HELMET`，属性见「装备属性表」。
- 词条：18943「头盔」（`type=NAME`）。
- 掉落：在 `equip-drop-proposal.json` 的 9214 / 9216 / 9218（首通档）与正式 `drop.json` 同位置各追加一件对应档位头盔（`equip.helmet.t1/t2/t3`，count=1，固定必掉，权重等价 10000）。其余行原样保留，不后移墙位。
- 套装：新增 `equip-set.json` 一套 `setId=1`，覆盖 WEAPON/ARMOR/HELMET/ACCESSORY 四部位，满足 2 件与 4 件档。

## C4 装备分解口径：定案「按档位给强化石 + 银两，强化投入按比例返还」

新增 `shared-config/equip-decompose-proposal.json`（提案表，服务端本波不读、不登记 `version.json.tables`）：

| tier | 基础强化石 | 基础银两 | 强化银两返还 | 强化石返还 |
| --- | --- | --- | --- | --- |
| 1 | 1 | 200 | 5000（50%） | 5000（50%） |
| 2 | 2 | 800 | 5000 | 5000 |
| 3 | 4 | 3200 | 5000 | 5000 |
| 4 | 8 | 12800 | 5000 | 5000 |

公式：`返还强化石 = 基础强化石 + floor(已投入强化石 × 5000/10000)`；
`返还银两 = 基础银两 + floor(已投入银两 × 5000/10000)`。返还走 `SettleService`，波 5 接接口时按本表实现。

## C5 道具 key 表：定案

- 碎片：`shard.card<roleId>`（段首字母，禁止 `shard.card.10001`）；40 张武将卡 10001~10040 各 1 行，其中 10011~10040 为本波新增 30 张。
- 突破石：`item.breakthrough.stone`；强化石：`item.enhance.stone`。
- 全部登记进 `item-proposal.json`，`slot=NONE`、`tier=1`、nameTerm 见下。登记后 `version.json.tables.item.rows` 从 12 改为 **58**（12 旧装备 + 4 头盔 + 40 碎片 + 2 石材）。

## 装备属性表（4 部位 × 4 档，t1~t3 为 MVP）

新增 `shared-config/equip-attr-proposal.json`（内容侧明细表，服务端不读）；同口径属性写进 `item-proposal.json` 的 `hp/atk/pdef/mdef/spd/setId/enhanceMax` 字段，服务端零改动读取。

| 部位 | 主属性 | t1 / t2 / t3 / t4（t4=t3×2 预留） |
| --- | --- | --- |
| WEAPON | atk | 900 / 1800 / 3600 / 7200 |
| ARMOR | hp | 2600 / 5200 / 10400 / 20800 |
| HELMET | pdef | 320 / 640 / 1280 / 2560 |
| ACCESSORY | mdef | 260 / 520 / 1040 / 2080 |

副属性按主属性档值的 10%~30% 配置（详见表）；所有装备 `setId=1`、`enhanceMax=3`。
`equip-enhance.json` 三级累计 `attrPct` = 500 / 1100 / 1800，成本按 schema 样例。

## 词条段位

| 段 | 用途 |
| --- | --- |
| 18901~18940 | 40 张武将卡碎片名（`<武将名>碎片`） |
| 18941 | 突破石 |
| 18942 | 强化石 |
| 18943 | 头盔 |
| 18944 | 玄铁套装 |

全部 `type=NAME`，追加到 `term.xlsx` 后经 `ExportMain term` 正规导表；`version.json.tables.term.rows` 748 → 792。
另出 `shared-config/wave4b-term-refs.json`（44 行，服务端不加载）登记这些词条的引用来源：`SharedConfigTest.noOrphanTerms` 扫描时会跳过文件名含 `proposal` 的表，台账用于消除草案表引用被误判为孤立词条。

## 表登记与门禁

- `version.json`：新增 `card-growth`(40)、`equip-set`(1)、`equip-enhance`(3)；更新 `term`(792)、`item`(58)、`const`(65)。
- `config-excel` 新增 `card-growth.xlsx` / `equip-set.xlsx` / `equip-enhance.xlsx`；`const.xlsx` / `term.xlsx` / `drop.xlsx` 同步更新；全部经 `ExportMain` 写回。
- lab 新增 `check-wave4b-content.cjs`，静态校验星级上限、key 段首、碎片/石材登记、属性覆盖、套装部位覆盖、头盔掉落行、分解草案；接入 `run-all`。
- 验收：`lab run-all` 全绿；`BalanceSweepMain` R19 判据不变；`AcceptanceTest` 四墙位 203/403/703/1003 全过。

## 已知既有测试口径

`ItemRegistryIntegrationTest` 硬编码「道具注册表应加载 12 件装备」。本轮按内容定案扩到 58 行，该断言会红；边界禁止改 `serve/**`，不修改测试。需集成方在波 4b 合入时同步将该断言改为读 `version.json.tables.item.rows` 或按 `isEquip()` 分组计数。

---

## Spine 肢体分层预研（不阻塞）

- 路线 A「提示词直出四肢件」：沿用样品阶段已失败的按件出图口径，先做关羽 1 将 PoC 留证。
- 路线 B「整图抠件」：从 10001 全身 A-pose 整图按坐标/颜色掩码提取左右臂、左右腿四个透明 PNG，保留原画风与配色。
- 交付：`doc/assets/spine-poc/10001/` 下两路线产物与对比预览；报告给结论与单将增量耗时。是否装 Spine 编辑器仍按样品报告 §6 触发条件。
