# 铁杆三国 · 卡牌养成 schema 提单（Wave 4 · MiniMax 服务端）

> **日期**：2026-11-30
> **状态**：待评审（内容线 + 集成方）→ 评审通过后按本单实现
> **分支**：`2a-wave4`（基线 `main` = `2c661fc`，波 3c 三线合并态）
> **范围**：升星 / 突破 / 碎片合成 / 分解 / 锁定 —— 配置表形状、数值口径、接口契约、校验规则、接入点、负向用例。
> **不在本单**：技能升级、君主潜能点与习技、抽卡保底改造、装备系统（另见 `schema-equipment.md`）。

---

## 0. 本提单要解决的问题

`player_card` 里三列早就建好了：

```sql
-- serve/game-server/src/main/resources/db/migration/V4__player_card_lord.sql:26-31
`star`         TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '星级 0~6；君主卡恒为 0',
`breakthrough` INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '突破阶数',
`locked`       TINYINT(1)      NOT NULL DEFAULT 0 COMMENT '锁定后不可被分解/当材料',
```

但**服务端没有任何一行逻辑读写它们**：属性只跟等级走，

```java
// serve/game-server/src/main/java/com/game/biz/LineupService.java:215
RoleDef.Stats st = config.statsAt(role, level);
```

而 `00-开发计划.md` §3.3 的卡牌系统行写着：**升级/升星/突破、技能升级、碎片合成、锁定/分解**。
本单把除「升级」（已实现）外的四项落成**可照着写代码的粒度**。

一句话结论：**升星与突破只改 `player_card` 的两列 + 一条百分比口径（星级/突破加成在战斗属性里现算）；碎片合成与分解走统一资产入口 `SettleService`；锁定是一列开关。所有写操作带 `rid` 幂等，负向用例逐条列死。**

---

## 1. 现状（带 file:line 证据）

| # | 事实 | 证据 |
| --- | --- | --- |
| 1 | `star` / `breakthrough` / `locked` 三列已存在，默认 0 | `V4__player_card_lord.sql:26,27,31` |
| 2 | 服务端**不读写**这三列（只在卡牌列表里 SELECT 出 `locked` 原样回传） | `PlayerInitService.java:97-99` |
| 3 | WS 回包已透传 `star` / `breakthrough` / `locked`（只做传输，值恒为 0） | `WsCommandRouter.java:763-766` |
| 4 | 属性唯一计算入口：`config.statsAt(role, level)`，**只吃等级** | `LineupService.java:215`、`SharedConfig.java:392` |
| 5 | 战力吃的是同一份 `UnitDef`（`PowerCalculator.unitPower`），所以改属性就自动改战力 | `PowerCalculator.java:44-49` |
| 6 | 卡牌升级已实现（扣银两 + 等级 +1，同事务，条件更新防并发） | `CardService.java:44-84` |
| 7 | 卡牌升级接口与幂等写法（`IdempotentService.claim` 外层包业务） | `CardController.java:41-72` |
| 8 | 唯一资产入口 `SettleService`，货币与道具统一走它 | `SettleService.java:85-140` |
| 9 | 道具背包表 `player_item (player_id, item_key, count)` | `V3__s1_assets.sql` |
| 10 | 道具注册表 `ItemDef`（表名 `item`、文件 `item-proposal.json`），掉落 key 必须在册 | `ItemDef.java:24`、`ConfigLoader.java:54-58` |
| 11 | 阵容存 `formation.slots_json`（数字=card_uid、字符串 "LORD"=君主） | `V6__formation.sql:20-26` |
| 12 | 君主卡独立成表 `player_lord`，等级/职业实时取自链接卡 | `V4__player_card_lord.sql:52-58` |
| 13 | const 已有四项口径：`card.max_star=5`、`card.max_breakthrough=5`、`growth.star_attr_pct=1200`、`growth.breakthrough_attr_pct=800` | `shared-config/const.json:335,347,353` 与 `const.json` 的 `card.max_breakthrough` |
| 14 | WS 号段按域分、每段 10 个、域内留空位 | `WsCmd.java:28-40`、`doc/reports/0a-5-cmd-分配表.md` |

---

## 2. 口径拍板（服务端实现必须照这 14 条）

### 2.1 上限与初始值

| 项 | 口径 | 依据 |
| --- | --- | --- |
| 星级上限 | **取 `const.card.max_star`（现值 5），服务端不写死数字** | const 是内容线权威；`ContentV1Test.java:84` 断言 `>= 5` |
| 初始星级 | 取 `role.rarity`（内容线口径），**服务端不改写** | const desc：`role.rarity 决定初始星级` |
| 突破上限 | 取 `const.card.max_breakthrough`（现值 5） | const desc |
| 每星属性加成 | `growth.star_attr_pct`（万分比 1200 = 12%） | const |
| 每阶突破加成 | `growth.breakthrough_attr_pct`（万分比 800 = 8%） | const |

> **⚠️ 待内容线裁决（不影响本轮实现）**：DB 列注释写「星级 0~6」，而 `const.card.max_star=5`；
> 任务书 §7 写「升星（star 0→6）」。三处口径不一致。
> **服务端一律以 const 为准**，不硬编码 6；内容线定案后改 const 即可，服务端零改动。

### 2.2 属性口径（整数、确定性）

```
卡牌最终属性 = 等级成长属性(role.base, level) × (1 + star × starPct) × (1 + breakthrough × btPct)
```

- 全部按**万分比整数**算：`attr = attr × (10000 + star×starPct) × (10000 + bt×btPct) ÷ 10000²`，**先乘后除、一次算完**（不逐步取整，避免累积误差）。
- 加成**只作用于战斗属性**（hp/atk/pdef/mdef/spd），不作用于等级成长曲线本身（成长曲线是全局的，不该被单卡状态污染）。
- 加成实时现算，不落库（与等级同款：真相在配置 + 卡状态，不缓存）。
- **战力自动跟随**：战力吃的是同一份 `UnitDef`（`PowerCalculator.java:44`），所以属性一变，战力与战斗同时变，不会出现「战力涨了打不过」。

### 2.3 碎片与消耗

- **碎片是道具**：key 约定 `shard.card<roleId>`（例：`shard.card10001`），存在 `player_item`。
  > ⚠️ 段首必须是字母：key 命名规则是 `[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+`（`ConfigValidator.java:89`），
  > 所以**不能**写成 `shard.card.10001`（最后一段以数字开头会被校验器拦下）。
  → 好处：碎片能直接进 `drop.json`（副本掉落），走现成的掉落/结算/流水链路，**不新增第二套资产系统**。
- 碎片道具必须在 `item` 注册表登记（否则掉落校验直接拒绝，见 `ConfigValidator.validateDrops`）；
  部位写 `NONE`（非装备道具占位），**不能**写装备部位——写错会让碎片被当成装备实例发放。
- 所有消耗（银两、碎片、突破石）**一律走 `SettleService`**，理由与铁律第 5 条同源：只有它记账、只有它一个事务。
- 结算 `reason` 新增三个来源码：`CARD_STAR`、`CARD_BREAKTHROUGH`、`CARD_DECOMPOSE`（`CARD_COMPOSE` 用于合成产出）。

### 2.4 保护性规则（负向用例的判据来源）

| # | 规则 | 拦在哪 |
| --- | --- | --- |
| P1 | 锁定卡**不可分解、不可作合成材料** | `locked=1` |
| P2 | **上阵卡不可分解**（主线阵容 + 君主链接卡） | `formation.slots_json` 与 `player_lord.linked_card_uid` |
| P3 | 君主卡（`roleType=LORD`）**不可养成**，star 恒 0 | 君主不是卡池里的卡 |
| P4 | 升星/突破到上限即拒绝，不允许「溢出成功」 | `star >= max_star` / `breakthrough >= max_breakthrough` |
| P5 | 同一 `rid` 重放返回同一结果，**不重复扣费** | `IdempotentService` |
| P6 | 并发升星只成功一次（条件更新 `WHERE star = 旧值`） | 抄 `CardService.upgrade` 的写法 |
| P7 | 碎片/银两不足 → 业务错误，**不扣任何东西** | `SettleService` 余额不足抛错 |
| P8 | 分解返还的碎片/银两必须走 `SettleService`（有流水） | 同上 |

---

## 3. 新配置表：`card-growth.json`（内容线出表，服务端只读）

### 3.1 文件与表名

- 文件：`shared-config/card-growth.json`；表名：`card-growth`（同名，无特例）。
- 行 = **一个可养成的武将卡**（`roleId` 唯一，君主模板行 `roleType=LORD` 与怪物行**不出现在这张表**）。
- 服务端按**可选表**加载：文件不存在时，卡牌养成相关接口一律返回「未开放」业务错误（不崩、不猜数）。

### 3.2 字段表

| 字段 | 类型 | 必填 | 含义 |
| --- | --- | --- | --- |
| `roleId` | int | ✅ | 对应 `role.json` 的 `id`（武将卡行） |
| `shardKey` | string | ✅ | 碎片道具 key，约定 `shard.card<roleId>`（段首必须字母） |
| `shardNameTerm` | int | ✅ | 碎片名称词条 id（必须在 `term.json` 可解析） |
| `composeCost` | object | ✅ | 碎片合成整卡的消耗：`{shards:int, silver:int}` |
| `starCost` | array | ✅ | 逐星消耗，**第 i 项 = 从 (i-1) 星升到 i 星**：`[{shards:int, silver:int}]` |
| `breakthroughCost` | array | ✅ | 逐阶消耗，第 i 项 = 从 (i-1) 阶突破到 i 阶：`[{itemKey:string, count:int, silver:int}]` |
| `decompose` | object | ✅ | 分解产出：`{shards:int, shardsPerStar:int, silver:int}` |

### 3.3 样例

```json
{
  "table": "card-growth",
  "rows": [
    {
      "roleId": 10001,
      "shardKey": "shard.card10001",
      "shardNameTerm": 18601,
      "composeCost": { "shards": 50, "silver": 0 },
      "starCost": [
        { "shards": 10, "silver": 1000 },
        { "shards": 20, "silver": 3000 },
        { "shards": 40, "silver": 8000 },
        { "shards": 80, "silver": 20000 },
        { "shards": 150, "silver": 50000 }
      ],
      "breakthroughCost": [
        { "itemKey": "item.breakthrough.stone", "count": 10, "silver": 5000 },
        { "itemKey": "item.breakthrough.stone", "count": 20, "silver": 12000 }
      ],
      "decompose": { "shards": 5, "shardsPerStar": 2, "silver": 200 }
    }
  ]
}
```

### 3.4 校验规则（服务端 `ConfigValidator` 新增 `validateCardGrowth`）

| # | 规则 |
| --- | --- |
| V1 | `roleId` 必须能在 `role.json` 解析，且该行 `roleType=HERO`（君主/怪物行出现即报错） |
| V2 | `shardKey` 必须在 `item` 注册表登记（否则碎片永远发不出来/扣不下去） |
| V3 | `shardNameTerm` 必须在 `term.json` 解析 |
| V4 | `starCost` 长度 = `const.card.max_star`（少一格升不上去，多一格永远用不到） |
| V5 | `breakthroughCost` 长度 = `const.card.max_breakthrough` |
| V6 | `composeCost.shards > 0`；`decompose.shards >= 0`；所有 `silver >= 0` |
| V7 | `breakthroughCost[].itemKey` 必须在 `item` 注册表登记 |
| V8 | `shardKey` 全表唯一 |

---

## 4. 接口契约

### 4.1 REST

| 方法 | 路径 | 请求体 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/card/growth?cardUid=` | — | 成长预览：当前星/阶、下一星/阶的消耗、碎片持有、分解产出 |
| POST | `/api/card/star` | `{rid, cardUid}` | 升 1 星 |
| POST | `/api/card/breakthrough` | `{rid, cardUid}` | 突破 1 阶 |
| POST | `/api/card/compose` | `{rid, roleId}` | 碎片合成 1 张新卡实例 |
| POST | `/api/card/decompose` | `{rid, cardUid}` | 分解 1 张卡 → 碎片 + 银两 |
| POST | `/api/card/lock` | `{rid, cardUid, locked}` | 锁定/解锁（`locked` 布尔） |

### 4.2 WS 号段（`WsCmd` 新增）

```java
/** 波 4 卡牌养成号段：1250~1259（预览 1250 / 升星 1251 / 突破 1252 / 合成 1253 / 分解 1254 / 锁定 1255）。 */
public static final int CARD_GROWTH_BASE = 1250;
```

- **WS 号段只登记、不实现**（与波 2/波 3 的做法一致：`ARENA_*`/`COMMERCIAL_BASE` 都是先占号段）；
  proto 冻结评审时再逐个落地，避免「先占后废」。
- 客户端这波只对接 REST；`card_uid` / `roleId` 等字段名与 REST 保持一致。

### 4.3 响应口径

- 所有写接口统一返回：`{ cardUid, star, breakthrough, balances, power }`（`power` = 刷新后的玩家战力，与 `CardService.upgrade` 同款）。
- 合成返回额外带 `newCardUid`（新卡实例 id）与 `roleId`。
- 分解返回额外带 `gain`（碎片/银两各多少）。
- **花费一律服务端下发**（铁律：养成数值客户端一律不自算）。

---

## 5. 数值算法

### 5.1 升星

```
1. 读卡：card_uid + player_id 归属校验（拿不到 → 「卡不存在或不属于当前玩家」）
2. star >= const.card.max_star → 拒绝（已达星级上限）
3. 查 card-growth[roleId].starCost[star] → {shards, silver}
4. settle 扣：silver × -1、shardKey × -shards（同一笔，reason=CARD_STAR）
5. UPDATE player_card SET star = star + 1 WHERE card_uid=? AND player_id=? AND star = 旧值
   → 影响行数 != 1 则回滚（并发保护，同 CardService.upgrade 的写法）
6. 刷新战力（refreshPlayerPower）并回包
```

### 5.2 突破

```
同升星，差别三处：
- 消耗项多一个 itemKey（突破石），来自 breakthroughCost[breakthrough]
- 字段是 breakthrough 不是 star
- 突破**不解锁等级段**：const 描述里的「解锁新的等级段」需要内容线补 const（本期无口径，不实现），
  本期突破只给属性加成（breakthrough_attr_pct）与后续技能位预留（不实现）
```

> **待内容线补口径**：突破是否提高等级上限？若要，需要新增 const（例如 `card.breakthrough_level_step`）。
> 在内容线给出之前，服务端**不猜数字**，突破只加属性。

### 5.3 碎片合成

```
1. composeCost.shards 个碎片 → 建 1 张新卡实例（role_id = 请求的 roleId，level=1, star=0, breakthrough=0）
2. 扣碎片（reason=CARD_COMPOSE）
3. 新卡落 player_card（player_id, server_id, role_id）——与 PlayerInitService 建卡同一套字段
4. 合成出的卡**不占用**，可立即上阵
```

- 合成**指定武将**（`roleId` 必填），不做随机池：MVP 没有「碎片池随机」的表，且随机会让「碎片换指定卡」这个最基本的需求无法表达。

### 5.4 分解

```
返还碎片 = decompose.shards + decompose.shardsPerStar × star
返还银两 = decompose.silver
```

拦截顺序（任一命中即拒绝，**不扣任何东西**）：

1. `locked=1` → 「已锁定的卡不能分解」
2. 在 `formation.slots_json` 里（主线阵容 + 其它阵容类型） → 「上阵中的卡不能分解，请先撤下」
3. 是某玩家君主的 `linked_card_uid` → 「君主链接的卡不能分解」
4. 是君主卡行（`roleType=LORD`）→ 君主卡本来就不在卡池，不会有，但防御性拦截

---

## 6. 接入点清单

| 接入点 | 改法 |
| --- | --- |
| `LineupService.member()`（`:213-221`） | 读卡的 `star` / `breakthrough`，按 §2.2 口径加成后再进 `RawUnit` |
| `LineupService.cardMember()`（`:170-189`） | SELECT 补 `star, breakthrough` 两列 |
| `LineupService.lordMember()`（`:197-211`） | 君主卡 star 恒 0，**不加成**（君主有自己的突破字段） |
| `PowerCalculator` | **不改**（吃同一份 UnitDef，自动跟随） |
| `CardController` | 新增 5 个 POST + 1 个 GET |
| `WsCmd` | 新增 `CARD_GROWTH_BASE = 1250` |
| `ConfigLoader` / `SharedConfig` | 新增可选表 `card-growth` |
| `ConfigValidator` | 新增 `validateCardGrowth`（V1~V8） |
| `SettleService` | 新增 4 个 reason 常量 |
| `PlayerInitService` | 合成建卡复用它的 INSERT（`:184`） |

---

## 7. 负向用例（逐条要写成测试）

| # | 场景 | 期望 |
| --- | --- | --- |
| N1 | 星级已到 `max_star` 再升星 | 业务错误「已达星级上限 5」，**不扣碎片不扣银两** |
| N2 | 碎片不足 | 业务错误「碎片不足」，余额不变 |
| N3 | 银两不足 | 业务错误「银两不足」，碎片不变 |
| N4 | 同一 rid 重放升星 | 返回同一结果，**只扣一次** |
| N5 | 并发升星（两个请求同一卡） | 只成功一次，另一个报「卡牌星级已被其它请求修改」 |
| N6 | 重复锁定同一张卡 | 幂等：第二次返回当前状态，不报错也不重复扣 |
| N7 | 分解已上阵的卡 | 拒绝，**不返还碎片** |
| N8 | 分解已锁定的卡 | 拒绝 |
| N9 | 分解君主链接的卡 | 拒绝 |
| N10 | 合成碎片不足 | 拒绝，**不建卡**（库里不留半张卡） |
| N11 | 突破到 `max_breakthrough` | 拒绝 |
| N12 | 对别人的卡操作 | 「卡不存在或不属于当前玩家」，不泄露卡信息 |
| N13 | 对君主卡行养成 | 拒绝 |
| N14 | 配置表缺失时调用养成接口 | 业务错误「卡牌养成未开放」，**不 500** |

---

## 8. 内容线要做什么

| # | 事项 | 说明 |
| --- | --- | --- |
| C1 | 出 `shared-config/card-growth.json` | 每个武将卡一行（62 行左右，君主/怪物行不出） |
| C2 | 碎片道具注册 | 在 `item-proposal.json` 里登记 `shard.card<roleId>`（部位写 `NONE`），并给 `nameTerm` |
| C3 | 突破石道具注册 | `item.breakthrough.stone`（key 由内容线定，服务端只认表里写的） |
| C4 | 碎片掉落挂进 `drop.json` | 副本掉落里加碎片项（key 必须在册） |
| C5 | 裁决星级上限口径 | `const.card.max_star` 现值 5 vs DB 注释 0~6 vs 任务书 0~6 |
| C6 | 裁决突破是否提高等级上限 | 若要，给 const 新 key；不给就只加属性 |
| C7 | 词条 | 碎片名/分解产出文案走 `term.json`（铁律 8：数值表不写字面量） |
| C8 | **`card-growth.json` 登记进 `version.json`** | 登记到 `tables`（行数门禁按登记值核对） |
| C9 | **`sqlVersion` 与迁移同进** | 服务端已提 `V25__wave4_equip.sql`（同波），`version.json` 的 `sqlVersion` 已由 24 提到 25；部署时必须一起上 |

---

## 9. 兼容与回退

- `card-growth.json` **不存在时**，养成接口返回业务错误「卡牌养成未开放」，其余卡牌功能（列表/升级）完全不受影响。
- `player_card` **不新增列**（star/breakthrough/locked 早就有），**本单不产生数据库迁移**。
- 旧客户端不认识新字段时忽略即可（`star`/`breakthrough` 早已在 WS 回包里）。

---

## 10. 风险

| # | 风险 | 处置 |
| --- | --- | --- |
| R1 | 星级上限三处口径不一致（5 / 6 / 6） | 服务端读 const，不硬编码；由内容线裁决后改 const |
| R2 | 碎片 key 命名与内容线不一致 | 本单约定 `shard.card<roleId>`，内容线照办；服务端只认表里写的 key，不拼字符串 |
| R3 | 碎片进 `player_item` 后与装备/其它道具混在一张表 | 背包按 `item_key` 前缀分组展示，MVP 不做背包分区 |
| R4 | 属性加成改了战斗数值 → 墙位验收基线可能变 | 星级/突破默认 0，**现有账号行为逐字节不变**；只有主动养成后数值变 |
| R5 | 分解返还碎片 → 碎片产出与消耗自洽 | 返还量由内容线表定，服务端不参与配平 |
| R6 | 「上阵卡不可分解」要查所有阵容类型 | `formation` 表按 `type` 分类型存，服务端遍历全部 type 查 |

---

## 11. 验收判据

| # | 判据 |
| --- | --- | --- |
| A1 | `mvn -pl game-server test` 全绿，含本单 N1~N14 全部负向用例 |
| A2 | 升星后：卡 `star` +1、碎片与银两按表扣、战力随属性上升 |
| A3 | 属性口径核对：加成后属性 = 等级属性 ×(1+12%×star)×(1+8%×breakthrough)（万分比整数一次算完） |
| A4 | 幂等：同一 rid 调两次，资产只变动一次 |
| A5 | 并发：同一卡并发升星，只成功一次 |
| A6 | 配置表缺失时接口返回业务错误而非 500 |
| A7 | `git branch --contains <commit>` 仅含 `2a-wave4` |

---

## 附录：术语

| 词 | 含义 |
| --- | --- |
| 卡实例 | `player_card` 一行 = 一张具体的卡（同 role 可以有很多张） |
| 碎片 | 道具，key `shard.card<roleId>`，用于合成与升星 |
| 升星 | `star+1`，每星 +12% 战斗属性 |
| 突破 | `breakthrough+1`，每阶 +8% 战斗属性 |
| 锁定 | `locked=1`，防误分解 |
<!--WAVE4-CONTRACT-PART2-->