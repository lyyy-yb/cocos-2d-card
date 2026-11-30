# 铁杆三国 · 装备系统 schema 提单（Wave 4 · MiniMax 服务端）

> **日期**：2026-11-30
> **状态**：待评审（内容线 + 集成方）→ 评审通过后按本单实现
> **分支**：`2a-wave4`（基线 `main` = `2c661fc`）
> **范围**：4 部位装备、套装、强化 —— 配置表形状、实例模型、发放口径、接口契约、校验规则、接入点、负向用例。
> **不在本单**：装备分解（产出口径未定，延到 P1）、时装/宝物/符石、装备洗练与重铸、套装合成。
> **前置**：`doc/contracts/schema-card-growth.md`（同一波，另一份单）。

---

## 0. 本提单要解决的问题

`00-开发计划.md` §3.3 的 MVP 系统表里有一行：

> | 装备 | 4 部位 + 套装 + 强化 | 第一条外置养成 |

而现状（中期验收报告 `doc/reports/phase2-midterm-audit.md:57`）：

> | 装备 | 4 部位 + 套装 + 强化 | ⬜ | **仅 registry + drop 草案**（item-proposal / equip-rollout `PENDING`），无服务无 UI |

波 3 已经把「装备能掉」做掉了（`2a-wave3-2-装备道具放开.md`），但那份报告自己写着：

> 本轮只做到「能掉、能进背包、能被查到」：**装备的属性、穿戴、强化、分解都没做**。

本单把这三件（穿戴 / 强化 / 套装）落成规格，并顺手把一个**必须先解决的结构问题**定下来：**装备是「背包里的堆」还是「可穿可强化的实例」**。

一句话结论：**装备发放即实例（`player_equip` 一行一件，各有 uid），穿戴挂在卡上，套装按「同一张卡上同套装件数」判定，强化只加属性乘区；所有发放路径统一由 `SettleService` 分派，保证副本/邮件/活动发出来的装备形态一致。**

---

## 1. 现状（带 file:line 证据）

| # | 事实 | 证据 |
| --- | --- | --- |
| 1 | 道具注册表 `ItemDef` 只有 4 个字段：`key`/`nameTerm`/`slot`/`tier` | `ItemDef.java:24` |
| 2 | 注册表当前 12 行 = **3 部位**（WEAPON/ARMOR/ACCESSORY）× 4 档 | `shared-config/item-proposal.json` |
| 3 | `ItemDef.SLOTS` 白名单只有 3 个部位 | `ItemDef.java:31` |
| 4 | `drop.json` 9213~9218 已放行 `equip.*` 来源（波 3b 把 equip-rollout 切到 `ENABLE_EQUIP_DROPS`） | `shared-config/drop.json:51-64` |
| 5 | 装备目前**只是道具堆**：`player_item (player_id, item_key, count)` | `V3__s1_assets.sql` |
| 6 | 唯一资产入口 `SettleService`：货币走 wallet、其余走 `player_item` | `SettleService.java:120-140` |
| 7 | 掉落校验：key 必须在 `ItemKeys.CURRENCIES` 或 `item` 注册表 | `ConfigValidator.validateDrops` |
| 8 | 战斗属性唯一入口 `LineupService.member()` → `config.statsAt(role, level)` | `LineupService.java:213-221` |
| 9 | 战力吃同一份 `UnitDef`，属性一变战力自动跟随 | `PowerCalculator.java:44-49` |
| 10 | 参考旧项目的装备形态：**4 部位（武器/衣/盔/鞋）× 17 阶、套装 2/4 件效果** | `doc/analysis/02-玩法系统分析.md:260` |
| 11 | 旧项目套装语义：`equip_suit_config` 33 条，2 件/4 件两档效果 | `doc/analysis/02-玩法系统分析.md:260,262` |
| 12 | 掉落发放点散布在 11 个类（详见 `wave3b-drop-weight-schema.md` §1.4） | 同上 |

---

## 2. 必须先拍板的三件事

### 2.1 装备是「实例」不是「堆」（本单最重要的一条）

波 3 的装备是背包里的一个数量（`equip.weapon.t1 × 1`）。**强化必须有对象**，
所以本单起，装备改为**实例**：

| 维度 | 堆（旧） | 实例（本单） |
| --- | --- | --- |
| 存放 | `player_item` 的 count | 新表 `player_equip` 一行一件 |
| 标识 | 没有独立 id | `equip_uid`（全服唯一自增） |
| 强化 | 无法强化（共享一份 count） | 每件独立 `enhance_level` |
| 穿戴 | 无法穿（同一件穿几张卡？） | `equipped_card_uid` 挂在卡上 |
| 套装 | 无法统计件数 | 可按卡统计同套装件数 |

**发放即实例**：任何发放路径（副本掉落 / 邮件附件 / 活动奖励 / 将来 GM）
拿到 `equip.*` 的 key 时，**创建一行 `player_equip`**，而不是往 `player_item` 里加数量。

**为什么不在各发放点各改一遍**：发放点有 14 处（`wave3b-drop-weight-schema.md` §1.4 列全了），
各改一遍必然出现「副本发的装备是实例、邮件发的还是堆」。
→ **在 `SettleService` 这一个入口分派**：它是全项目唯一资产入口（铁律第 5 条），
装备在这里被换成实例，天然一致。

### 2.2 4 部位：服务端不写死数量

- **服务端不写死「4」**：穿戴槽位按 `item` 表里出现的 `slot` 聚合，
  同一张卡同一部位只能穿一件，部位集合由配置决定。
- **本期上线要求 ≥4 个部位有行**（`00-开发计划.md` §3.3 的「4 部位」）。
- 当前注册表只有 3 个部位（WEAPON/ARMOR/ACCESSORY）。**内容线需补第 4 部位**：
  建议 **HELMET（头盔）** —— 理由：参考旧项目是「武器/衣/盔/鞋」（`02-玩法系统分析.md:260`），
  本项目已发布的 `ACCESSORY`（饰品）正好覆盖「鞋/饰品」这类外置件，
  补 HELMET 比把 ACCESSORY 改名成 SHOES 更省事（不用改已发布的 12 行 key）。
- **建议的部位枚举**（服务端 `ItemDef.SLOTS` 扩为 5 个，`equip.helmet.*` 之外的 4 个暂不启用）：
  `WEAPON`（武器）/ `ARMOR`（衣）/ `HELMET`（盔）/ `ACCESSORY`（饰品）/ `SHOES`（鞋，预留）。

### 2.3 套装按「同一张卡上的同套装件数」判定

- 参考旧项目：套装 2 件 / 4 件两档效果（`02-玩法系统分析.md:260`）。
- 本单口径：**按卡统计**——某张卡上穿着的装备里，`setId` 相同的件数 ≥2 给 2 件档，≥4 给 4 件档（取高档，不叠加）。
- 套装加成加给**这张卡**（不是加给玩家全体）。
- 4 件档要求同一张卡能穿 4 件同套装装备 → 需要 4 个部位都进同一套装 → **内容线的套装表要按这个前提出**。

---

## 3. 配置表

### 3.1 `item` 表扩展（文件仍是 `item-proposal.json`，表名仍是 `item`）

`ItemDef` 扩字段，**老行零改动**（新增字段都有默认值，老行读出来是默认值）：

| 字段 | 类型 | 缺省 | 含义 |
| --- | --- | --- | --- |
| `hp` | long | 0 | 装备基础生命 |
| `atk` | long | 0 | 装备基础攻击 |
| `pdef` | long | 0 | 装备基础物防 |
| `mdef` | long | 0 | 装备基础法防 |
| `spd` | long | 0 | 装备基础速度 |
| `setId` | int | 0 | 所属套装 id，0 = 无套装 |
| `enhanceMax` | int | 0 | 强化上限（0 = 不可强化） |

> 老行（现有 12 行）没有属性字段 → 读出来全是 0 → **穿上等于没穿**。
> 内容线必须把属性与 `setId` 补齐，否则装备功能上线即空转。

### 3.2 `equip-set.json`（套装）

```json
{
  "table": "equip-set",
  "rows": [
    {
      "setId": 1,
      "nameTerm": 18701,
      "bonus2": { "hp": 500, "atk": 100, "pdef": 80, "mdef": 80, "spd": 0 },
      "bonus4": { "hp": 1500, "atk": 320, "pdef": 260, "mdef": 260, "spd": 0 }
    }
  ]
}
```

| 字段 | 含义 |
| --- | --- |
| `setId` | 套装 id（唯一） |
| `nameTerm` | 套装名称词条（必须在 `term.json` 解析） |
| `bonus2` / `bonus4` | 2 件档 / 4 件档的属性加成（**加法**，不进乘区） |

### 3.3 `equip-enhance.json`（强化）

```json
{
  "table": "equip-enhance",
  "rows": [
    { "level": 1, "silver": 500,   "stoneItemKey": "item.enhance.stone", "stoneCount": 1,  "attrPct": 500 },
    { "level": 2, "silver": 1500,  "stoneItemKey": "item.enhance.stone", "stoneCount": 2,  "attrPct": 1100 },
    { "level": 3, "silver": 4000,  "stoneItemKey": "item.enhance.stone", "stoneCount": 4,  "attrPct": 1800 }
  ]
}
```

| 字段 | 含义 |
| --- | --- |
| `level` | 强化等级（1 起，连续） |
| `silver` | 消耗银两 |
| `stoneItemKey` | 消耗的强化石道具 key（须在 `item` 注册表登记） |
| `stoneCount` | 强化石数量 |
| `attrPct` | **累计**属性加成万分比（乘区）：强化到该级时，装备基础属性整体 ×(1+attrPct) |

> `attrPct` 是累计值而不是增量，服务端取「当前等级那一行」直接乘，一次算完，不做逐级累乘（避免精度漂移）。

---

## 4. 数据模型

### 4.1 `player_equip`（新增迁移 `V25__wave4_equip.sql`）

```sql
CREATE TABLE IF NOT EXISTS `player_equip` (
    `equip_uid`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '装备实例 id，全服唯一',
    `player_id`         BIGINT UNSIGNED NOT NULL,
    `server_id`         INT UNSIGNED    NOT NULL,
    `item_key`          VARCHAR(64)     NOT NULL COMMENT '对应 item 表的 key',
    `enhance_level`     INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '强化等级，0=未强化',
    `equipped_card_uid` BIGINT UNSIGNED NULL COMMENT '穿在哪张卡上；NULL=在背包里',
    `locked`            TINYINT(1)      NOT NULL DEFAULT 0,
    `created_at`        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`equip_uid`),
    KEY `idx_player` (`player_id`),
    KEY `idx_equipped_card` (`equipped_card_uid`),
    CONSTRAINT `fk_equip_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家装备实例';
```

### 4.2 部位/档位/套装为什么不进库

**现算。** 它们由 `item` 配置决定，冗余一份就会漂：配置改了、库里还是旧值，
而玩家身上穿的到底是几档、属于哪个套装，一律以配置为准。
数据库里只留「哪一件、什么状态」：`item_key` + `enhance_level` + `equipped_card_uid` + `locked`。

### 4.3 与既有表的关系

- `player_item` **不再存 `equip.*` key**（波 3 的存量数据要迁：见 §9 兼容）。
- 卡的穿戴关系在 `player_equip.equipped_card_uid`，**不另开表**：
  查「某张卡穿了什么」= `WHERE equipped_card_uid = ?`；查「某部位穿了什么」= `WHERE player_id=? AND slot=? AND equipped_card_uid IS NOT NULL`。
- 君主卡也可以穿装备吗？**不可以**（君主属性来自职业模板 + 链接卡，装备只给武将卡）。

---

## 5. 接口契约

| 方法 | 路径 | 请求体 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/equip/list` | — | 我的装备实例列表（含部位/套装/强化等级/是否已穿） |
| GET | `/api/equip/card?cardUid=` | — | 某张卡的装备加成预览：各部位装备 + 套装档位 + 最终加成 |
| POST | `/api/equip/equip` | `{rid, equipUid, cardUid}` | 穿戴 |
| POST | `/api/equip/unequip` | `{rid, equipUid}` | 卸下 |
| POST | `/api/equip/enhance` | `{rid, equipUid}` | 强化 +1 级 |

WS 号段：`WsCmd` 新增 `EQUIP_BASE = 1260`（**只占号不实现**，与波 2/波 3 一致）。

### 5.1 穿戴规则

| # | 规则 |
| --- | --- |
| E1 | 装备与卡必须同属一个玩家 |
| E2 | 同一张卡的同一部位只能穿一件：穿戴时**自动卸下**该部位原有的装备 |
| E3 | 同一件装备不能穿在两张卡上：已被穿着时先卸 |
| E4 | 君主卡不能穿装备 |
| E5 | 穿戴后立即刷新战力（`refreshPlayerPower`） |

### 5.2 强化规则

| # | 规则 |
| --- | --- |
| E6 | 强化等级 < `item.enhanceMax` 且 < `equip-enhance` 最大 level，否则拒绝 |
| E7 | 消耗银两 + 强化石（`equip-enhance[level+1]`），走 `SettleService`（reason=`EQUIP_ENHANCE`） |
| E8 | 强化后属性 = 基础属性 × (1 + attrPct)；乘区整数一次算完 |
| E9 | 强化**必须在背包里**（已穿着的装备可强化吗？**可以**，但要先把「穿在身上」的语义说清——本单允许直接强化已穿戴的装备，不影响属性口径） |

---

## 6. 属性接入

```
卡牌最终属性 = 等级成长属性
             × (1 + 星级加成) × (1 + 突破加成)     ← 卡牌养成单（另一份契约）
             + 装备基础属性（穿在身上的，按部位取）
             + 套装加成（同套装件数达档时，加法）
```

- 装备基础属性：**加法**进最终属性（不进等级成长乘区）——否则等级越高装备越被稀释。
- 套装加成：加法。
- 强化加成：乘在**该件装备自己的基础属性**上（不进卡牌乘区）。
- **战力自动跟随**（`PowerCalculator` 吃同一份 `UnitDef`，不改战力代码）。
- 接入点只有一个：`LineupService.member()`（`:213-221`）。

---

## 7. 校验规则（`ConfigValidator` 新增 `validateEquipment`）

| # | 规则 |
| --- | --- |
| W1 | `item` 表每行 `slot` 必须在 `ItemDef.SLOTS` 内 |
| W2 | `item.setId != 0` 时必须在 `equip-set` 表能解析 |
| W3 | `item.enhanceMax` 必须 ≤ `equip-enhance` 表最大 level（0 = 不强化则无要求） |
| W4 | `equip-set` 的 `nameTerm` 必须在 `term.json` 解析；`bonus2`/`bonus4` 属性 ≥0 |
| W5 | `equip-enhance.level` 从 1 连续；`attrPct` 递增；`stoneItemKey` 在 `item` 注册表登记 |
| W6 | `equip-set` 的 `setId` 唯一；`item` 表同一 `setId` 至少覆盖 2 个部位（否则 2 件档永远凑不齐 → 校验直接报错） |

---

## 8. 负向用例

| # | 场景 | 期望 |
| --- | --- | --- |
| M1 | 穿戴别人的装备 | 拒绝，不泄露信息 |
| M2 | 穿到别人的卡 | 拒绝 |
| M3 | 君主卡穿装备 | 拒绝 |
| M4 | 强化到 `enhanceMax` 之上 | 拒绝，**不扣银两不扣石头** |
| M5 | 强化石不足 | 拒绝，余额不变 |
| M6 | 银两不足 | 拒绝 |
| M7 | 同一 rid 重放强化 | 幂等：只强化一次 |
| M8 | 并发强化同一件装备 | 只成功一次 |
| M9 | 穿戴后战力上升 | 战力刷新（正向断言） |
| M10 | 套装凑不齐件数 | 不给套装加成 |
| M11 | 卸下装备 | 装备回到背包，属性与战力回落 |
| M12 | 配置表缺失时调用装备接口 | 业务错误「装备系统未开放」，不 500 |
| M13 | 重复领到同款装备 | 两件**独立实例**（uid 不同），互不影响强化 |

---

## 9. 兼容与回退

- 波 3 已经在玩家背包里发的装备（存量 `player_item` 里的 `equip.*`）需要迁移成实例：
  **在迁移脚本里做一次性搬迁**（`player_item` 的 `equip.*` 行 → 按 count 生成 N 行 `player_equip`），
  搬迁完删除对应 `player_item` 行。MVP 阶段玩家少，搬迁量可忽略。
- `equip-set.json` / `equip-enhance.json` 不存在时：装备可发放、可查看，**穿戴/强化返回「未开放」**，
  不崩、不猜数。
- `player_equip` 表不存在时（迁移未跑）：装备照旧进 `player_item`（回退到波 3 行为），不崩。

---

## 10. 风险

| # | 风险 | 处置 |
| --- | --- | --- |
| Q1 | `SettleService` 与装备服务循环依赖 | **不存在**：分派点就放在 `SettleService.applyItem` 内部（判断 key 是不是装备），装备服务不反过来依赖它。反向读取加成时走 `EquipmentBonusSource` 接口，`LineupService` 只依赖接口，单测手工构造时传 `NONE` |
| Q2 | 内容线忘了补 item 属性字段 → 装备上线即空转 | 校验器加一条：**上线前必须核对每个部位至少一行属性总和 > 0**（W7） |
| Q3 | 4 部位凑不齐同套装 → 4 件档永远不触发 | 校验规则 W6 在启动时暴露 |
| Q4 | 发放路径漏改 → 出现「堆」和「实例」两种形态 | 分派点唯一（`SettleService`），并加一条集成测试：副本掉落 → 背包里是实例 |
| Q5 | 装备加了属性 → 墙位验收基线变 | 现有账号没有装备 → 数值逐字节不变 |
| Q6 | 强化乘区与等级成长乘区叠加顺序不清 | 本单钉死：等级成长 ×（星级）（突破），装备是加法，强化只乘自己 |

---

## 11. 内容线要做什么

| # | 事项 | 说明 |
| --- | --- | --- |
| E1 | `item-proposal.json` 补第 4 部位行 | 建议 `equip.helmet.t1~t4`（4 档 ×1 件） |
| E2 | `item-proposal.json` 补属性字段 | 每行的 hp/atk/pdef/mdef/spd + setId + enhanceMax |
| E3 | 出 `equip-set.json` | 套装 id/名称/2 件档/4 件档加成；**同一套装要覆盖 ≥2 个部位** |
| E4 | 出 `equip-enhance.json` | 逐级消耗与累计加成万分比 |
| E5 | 强化石道具注册 | `item.enhance.stone`（key 内容线定） |
| E6 | 词条 | 套装名/装备名走 `term.json`（铁律 8） |
| E7 | 装备分解产出口径 | 本期不做分解；若要做，先给产出表再开接口 |
| E8 | **三张新表登记进 `version.json`** | `equip-set.json` / `equip-enhance.json` 登记到 `tables`（`card-growth.json` 同理）。行数门禁按登记值核对，**登记了就必须对上** |
| E9 | **`sqlVersion` 与迁移同进** | 服务端已提 `V25__wave4_equip.sql`，因此 `shared-config/version.json` 的 `sqlVersion` 由 24 提到 25（服务端已改）。部署时这份文件必须一起上，否则版本闸门拒绝启动 |

---

## 12. 验收判据

| # | 判据 |
| --- | --- | --- |
| A1 | `mvn -pl game-server test` 全绿，含 M1~M13 负向用例 |
| A2 | 副本掉一件装备 → 背包里出现**实例**（有 uid），不是数量 |
| A3 | 穿到卡上 → 战斗属性 + 战力按口径变化（加法，不进等级乘区） |
| A4 | 套装件数达标 → 套装加成生效；撤下 → 失效 |
| A5 | 强化 +1 → 基础属性 ×(1+attrPct)，成本按 `equip-enhance` 扣 |
| A6 | 幂等与并发同卡牌养成用例一致 |
| A7 | 配置表缺失 → 业务错误而非 500 |
| A8 | `git branch --contains <commit>` 仅含 `2a-wave4` |

---

## 附录：与卡牌养成单的关系

两份单共用同一个属性口径入口（`LineupService.member()`），
因此**实现顺序**：先卡牌养成（单文件改动小），后装备（多表 + 迁移 + 分派）。
两者都只做「加法/乘区」的确定性整数运算，**都不动战斗引擎与数值表**，
所以两道墙的验收基线不受影响（现有账号星级=0、突破=0、无装备）。