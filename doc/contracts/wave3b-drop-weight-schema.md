# 铁杆三国 · DropDef 掉落权重 schema 提单（Wave 3B）

> **日期**：2026-11-29
> **状态**：待评审（本轮只出提单，不改代码）
> **分支**：`2a-wave3b-w4`（基线 `2a-wave3b` = main `af019c9`）
> **范围**：只定义掉落表的 schema、抽取语义、随机口径、校验规则与接入方案。
> **不在本轮**：不改 `serve/**`、不改 `shared-config/**`、不加迁移文件、不写抽取器代码。

---

## 目录

- [0. 本提单要解决的问题](#0-本提单要解决的问题)
- [1. 现状（带 file:line 证据）](#1-现状带-fileline-证据)
  - [1.1 DropDef / Item 的当前形状](#11-dropdef--item-的当前形状)
  - [1.2 drop 表的解析路径](#12-drop-表的解析路径)
  - [1.3 validateDrops 的现有规则](#13-validatedrops-的现有规则)
  - [1.4 掉落消费点全清单](#14-掉落消费点全清单)
  - [1.5 没有权重意味着什么](#15-没有权重意味着什么)
- [2. 新 schema](#2-新-schema)
  - [2.1 JSON 形状与字段表](#21-json-形状与字段表)
  - [2.2 Java 模型（向后兼容）](#22-java-模型向后兼容)
  - [2.3 Jackson 行为（老行会得到什么）](#23-jackson-行为老行会得到什么)
  - [2.4 抽取语义（写死版）](#24-抽取语义写死版)
- [3. 随机数口径](#3-随机数口径)
- [4. 校验规则](#4-校验规则)
- [5. 接入点清单](#5-接入点清单)
- [6. 内容线要做什么](#6-内容线要做什么)
- [7. 兼容与回退](#7-兼容与回退)
- [8. 风险](#8-风险)
- [9. 验收判据](#9-验收判据)
- [10. 分期](#10-分期)
- [附录 A：drop 号段 → 用途对照](#附录-adrop-号段--用途对照)
- [附录 B：术语](#附录-b术语)

---

## 0. 本提单要解决的问题

```
MVP 只有固定掉落；概率掉落届时给 Item 加权重字段，不另开表。
```
—— `serve/config-loader/src/main/java/com/game/config/DropDef.java:8`（该文件自己的 javadoc）

本提单把这句话落成可照着写代码的粒度：**JSON 形状、Java 模型、抽取语义、随机口径、校验规则、接入方案、分期**。

一句话结论：**掉落表加一个可选的 `groups`（权重组）字段，老行零改动；抽取走一个单一入口 `DropRoller`，用 `DeterministicRandom` 派生种子保证可复现。**

---

## 1. 现状（带 file:line 证据）

### 1.1 DropDef / Item 的当前形状

```java
// serve/config-loader/src/main/java/com/game/config/DropDef.java:11
public record DropDef(int id, List<Item> items) {
    public record Item(String key, long count) {   // :13
    }
}
```

| 事实 | 证据 |
| --- | --- |
| `DropDef` 只有两个字段：`id` + `items` | `DropDef.java:11` |
| `Item` 只有两个字段：`key` + `count`（`count` 是 `long`） | `DropDef.java:14` |
| **没有** `@JsonIgnoreProperties`（对比 `ItemDef.java:24` 有） | `DropDef.java:1-15` |
| 掉落只由服务端结算，客户端只展示 | `DropDef.java:9` |
| 掉落表是 `shared-config/drop.json`，当前 **254 行** | `shared-config/drop.json` |
| 资源 key 唯一定义处：`coin/silver/stamina/diamond` | `serve/config-loader/src/main/java/com/game/config/ItemKeys.java:16-23` |
| 道具注册表：表名 `item`、文件名 `item-proposal.json`（故意不同名） | `serve/config-loader/src/main/java/com/game/config/ItemDef.java:13-19`、`ConfigLoader.java:54-56` |

### 1.2 drop 表的解析路径

```
shared-config/drop.json
  └─ ConfigLoader.load()                    ConfigLoader.java:52-53
       └─ readTable(dir, "drop.json", DropDef.class)      ConfigLoader.java:146-148
            └─ mapper.readValue(..., TableDef<DropDef>)  ConfigLoader.java:147
                 └─ byInt(..., DropDef::id)  重复 id 直接抛   ConfigLoader.java:116-126
       └─ new SharedConfig(..., drops, ...)  ConfigLoader.java:67-77
       └─ validator.validate(config, version)  ConfigLoader.java:77-85
```

**关键：`ObjectMapper` 的构造方式**

```java
// serve/config-loader/src/main/java/com/game/config/ConfigLoader.java:24
private final ObjectMapper mapper = JsonMapper.builder().build();
```

`ConfigLoader.java:18-21` 的 javadoc 把这一点写死了：

> Jackson 保持严格模式：配置里出现 POJO 里没有的字段直接解析失败。策划把 `coolDown` 拼成 `cooldown` 这类错误，必须在启动时炸出来。

也就是说 **`FAIL_ON_UNKNOWN_PROPERTIES` 是开启的**（Jackson 默认值），而 `DropDef` 没有 `@JsonIgnoreProperties(ignoreUnknown = true)`。
**直接后果：内容线一旦在 `drop.json` 里写了 `groups`，而服务端 schema 还没上线，服务端启动直接炸（`UnrecognizedPropertyException`）。** 详见 §8 风险 7。

取值入口只有一个：

```java
// serve/config-loader/src/main/java/com/game/config/SharedConfig.java:486
public List<DropDef.Item> dropItems(int dropId) {
    if (dropId == StageDef.NONE) { return List.of(); }      // :487-489
    DropDef d = drops.get(dropId);                          // :490
    if (d == null) { throw new ConfigValidationException("drop id 不存在: " + dropId); }  // :491-493
    return d.items();                                      // :494
}
```

注意：**没有 `SharedConfig.drop(int dropId)` 取整行的入口**。第 2 期的抽取器需要整行（含 `groups`），必须新增这个方法；`dropItems()` 保留不动（大量调用点 + 测试依赖它）。

### 1.3 validateDrops 的现有规则

```java
// serve/config-loader/src/main/java/com/game/config/ConfigValidator.java:1507-1541
private void validateDrops(List<String> errors, SharedConfig cfg) {
    for (DropDef d : cfg.drops().values()) {
        String at = "drop id=" + d.id();
        if (d.id() <= 0) { errors.add(at + ": id 必须为正数（0 保留给「无掉落」）"); }   // :1510-1512
        if (d.items() == null || d.items().isEmpty()) {                                  // :1513-1516
            errors.add(at + ": items 不能为空——没有东西的掉落请直接在引用处写 0");
            continue;
        }
        Set<String> seen = new java.util.HashSet<>();
        for (DropDef.Item it : d.items()) {
            if (!oneOf(ItemKeys.CURRENCIES, it.key())) {                                  // :1523
                ItemDef item = cfg.items().get(it.key());                                 // :1524
                if (item == null) {
                    errors.add(at + ": key=" + it.key() + " 既不是货币（...），也没有在道具注册表"
                            + "（item 表）里注册——玩家会领到一个不存在的道具");           // :1526-1528
                } else if (cfg.terms().get(item.nameTerm()) == null) {
                    errors.add(at + ": key=" + it.key() + " 的 nameTerm=" + ... + " 在 term.json 里不存在");  // :1529-1532
                }
            }
            if (it.count() <= 0) {                                                       // :1534-1536
                errors.add(at + ": key=" + it.key() + " 的 count 必须为正，实际 " + it.count());
            }
            if (it.key() != null && !seen.add(it.key())) {                               // :1537-1539
                errors.add(at + ": key=" + it.key() + " 重复出现，请合并成一条");
            }
        }
    }
}
```

归纳成 5 条：

| # | 规则 | 位置 |
| --- | --- | --- |
| R1 | `id > 0`（0 保留给「无掉落」） | `:1510` |
| R2 | `items` 非空 | `:1513` |
| R3 | `key` 必须在 `ItemKeys.CURRENCIES`（coin/silver/stamina/diamond）**或** 道具注册表 `item` 里，且道具的 `nameTerm` 可解析 | `:1523-1533` |
| R4 | `count > 0` | `:1534` |
| R5 | 同一行内 `key` 不重复 | `:1537` |

### 1.4 掉落消费点全清单

**下面这张表是本提单最重要的产出之一。** 现在把 `DropDef.items` 变成 `SettleService.Change`（或响应里的 `rewards`）的地方一共有 **14 处「drop 项 → Change」转换点**，散落在 **11 个类**里。

#### A. 真正「发资产」的转换点（14 处）

| # | 文件:行 | 业务 | 职责 |
| --- | --- | --- | --- |
| 1 | `serve/game-server/src/main/java/com/game/biz/BattleService.java:113-116` | 主线推关通关 | 胜利时把 `rewardsOf` 的结果逐项转 `Change` 并结算（体力 + 奖励同一笔） |
| 2 | `serve/game-server/src/main/java/com/game/biz/BattleService.java:248` | 波 1 玩法（副本/塔/Boss 复用） | 把 `Wave1BattleRequest.rewards` 转 `Change` |
| 3 | `serve/game-server/src/main/java/com/game/biz/BattleService.java:336` | 主线扫荡 | `config.dropItems(stage.dropId())` × 次数 |
| 4 | `serve/game-server/src/main/java/com/game/wave1/dungeon/DungeonService.java:361` | 副本扫荡 | `dropItems(tier.dropId())` × 次数 |
| 5 | `serve/game-server/src/main/java/com/game/wave1/dungeon/DungeonService.java:244`（合并在 `:562-575`） | 副本挑战 | `rewardsOf` 把首通 drop + 常规 drop **按 key 合并**（全项目唯一做合并的地方，`:565-574`） |
| 6 | `serve/game-server/src/main/java/com/game/biz/IdleService.java:249-253` | 挂机收益 | `perHour` × 秒数 / 3600 向下取整，为 0 的项不进结算 |
| 7 | `serve/game-server/src/main/java/com/game/biz/TaskService.java:85` | 通用任务领取 | `config.dropItems(t.dropId())` 转 `Change` |
| 8 | `serve/game-server/src/main/java/com/game/wave1/signin/SigninService.java:174`、`:273`、`:501` | 签到 / 补签 | `dropItems(day.dropId())` → `changes()` |
| 9 | `serve/game-server/src/main/java/com/game/wave1/daily/DailyTaskService.java:144`、`:233` | 每日任务 | `dropItems(t.dropId())` → `changes()` |
| 10 | `serve/game-server/src/main/java/com/game/wave1/achievement/AchievementService.java:115`、`:185` | 成就 | `dropItems(a.dropId())` → `changes()` |
| 11 | `serve/game-server/src/main/java/com/game/wave1/activity/ActivityBoxService.java:115`、`:207` | 活跃度宝箱 | `dropItems(box.dropId())` → `changes()` |
| 12 | `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossService.java:265`、`:396`、`:511` | 世界 Boss 参与奖励 | `grantedItems(participateDropId)` → `grantRewards` |
| 13 | `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossRankSettler.java:307`、`:322` | 世界 Boss 排名结算 | `rankDropIds[rank-1]` → `Change`（**无客户端 rid**，用合成 rid） |
| 14 | `serve/game-server/src/main/java/com/game/wave2/mail/MailService.java:305`、`:406` | 邮件附件领取 | `requireRewards(dropId)` → `changes()` |
| 15 | `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialService.java:327`、`:692` | 商业化发货 | `requireRewards(p.dropId())` → `changes()` |
| 16 | `serve/game-server/src/main/java/com/game/wave2/activity/SevenDayActivity.java:207`、`:305` | 七日目标 | `requireRewards(t.dropId())` → `changes()` |
| 17 | `serve/game-server/src/main/java/com/game/wave2/arena/ArenaService.java:377`、`:414`、`:425` | 擂台胜负奖励 | `winDropId` / `loseDropId` → `Change` |
| 18 | `serve/game-server/src/main/java/com/game/wave2/arena/ArenaSeasonService.java:238`、`:242` | 赛季名次奖励 | `seasonRewardDropIds[tier]` → `Change`（合成 rid `"ARENA_SEASON_"+seasonId+"_"+playerId`，`:247`） |

（上表编号按「业务入口」列，转换点实际 14 处 `new SettleService.Change(it.key(), ...)` 落在 drop 数据上的位置；体力扣减、抽卡消耗等非 drop 来源的 `Change` 不计入。）

#### B. 只读 / 展示，不发资产的消费点

| 文件:行 | 职责 |
| --- | --- |
| `serve/game-server/src/main/java/com/game/biz/BattleService.java:470-476` | `rewardsOf`：首通 drop + 常规 drop 拼接（**不做合并**，同 key 会出现两条） |
| `serve/game-server/src/main/java/com/game/biz/BattleService.java:515-517` | `toResponse`：把 `rewards` 摊成响应里的 `rewards` 数组 |
| `serve/game-server/src/main/java/com/game/wave1/tower/TowerService.java:224` | 试炼塔：`floorFrom` 把 `dropItems(f.dropId())` 塞进 `FloorDef.rewards`（`:118`），交给 `BattleService` 的波 1 玩法链路结算 |
| `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialService.java:176`、`:677` | 商品列表的 `previewRewards`（坏配置时按无奖励展示，不拖挂列表） |
| `serve/game-server/src/main/java/com/game/wave2/mail/MailService.java:391` | 邮件列表的附件预览 `previewRewards` |
| `serve/game-server/src/main/java/com/game/wave1/dungeon/DungeonService.java:177-178` | 副本列表的常规 / 首通奖励预览 |
| `serve/game-server/src/main/java/com/game/wiz*/*` `WsCommandRouter.java:796/920/1172/1246/1289/1392` | **纯传输层**：把 `dropId` 当 protobuf 字段透传，**不读 `DropDef`**，改 schema 不需要动它 |

#### C. 校验 / 取值层

| 文件:行 | 职责 |
| --- | --- |
| `serve/config-loader/src/main/java/com/game/config/ConfigValidator.java:1507-1541` | `validateDrops`（规则见 §1.3） |
| `serve/config-loader/src/main/java/com/game/config/ConfigValidator.java:1646-1649` | 关卡引用的 `firstDropId/dropId/idleDropId` 必须存在于 drop 表 |
| `serve/config-loader/src/main/java/com/game/config/ConfigValidator.java:547-549` | 任务引用的 `dropId` 必须存在 |
| `serve/config-loader/src/main/java/com/game/config/SharedConfig.java:486-494` | `dropItems()` 唯一取值入口 |

#### D. 需求清单点名的 7 类入口 —— 覆盖情况

| 类别 | 接入点 | 状态 |
| --- | --- | --- |
| 战斗通关奖励 | `BattleService.java:113-116`、`DungeonService.java:244`、`TowerService.java:224` | ✅ |
| 商业化发货 | `CommercialService.java:327`、`:692` | ✅ |
| 挂机收益 | `IdleService.java:242-262` | ✅ |
| 邮件附件 | `MailService.java:305`、`:406` | ✅ |
| 签到 / 活动奖励 | `SigninService.java:174/273/501`、`DailyTaskService.java:233`、`AchievementService.java:185`、`ActivityBoxService.java:207`、`SevenDayActivity.java:305` | ✅ |
| GM 发奖 | **不存在生产接入点** | ⚠️ 见下 |
| 扫荡 | `BattleService.java:336`、`DungeonService.java:361` | ✅ |

**关于 GM 发奖**：`SettleService.REASON_GM_GRANT`（`SettleService.java:47`）**只出现在测试代码里**——
`serve/game-server/src/test/java/com/game/biz/SettleServiceIntegrationTest.java:82`、`:97`、`:159`、
`serve/game-server/src/test/java/com/game/biz/CardPowerIntegrationTest.java:134`。
`serve/game-server/src/main/java/com/game/**` 下**没有任何 GM controller / gm 包**（全量文件清单里只有 `controller/` 与 `wave1|wave2/`）。
→ **本轮没有 GM 接入点可改，也不新建。** 若将来加 GM 发奖，**不要**接权重：GM 是「按人指定发多少」，随机会直接毁掉排障口径。

**另外两个不接的点**：

- `GachaService.java:126`（抽卡）：抽卡有**自己的一套权重机制**（`ConfigValidator.validateGachas`，`:1544+` 已经在校验权重和、保底稀有度）。抽卡**不走 drop**，本提单也不把 drop 权重接到抽卡上。
- `CardService.java:68`（卡牌升级消耗）、`SigninService.java:295`（补签扣银两）：是**消耗**不是掉落。

#### E. 现状的结构性问题（为什么必须做单一抽取入口）

**「drop 项 → Change」的转换逻辑被复制了 7 份几乎一样的私有方法**：

| 私有方法 | 位置 |
| --- | --- |
| `changes(List<DropDef.Item>, String where)` | `CommercialService.java:684`、`MailService.java:398`、`SevenDayActivity.java:297`、`SigninService.java:490`、`DailyTaskService.java:222`、`AchievementService.java:174`、`ActivityBoxService.java:196` |
| `rewardRows(List<DropDef.Item>)` | 同上 7 处 + `BattleService.java:515`、`DungeonService.java:732`、`IdleService.java:258`、`WorldBossService.java:659`、`ArenaService.java:1047` |

这些副本**几乎逐字相同**，且各自做了**同样的判断**（`count <= 0` → 抛 `CONFIG_VERSION_MISMATCH`）。
如果概率抽取也在这 7 处各写一遍，规则一定会漂：同一份 drop 在战斗里发 100 银两、在邮件里发 50，客诉没法解释。
**→ 必须有单一抽取入口。见 §5。**

### 1.5 没有权重意味着什么

现在掉落是**「必掉固定份数」**：`items` 里每一项都必然进结算，`count` 是确定的正整数。

**唯一的概率近似手段是「开多个 drop 行」**——比如想要「70% 银两 / 30% 元宝」，配不出；只能拆成 `drop A = 银两`、`drop B = 元宝`，然后在业务代码里自己抽决定发哪一行。这带来三个问题：

1. **概率逻辑被推到 14 个业务点里**（就是 §1.4 那张表），每个点各写一遍「抽哪个 drop 行」，规则必然漂。
2. **drop 行是共享资源**：`drop.json` 里 `9911` 同时被 `commercial.json`（首充商品，`commercial.json:5-6`）和 `seven-day.json`（第 1 天目标，`seven-day.json:5`）引用。拆行会让「一行 = 一个含义」彻底破掉。
3. **数量区间表达不了**：`min~max` 随机数量今天没有任何表达方式。

**本提单的方案**：在同一个 drop 行内加**权重组**，组内按万分比互斥抽取、命中后给固定数或区间数。老行零改动。

---

## 2. 新 schema

### 2.1 JSON 形状与字段表

```json
{
  "id": 9901,
  "items": [ {"key": "coin", "count": 100} ],
  "groups": [
    { "name": "A",
      "entries": [
        {"key": "silver", "count": 0, "odds": 7000, "min": 100, "max": 300},
        {"key": "diamond", "count": 0, "odds": 2000, "min": 1, "max": 1}
      ]
    }
  ]
}
```

#### 顶层字段

| 字段 | 类型 | 可省 | 缺省值 | 约束 |
| --- | --- | --- | --- | --- |
| `id` | int | **否** | — | `> 0`；全表唯一（`ConfigLoader.byInt` 查重，`ConfigLoader.java:116-126`） |
| `items` | array<object> | **否**（但可为空数组） | — | 固定掉落，**必掉**。规则沿用 §1.3 的 R3/R4/R5。**`items` 与 `groups` 不能同时为空**（规则放宽，见 §4 规则 C2） |
| `groups` | array<object> | **是** | `[]`（**必须归一，见 §2.3**） | 权重组。每个组独立抽一次 |

#### `groups[]` 字段

| 字段 | 类型 | 可省 | 缺省值 | 约束 |
| --- | --- | --- | --- | --- |
| `name` | string | **否** | — | 非空；**同一个 drop 内唯一**（§4 规则 C3）。只用于报错定位与分组展示，不参与随机 |
| `entries` | array<object> | **否** | — | 非空（§4 规则 C4） |

#### `groups[].entries[]` 字段

| 字段 | 类型 | 可省 | 缺省值 | 约束 |
| --- | --- | --- | --- | --- |
| `key` | string | **否** | — | 与 `items` 同一套规则：必须在 `ItemKeys.CURRENCIES` 或道具注册表（§4 规则 C10） |
| `count` | long | 是 | `0` | `≥ 0`。**只在 `min == 0 && max == 0` 时使用**（此时必须 `> 0`，否则这条 entry 命中了也发不出东西 → §4 规则 C8） |
| `odds` | int | 是 | `0` | **entry 存在即概率项，`odds` 必填且 `∈ [1, 10000]`**（§4 规则 C5） |
| `min` | int | 是 | `0` | `≥ 0`；数量区间下界 |
| `max` | int | 是 | `0` | `≥ 0`；数量区间上界；**`max > 0` 时才是区间模式**；`min ≤ max`（§4 规则 C7） |

#### 语义速查

| 写法 | 含义 |
| --- | --- |
| `{"key":"silver","count":100,"odds":10000}` | 必掉 100 银两（占满整组） |
| `{"key":"silver","count":0,"odds":7000,"min":100,"max":300}` | 70% 概率掉 100~300 银两（均匀） |
| `{"key":"diamond","count":0,"odds":2000,"min":1,"max":1}` | 20% 概率掉 1 元宝 |
| `{"key":"coin","count":50,"odds":3000}` | 30% 概率掉固定 50 铜钱 |
| `{"key":"coin","count":50,"odds":3000,"min":1}` | **非法**（`min>0` 但 `max==0`，见 §2.4 与 §4 规则 C6） |

### 2.2 Java 模型（向后兼容）

```java
// serve/config-loader/src/main/java/com/game/config/DropDef.java（改后）
package com.game.config;

import java.util.List;

public record DropDef(int id, List<Item> items, List<Group> groups) {

    /**
     * 归一：Jackson 对「字段缺失」的集合类型给的是 {@code null}，不是空列表。
     * 这里必须兜住，否则任何 {@code d.groups().isEmpty()} 都会 NPE。
     */
    public DropDef {
        items = items == null ? List.of() : items;
        groups = groups == null ? List.of() : groups;
    }

    /** 老构造器保留：现网所有 {@code new DropDef(id, items)} 调用点靠它编译。 */
    public DropDef(int id, List<Item> items) {
        this(id, items, List.of());
    }

    public record Item(String key, long count, int odds, int min, int max) {
        /** 老构造器保留。 */
        public Item(String key, long count) {
            this(key, count, 0, 0, 0);
        }
    }

    public record Group(String name, List<Item> entries) {
        public Group {
            entries = entries == null ? List.of() : entries;
        }
    }
}
```

**必须保留的两个旧构造器**，理由见 §8 风险 9：仓库里现有 **2 处** `new DropDef(...)` / `new DropDef.Item(...)` 调用点，
删掉任一个就编译不过：

| 调用点 | 代码 |
| --- | --- |
| `serve/config-loader/src/test/java/com/game/config/SharedConfigTest.java:1095` | `new DropDef(9001, List.of(new DropDef.Item("magic_sword", 1)))` |
| `serve/game-server/src/main/java/com/game/wave1/dungeon/DungeonService.java:574` | `new DropDef.Item(e.getKey(), e.getValue())` |

#### 为什么要「归一 null」而不是「防御性拷贝」

**不要用 `List.copyOf(...)`**：`List.copyOf` 对含 `null` 元素的列表会直接抛 `NullPointerException`。
而现状下 `null` 元素是可能流到这里的——商业化 / 邮件 / 七日目标三处都写了 `it == null` 的防御判断
（`CommercialService.java:687`、`MailService.java:401`、`SevenDayActivity.java:300`）。
换成 `List.copyOf` 会把「校验器给出一句能看懂的话」变成「解析期 NPE」。
→ 结论：**只做 `null → List.of()` 归一，不做拷贝**；`null` 元素的检查交给校验器（新增规则 C12）。

#### 归一后老行的行为

老行（JSON 里没有 `groups`）解析结果：**`groups() == List.of()`**（空列表，不是 `null`），`items()` 与今天完全一致。
→ **§2.4 的语义在老行上退化成「只发 items」，与今天逐字节一致。**

### 2.3 Jackson 行为（老行会得到什么）

`ConfigLoader.java:24` 的 `JsonMapper.builder().build()` 是 **严格模式**（`FAIL_ON_UNKNOWN_PROPERTIES` 默认开），
`ConfigLoader.java:18-21` 的 javadoc 明写这是有意的。所以：

| 情形 | Jackson 行为 | 结论 |
| --- | --- | --- |
| JSON 缺 `groups` | record 的 `List` 组件拿到 **`null`**（**不是空列表**） | ⚠️ **必须归一**，否则 `d.groups().isEmpty()` 直接 NPE |
| JSON 缺 `odds` / `min` / `max` | 基本类型 `int` 缺省 **`0`** | ✅ 符合预期：`odds=0` 表示「没配权重」，校验器会报错（§4 C5） |
| JSON 缺 `count` | 基本类型 `long` 缺省 **`0`** | 固定 `items` 里会被 R4（`count>0`）拦下 |
| JSON 缺 `items` | `null` → 归一成 `List.of()` | ✅ 被「items 与 groups 不能同时为空」拦下（§4 C2）；**错误文案仍然是「items 不能为空」这一条**，不新增文案 |
| `groups[].entries` 缺失 | `null` → `Group` 紧凑构造器归一成 `List.of()` | 被「entries 非空」拦下（§4 C4） |
| JSON 里有 `groups` 但 schema 未上线 | **`UnrecognizedPropertyException`，解析失败** | ⚠️ **schema 与内容表必须同批上线**（§8 风险 7） |
| JSON 里有 schema 不认识的字段 | 同上，解析失败 | 这是**有意**的：策划把 `odds` 写成 `weight` 必须当场炸，不能悄悄用默认值跑一整个版本（`ConfigLoader.java:18-21`） |

**`ObjectMapper` 需要调整吗？——不需要。**

理由：

1. `ItemDef` 有 `@JsonIgnoreProperties(ignoreUnknown = true)`（`ItemDef.java:24`）、`SevenDayActivity` 也有（`SevenDayActivity.java:90`、`:96`），但 `DropDef` **没有**。这不是遗漏，是**故意的严格**：掉落表是要公示概率的表，多一个字段就可能多一种玩家看得到的语义。
2. 放宽 `FAIL_ON_UNKNOWN_PROPERTIES` 会让「服务端还没上线权重 schema、内容线已经填了 `groups`」变成**静默不生效**——玩家看到的概率公示与实际发奖不符，且没有任何报错能指向它。这是本项目最忌讳的一类事故（`ConfigLoader.java:18-21` 的原话）。
3. 正确做法是**让 schema 带上字段**，而不是让解析器变宽松。

**唯一需要注意的是顺序**：服务端 schema 先合，导表门禁再放行，内容线最后填表。§6.3 给了顺序表。

### 2.4 抽取语义（写死版）

> 以下 8 条是**规范**，不是建议。实现与评审都按这 8 条走。

**S1 · 固定 `items` 永远必掉。**
`items` 里的每一项、每一个 `count`，无论 `groups` 抽成什么样，都**必然**进结算。
固定掉落与权重组**互不影响**：概率组的未命中不会让固定项少发。

**S2 · 组与组之间：各自独立抽一次，不是一个全局池。**
每个 `group` 单独抽一次，组与组的结果互不影响。
理由：组独立才能表达「同时中两档」（A 组 = 银两/元宝二选一，B 组 = 额外掉落）。全局池做不到这个。
副作用：**K 个组各自 100% 命中 = 全中**——这是设计语义，不是 bug，但内容线必须知道（§8 风险 5）。

**S3 · 组内：按 `odds`（万分比）互斥抽取。**
算法（顺序即规范，`entries` 按 JSON 数组顺序）：

```
r = random.nextInt(10000)                 // [0, 10000)
cum = 0
for (entry : entries) {                   // 按数组顺序
    cum += entry.odds()
    if (r < cum) { hit = entry; break; }  // 命中且互斥
}
if (hit == null) { /* 未命中：不发任何东西，不报错 */ }
```

**S4 · 组内 `odds` 之和 ≤ 10000，剩余概率 = 未命中。**
`10000 - Σodds` 的那部分概率**不中任何 entry**，**不是错误**、不抛异常、不打日志。
「概率没占满」是合法配置（例如「80% 掉银两，20% 什么都没有」）。
但 **Σodds == 0 是错误**（§4 规则 C6）——那意味着这一组永远不可能命中。

**S5 · 命中后的数量规则（优先级固定，不可换序）。**

| 条件 | 数量 |
| --- | --- |
| `max > 0` | 在 `[min > 0 ? min : 1, max]` 之间**均匀**随机（闭区间） |
| `max == 0 && min > 0` | 数量 = `min`（固定） |
| `max == 0 && min == 0` | 数量 = `count` |

即：**`max > 0` 优先于一切**。`min` 只在 `max > 0` 时充当下界，在 `max == 0` 时充当固定数量。

**S6 · 老行（无 `groups`）行为完全不变。**
`groups()` 为空 → 不做任何抽取 → 只发 `items`。这是**硬回退要求**。

**S7 · 同一个 key 被多次命中时：累加，且最终列表里 key 唯一。**
累加范围包括：
- 同组内多条 entry 命中同一个 key；
- 不同组命中同一个 key；
- 命中的 key 与固定 `items` 里的 key 相同。

**理由**：`SettleService.settle` 自己会合并同 key（`SettleService.java:107-110` 的 `merged.merge(...)`），
但**响应里的 `rewards` 不合并**——`rewardRows` 会把同一 key 输出成两行。
于是「回包显示两行 50 银两」而「实际到账 100 银两」与「回包显示一行 50 银两」两种表现都会出现，
客户端展示与实际到账对不上。
→ **抽取器必须在返回前把同 key 合并成一条（数量累加）**，让「回包 = 到账」逐项相等。

**S8 · 数量为 0 的项不进结果。**
命中的 entry 若算出数量 ≤ 0（只可能 `count=0 && min=0 && max=0`，已被校验器拦下）→ 跳过。
固定 `items` 的 `count > 0` 是硬规则（R4）。
（对照：`SettleService.Change` 拒绝 `delta == 0`，`SettleService.java:77-80`；`IdleService.scaled` 也显式过滤 `n > 0`，`IdleService.java:250-252`。）

**抽取器的输出契约**：返回**已合并、key 唯一、数量确定**的 `List<DropDef.Item>`。
调用方拿到的就是「这次实际要发的东西」，不是期望值。

---

## 3. 随机数口径

### 3.1 必须用确定性随机

**禁止** `Math.random()`、`ThreadLocalRandom`、`new Random()`、`UUID.randomUUID()` 派生。
理由：战报要可复现、验收要可重放、同 rid 重放必须拿到同一份掉落。

`DeterministicRandom` 的 javadoc 把这条写成架构铁律（`serve/sim-core/src/main/java/com/game/sim/DeterministicRandom.java:6-9`）：

> 架构铁律：战斗模拟器内禁止出现 `Math.random()`、`ThreadLocalRandom` 或任何以时间为种子的随机源。

### 3.2 现有 API 与调用点

```java
// serve/sim-core/src/main/java/com/game/sim/DeterministicRandom.java
public DeterministicRandom(long seed)                 // :16   state==0 时兜成 0x9E3779B97F4A7C15L
public long nextLong()                                // :21   xorshift64*
public int nextInt(int bound)                         // :35   [0, bound)
public int nextIntInclusive(int min, int max)         // :46   [min, max] 闭区间
public boolean hit(long pct)                          // :52   万分比判定：nextInt(10000) < pct
public static long deriveSeed(long... factors)        // :62   FNV-1a 变体；返回 0 时兜成 0x9E3779B97F4A7C15L
```

| 调用点 | 用途 |
| --- | --- |
| `serve/game-server/src/main/java/com/game/biz/BattleService.java:99` | 主线战斗种子：`deriveSeed(playerId, stageId, configVersion.hashCode(), lineupHash)` |
| `serve/game-server/src/main/java/com/game/biz/BattleService.java:236` | 波 1 玩法战斗种子：`deriveSeed(playerId, req.battleId(), ...)` |
| `serve/sim-core/src/main/java/com/game/sim/BattleEngine.java:652` | 战斗引擎内部唯一随机源：`new DeterministicRandom(input.seed)` |
| `serve/sim-core/src/main/java/com/game/sim/SkillExecutor.java:181`、`TargetSelector.java:316`、`ConditionEvaluator.java:49` | 战斗内消费 |

**注意 `nextInt` 的实现**（`:35-41`）：取无符号余数 `Long.remainderUnsigned(nextLong() >>> 1, bound)`，
所以 `nextInt(10000)` 落在 `[0, 10000)`，**没有负数、没有偏斜**。直接用它做万分比抽取。

### 3.3 种子派生公式（建议，写死）

```java
long seed = DeterministicRandom.deriveSeed(
    dropId,        // 掉落行 id：不同掉落不同序列
    playerId,      // 玩家：不同玩家不同序列
    sceneCode,     // 领取场景（稳定枚举 int，见 §3.4）
    ridHash,       // 请求 id 的稳定 hash；没有 rid 时用 0
    timesIndex     // 第几次；扫荡 N 次时逐次派生（0..N-1）
);
```

| 因子 | 取值 | 说明 |
| --- | --- | --- |
| `dropId` | drop 行 id | 同一个 drop 被不同入口引用时，靠 `sceneCode` 区分，不靠 `dropId` |
| `playerId` | 玩家 id | 不同玩家的掉落序列必须不同 |
| `sceneCode` | 稳定 int 枚举 | 见 §3.4。**不能**用「业务名字符串的 hashCode」（虽然稳定，但容易在重构时漂） |
| `ridHash` | `(long) rid.hashCode()`，`rid == null` 时用 `0L` | **必须含 rid**，见 §3.5 |
| `timesIndex` | `0` 表示单次；扫荡 N 次时 `0..N-1` | 逐次派生，**不要**「抽一次然后 ×N」 |

**`timesIndex` 为什么重要**：扫荡 N 次如果只抽一次然后乘 N，等于 N 次共用同一份随机结果——
期望值虽然对，但**方差是错的**（玩家要么一次暴击拿到 N 倍，要么全无），而且战报无法逐次对账。
扫荡必须**逐次独立抽取**，每次用不同的 `timesIndex`。

### 3.4 场景码（sceneCode）建议表

固定成 `int` 常量，**写在代码里，不写进配置表**：

| sceneCode | 场景 | 入口 |
| --- | --- | --- |
| 1 | 主线推关 | `BattleService` |
| 2 | 主线扫荡 | `BattleService.sweep` |
| 3 | 副本挑战 | `DungeonService` |
| 4 | 副本扫荡 | `DungeonService.sweep` |
| 5 | 试炼塔 | `TowerService` |
| 6 | 世界 Boss 参与 | `WorldBossService` |
| 7 | 世界 Boss 排名 | `WorldBossRankSettler` |
| 8 | 挂机 | `IdleService` |
| 9 | 商业化发货 | `CommercialService` |
| 10 | 邮件附件 | `MailService` |
| 11 | 签到 | `SigninService` |
| 12 | 每日任务 | `DailyTaskService` |
| 13 | 成就 | `AchievementService` |
| 14 | 活跃度宝箱 | `ActivityBoxService` |
| 15 | 七日目标 | `SevenDayActivity` |
| 16 | 通用任务 | `TaskService` |
| 17 | 擂台单场 | `ArenaService` |
| 18 | 赛季名次 | `ArenaSeasonService` |
| 19 | 排行榜奖励 | `RankService`（若有） |

### 3.5 幂等要求怎么满足

**这是本节最容易出事的地方。** 先把现状的判重机制分清楚：

| 判重机制 | 入口 | 「重放」时会不会重新执行业务体 |
| --- | --- | --- |
| **rid 幂等**（`IdempotentService.claim`） | 战斗、签到、日常、成就、宝箱、任务、七日目标、商业化下单/发货、邮件领取 | ❌ **不会**——命中已有记录时直接回放缓存响应（`IdempotentService.java:95-121`、`CommercialService.java:201-208`） |
| **业务标志位**（`claimed` / `rewarded` 位） | 邮件（`SQL_CLAIM` 0→1，`MailService.java:312`）、商业化（`rewarded` 标志，`CommercialService.java:328-329`）、七日目标（`activity_record.claimed`）、签到/日常/成就/宝箱 | ⚠️ **会**——这些分支里仍会**重新调用** `requireRewards(dropId)`，把结果放进 `out.put("rewards", ...)`（例如 `CommercialService.java:339`、`MailService.java:316`） |
| **合成 rid** | 赛季结算（`"ARENA_SEASON_"+seasonId+"_"+playerId`，`ArenaSeasonService.java:247`）、Boss 排名结算 | ⚠️ 会重跑，但 rid 是确定的 → 种子可复现 |

**结论 1（主路径）：同 rid 重放天然一致。**
`IdempotentService.claim` 命中已有记录 → 直接返回缓存的响应体，**业务体根本不执行** → 掉落不会被重抽。
这覆盖了绝大多数「客户端弱网重发」场景。

**结论 2（种子必须含 rid）：接管重跑也必须一致。**
`IdempotentService.claimExisting` 有一条「处理中超时接管」路径（`IdempotentService.java:102-117`）：
上一笔崩在业务提交与 `complete` 之间时，新请求会**接管并重新执行**业务体。
这时如果种子不含 rid，就会 roll 出**第二份**不同的掉落 → 与第一次的结果对不上 → 战报与奖励对不上。
→ **种子必须含 `ridHash`**（§3.3）。这样「同 rid ⇒ 同种子 ⇒ 同掉落」，接管重跑也一致。

**结论 3（换 rid 重放）：标志位入口目前做不到一致，且这不只是种子问题。**
「换 rid 再领一次」这类场景（`ActivityBoxIntegrationTest.java:93` 已经把它写成了验收断言）：

- 业务**不会**二次发奖（标志位挡住了）——这一点是对的；
- 但**响应里的 `rewards` 会是重新 roll 出来的那一份**，与实际发的那份不同 → **回包显示 ≠ 实际到账**。

要彻底修好，需要**一张「本次发了什么」的记录表**（玩家 + 业务键 + dropId + 发放明细 JSON），
回放时从它读，而不是重新 roll。
→ **这张表需要新增迁移，迁移编号已被别人占用，本轮不排期。列入第 3 期（§10）。**

**结论 4（第 2 期的务实边界）：只对「有 rid 幂等」的入口开权重。**

| 入口 | 第 2 期是否开权重 | 理由 |
| --- | --- | --- |
| 战斗（主线/副本/塔） | ✅ 开 | 有 rid 幂等（`BattleService` 的 `BattleController` / `WsCommandRouter` 都要求 rid） |
| 商业化发货 | ✅ 开 | `mockPay` 走 `idem.claim(rid, EP_MOCK_PAY, playerId)`（`CommercialService.java:284`） |
| 赛季结算 / Boss 排名 | ✅ 开 | 合成 rid 确定 → 种子可复现 |
| 邮件 / 签到 / 日常 / 成就 / 宝箱 / 七日目标 / 任务 / 擂台 | ❌ **第 2 期不开** | 用标志位判重，换 rid 重放会不一致；要等「发放记录表」落地（第 3 期） |
| 挂机 | ❌ **本 schema 不覆盖** | 挂机是**速率**语义，见 §5.3 |
| 扫荡 | ❌ **第 2 期不改** | 语义是「一次通关掉落 × N」，不是「N 次独立抽取」，见 §5.3 |

### 3.6 掉落结果要进战报

**建议**：战斗的战报（`report`）里增加两个字段——`dropSeed`（字符串，long 要转字符串，理由见 `BattleService.java:489-491`：Java long 超出 JS 安全整数范围）与 `dropResults`（本次实际发出的 `[{key, count}]`）。
理由：战报要能独立回答「这场为什么给了 30 银两而不是 300」——没有 seed 与结果，战报只是一份战斗录像，答不了奖励问题。

---

## 4. 校验规则

在 `ConfigValidator.validateDrops`（`ConfigValidator.java:1507`）里加一段 `groups` 校验。
**`items` 段的 R1~R5 一字不改**；新规则另起一段，错误文案分行写。

### 4.1 新规则清单

| # | 规则 | 级别 | 理由 |
| --- | --- | --- | --- |
| C1 | `groups` 的每个 group 的 `name` 非空 | 错误 | 空名字没法定位报错 |
| C2 | `items` 与 `groups` **不能同时为空** | 错误 | 放宽现有 R2（原来是「items 不能为空」）。**纯概率掉落（items 空 + groups 非空）合法** |
| C3 | 同一个 drop 内 group 的 `name` 唯一 | 错误 | 重名会让「这组是哪组」说不清 |
| C4 | `entries` 非空 | 错误 | 空组 = 一个永远不命中的组，等于写错 |
| C5 | 每个 entry 的 `odds ∈ [1, 10000]` | 错误 | `odds=0` 等于「没填权重」，而 entry 存在即概率项 |
| C6 | 组内 `Σodds ≤ 10000`；**`Σodds == 0` 单独报错** | 错误 | 和 > 10000 → 溢出，最后一项概率虚高；和 = 0 → 这一组永远不可能命中（玩家永远拿不到，且没报错） |
| C6b | 组内 `Σodds == 10000` | **警告** | 该组必中，等价于固定掉落。合法但大概率是配错了意图 |
| C7 | `min ≤ max`（当 `max > 0` 时）；`min ≥ 0`、`max ≥ 0` | 错误 | `min > max` → 区间反了，抽取器会抛异常 |
| C8 | 当 `min == 0 && max == 0` 时，entry 的 `count > 0` | 错误 | 否则这条 entry 命中了也算不出数量（发出 0 会被 `SettleService.Change` 拒，`SettleService.java:77-80`） |
| C9 | entry 的 `count ≥ 0` | 错误 | 负数会变成扣资产 |
| C10 | entry 的 `key` 必须在 Item 注册表（沿用 R3 的口径：`ItemKeys.CURRENCIES` 或 `item` 表已注册且 `nameTerm` 可解析） | 错误 | 同 R3 |
| C11 | `min > 0` 且 `max == 0` | **错误** | 见 §4.2 的裁决 |
| C12 | `items` / `entries` 里不允许 `null` 元素 | 错误 | 现有代码有三处 `it == null` 防御（`CommercialService.java:687` 等），说明它可能发生；要在这里拦下并给一句能看懂的话 |
| C13 | 同组内 entry 的 `key` 重复 | **警告**（不拦启动） | 允许（同 key 不同 odds 是合法写法，抽取时累加），但推荐合并成一条带区间的 entry |

### 4.2 「`min > 0` 而 `max == 0`」的裁决

**结论：校验器判定为非法（错误 C11）；抽取器保留「按 min 处理」的分支作为防御性兜底。**

理由：

1. **静默降级比报错更危险。** 策划写 `min=100` 忘了写 `max`，最可能的本意是「100~300 的区间」或「固定 100」。
   如果按 min 处理，这一行会静默变成「固定 100 份」——看上去还挺对，但**概率公示与实际发奖不符**，正是这个项目最忌讳的那类事故（参照 `ConfigLoader.java:18-21` 的口径）。
2. **规则要单一。** `max == 0` 在本 schema 里的唯一含义是「没有区间，用 count」。
   `min > 0` 且 `max == 0` 同时说了两件事，属于自相矛盾的配置。
3. **错误文案要能直接指导改表**：`"entry 的 min=100 但 max=0：要么补上 max（区间），要么把 min 也写 0 用 count 表达固定数量"`。

抽取器**仍然**实现「`max == 0 && min > 0` → 数量 = `min`」（§2.4 S5），因为：
测试夹具可以绕过校验器直接 `new DropDef.Item(...)`，抽取器不应该因此抛 `NullPointerException` 或发出 0 份。
**语义是「万一」，校验是「必然拦住」**——两者不冲突。

### 4.3 错误文案风格

沿用现有风格：`"drop id=" + d.id() + ": ...`，一句话说清「哪里错了、为什么错、怎么改」。
例：

```
drop id=9901: group A 的 odds 之和是 12000，超过 10000（万分比上限）——请调低各 entry 的 odds
drop id=9901: group A 的 entry[1] 的 min=100 但 max=0：要么补上 max（区间），要么把 min 也写 0 用 count 表达固定数量
drop id=9901: group A 的 entry[0] 的 odds=0：entry 存在就必须配 odds（万分比，1~10000）
```

---

## 5. 接入点清单

### 5.1 引入单一抽取入口 `DropRoller`

**位置建议**：`serve/config-loader/src/main/java/com/game/config/DropRoller.java`

理由：

1. `DropDef` 在 config-loader，schema 与抽取语义同源；
2. **config-loader 已经依赖 sim-core**（`serve/config-loader/pom.xml` 里有 `sim-core`），`DeterministicRandom` 直接可用；
3. **纯函数、无 Spring、无 DB**——可以像 `ConfigValidator` 那样被单测直接调用，不必起容器（这正是 `ConfigValidator` 被拆出来的理由，`ConfigValidator.java:22-23`）；
4. game-server 侧只做「roll → Change」的薄适配。

**API 草案**：

```java
package com.game.config;

/** 掉落抽取器：唯一的概率掉落入口。 */
public final class DropRoller {

    /** 一次抽取的上下文。 */
    public record Request(int dropId, long playerId, int sceneCode, String rid, int timesIndex) {
    }

    /**
     * 抽取一份掉落。
     *
     * @return 已合并、key 唯一、数量确定的奖励项；老行（无 groups）返回 items 原样
     */
    public static List<DropDef.Item> roll(SharedConfig cfg, DropDef def, Request req) { ... }

    /** 按 dropId 抽取。dropId 无效时抛 ConfigValidationException。 */
    public static List<DropDef.Item> roll(SharedConfig cfg, int dropId, Request req) { ... }
}
```

**为什么必须是单一入口**（§1.4-E 的直接推论）：

- 现在「drop 项 → Change」有 **14 个转换点**、7 份几乎逐字相同的 `changes()` 副本、14 份 `rewardRows()` 副本。
- 概率抽取的规则（S1~S8）有 8 条。如果这 8 条规则在 14 个地方各实现一遍，**一定会漂**——
  比如战斗按「同 key 累加」而邮件按「后者覆盖」，同一份 drop 在两条链路上发的东西不一样，客诉无法解释。
- 单一入口还顺手解决了 S7（同 key 累加）：合并只在一处做，`rewardRows` 拿到的永远是已合并的列表，
  「回包 = 到账」逐项相等。

**顺带要抽的公共方法**（第 3 期）：7 份 `changes()` 与 14 份 `rewardRows()` 应收敛成一个工具类
（例如 `com.game.biz.RewardRows`），否则 `rewardRows` 在 14 个地方各有一份还是会漂。

### 5.2 接入点清单（逐个：文件:行 + 改法）

| # | 文件:行 | 改法 | 期 |
| --- | --- | --- | --- |
| 1 | `serve/config-loader/src/main/java/com/game/config/DropDef.java:11` | 加 `groups` 组件 + 紧凑构造器归一 + `Group` record；保留两个旧构造器 | 1 |
| 2 | `serve/config-loader/src/main/java/com/game/config/SharedConfig.java:486` | **新增** `drop(int dropId)` 取整行；`dropItems()` 不动 | 1 |
| 3 | `serve/config-loader/src/main/java/com/game/config/ConfigValidator.java:1507` | `validateDrops` 加 `groups` 段规则（C1~C13）；`items` 段不动 | 1 |
| 4 | `serve/config-loader/src/main/java/com/game/config/DropRoller.java`（新） | 单一抽取入口，实现 S1~S8 | 2 |
| 5 | `serve/game-server/src/main/java/com/game/biz/BattleService.java:113-116`、`:248`、`:336` | 奖励来源从 `dropItems` 改为 `DropRoller.roll`，场景码 1 / 2 | 2 |
| 6 | `serve/game-server/src/main/java/com/game/biz/BattleService.java:470`（`rewardsOf`） | 首通 drop + 常规 drop **各 roll 一次**再合并（同 key 累加） | 2 |
| 7 | `serve/game-server/src/main/java/com/game/wave1/dungeon/DungeonService.java:244`、`:562-575`、`:361` | 同上，场景码 3 / 4 | 3 |
| 8 | `serve/game-server/src/main/java/com/game/wave1/tower/TowerService.java:224` | `FloorDef.rewards` 的类型从 `List<DropDef.Item>` 改为「已抽取结果 + seed」，或改为直接传 dropId 让 `BattleService` 抽 | 3 |
| 9 | `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialService.java:327`、`:684-695` | 发货走 `DropRoller`，场景码 9；`changes()` 换成公共实现 | 2 |
| 10 | `serve/game-server/src/main/java/com/game/wave2/mail/MailService.java:305`、`:398-409` | 场景码 10；**第 2 期先不开权重**（见 §3.5 结论 4） | 3 |
| 11 | `serve/game-server/src/main/java/com/game/wave1/signin/SigninService.java:174/273/490` | 场景码 11 | 3 |
| 12 | `serve/game-server/src/main/java/com/game/wave1/daily/DailyTaskService.java:144/222` | 场景码 12 | 3 |
| 13 | `serve/game-server/src/main/java/com/game/wave1/achievement/AchievementService.java:115/174` | 场景码 13 | 3 |
| 14 | `serve/game-server/src/main/java/com/game/wave1/activity/ActivityBoxService.java:115/196` | 场景码 14 | 3 |
| 15 | `serve/game-server/src/main/java/com/game/wave2/activity/SevenDayActivity.java:207/297` | 场景码 15 | 3 |
| 16 | `serve/game-server/src/main/java/com/game/biz/TaskService.java:84-85` | 场景码 16 | 3 |
| 17 | `serve/game-server/src/main/java/com/game/wave2/arena/ArenaService.java:377/414/424-426` | 场景码 17 | 3 |
| 18 | `serve/game-server/src/main/java/com/game/wave2/arena/ArenaSeasonService.java:238-247` | 场景码 18；合成 rid 已是确定值 → 种子可复现 | 2 |
| 19 | `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossService.java:265/396/505-511` | 场景码 6 | 3 |
| 20 | `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossRankSettler.java:307/321` | 场景码 7；合成 rid | 2 |
| 21 | `serve/game-server/src/main/java/com/game/biz/IdleService.java:242-262` | **不改**（见 §5.3） | — |
| 22 | `serve/game-server/src/main/java/com/game/biz/GachaService.java:126` | **不改**（抽卡有自己的权重机制） | — |
| 23 | `serve/game-server/src/main/java/com/game/biz/CardService.java:68` | **不改**（消耗不是掉落） | — |
| 24 | `serve/game-server/src/main/java/com/game/biz/SettleService.java` | **不改**（唯一资产入口，铁律 5） | — |
| 25 | `serve/game-server/src/main/java/com/game/ws/WsCommandRouter.java:796` 等 | **不改**（纯传输层透传 `dropId`） | — |

### 5.3 明确「本次不改」的地方及理由

| 地方 | 为什么不改 |
| --- | --- |
| **GM 发奖** | **不存在生产接入点**：`REASON_GM_GRANT` 只在测试里用（`SettleServiceIntegrationTest.java:82/97/159`、`CardPowerIntegrationTest.java:134`），main 里没有 GM controller。将来若加，**不要**接权重——GM 是「按人指定发多少」，随机会毁掉排障口径 |
| **抽卡 `GachaService`** | 抽卡有自己的权重与保底机制（`ConfigValidator.validateGachas`，`ConfigValidator.java:1549`），**不走 drop**。两套权重并存只会让人搞不清「公示的概率是哪一套」 |
| **挂机 `IdleService`** | 挂机是**速率**语义：`perHour` × 秒数 / 3600 向下取整（`IdleService.java:242-262`）。把概率塞进 `idleDropId` 会得到「挂机一小时随机给一份」的荒谬产出，量纲也对不上。挂机要概率，得另立口径（保底 + 随机加成），**不在本 schema 里硬塞**。第 3 期单独设计 |
| **扫荡 `BattleService.sweep` / `DungeonService.sweep`** | 扫荡的语义是「一次通关掉落 × 次数」（`BattleService.java:336` 是 `it.count() * times`），不是「N 次独立抽取」。要改成逐次独立抽取，得同时改战报与回包结构，放到第 3 期 |
| **世界 Boss 参与 / 排名奖励** | 参与奖励是「打了就有」、排名奖励是「名次定档」——都是**应发**的确定数额。要概率只能改玩法语义，不是 schema 问题 |
| **商业化的商品奖励** | 付费商品给随机内容牵涉**合规公示**（`wave3-commerce-content-review.md:24` 提到「订单状态机 / 三层幂等」与公示口径），且客诉成本极高。**建议内容线不要给 99xx 段上权重**（§6.2） |
| **`SettleService`** | 铁律 5：全项目只有它能改玩家资产。它只认 `(itemKey, delta)`，不需要知道掉落是怎么抽出来的 |
| **`SharedConfig.dropItems()`** | 14 个生产调用点 + 大量测试依赖它。保留，只**新增** `drop(int)` |

---

## 6. 内容线要做什么

### 6.1 drop 号段 → 用途对照（现状）

| 号段 | 行数 | 用途 | 引用方 |
| --- | --- | --- | --- |
| 1001~1004 / 2001~2004 / 3001~3004 / 4001~4004 | 16 | 主线推关（常规 + 首通） | `stage.json`（`dropId` / `firstDropId`） |
| 9001~9012 | 12 | **挂机每小时产出** | `stage.json`（`idleDropId`） |
| 9101~9115 | 15 | 通用任务奖励 | `task.json` |
| 9201~9218 | 18 | 日常副本（其中 **9213~9218 = 装备副本**，含 `equip.*` key） | `dungeon.json` |
| 9301~9400 | 100 | **试炼塔 100 层** | `tower.json` |
| 9501~9518 | 18 | 世界 Boss（9501~9505/9507~9511/9513~9517 = 排名档；9506/9512/9518 = 参与） | `world-boss.json` |
| 9601~9610 | 10 | 每日任务 | `daily-task.json` |
| 9701~9705 | 5 | 活跃度宝箱 | `activity-box.json` |
| 9801~9829 | 29 | 成就 | `achievement.json` |
| 9830~9834 | 5 | 擂台（9830 胜 / 9831 负 / 9832~9834 赛季档） | `arena.json` |
| 9901~9907 | 7 | 签到 | `signin.json` |
| 9911~9916 | 6 | **商业化商品 + 七日目标共用** | `commercial.json`、`seven-day.json` |
| 9920~9929 / 9931~9934 / 9941~9943 | 17 | 波 3 新增（商品 8~17 / 累充 4 档 / 兑换 3 档） | `commercial.json`、`activity-template.json` |

### 6.2 候选行 + 建议的 group 结构

**建议第一批只做两处**（理由在后面）：

#### 候选 1：试炼塔 9301~9400（100 层）

爬塔天然是概率玩法，且层数多、每层奖励小、玩家对「这一层给了什么」没有硬预期。

```json
{
  "id": 9310,
  "items": [ {"key": "silver", "count": 500} ],
  "groups": [
    { "name": "bonus",
      "entries": [
        {"key": "coin",   "count": 0, "odds": 6000, "min": 10,  "max": 40},
        {"key": "diamond","count": 0, "odds": 4000, "min": 1,   "max": 1}
      ]
    }
  ]
}
```

- 固定部分（`silver 500`）**保证 100% 必掉**（S1）——玩家不会觉得「这一层什么都没给」。
- `bonus` 组占满 10000（Σodds = 10000）→ 必然命中一个 → 校验器给 **C6b 警告**（提醒内容线「这等价于固定掉落」）。
  如果内容线希望「20% 什么都没有」，就把它改成 `odds 6000 + 3000`（Σ = 9000，剩 1000 未命中）——**这是允许的**（S4）。

#### 候选 2：副本 9201~9218

日常副本的「额外掉落」层。注意 **9213~9218 已经含 `equip.*` key**，
而 `shared-config/equip-rollout.json` 的 `status` 仍是 `PENDING_SERVER_REGISTRY`——
**内容线的正式表与 rollout 口径目前不一致**（见 §8 风险 3）。
→ **在口径统一之前，装备副本这一段只允许货币 entry。**

#### 明确不建议上权重的段

| 号段 | 为什么不建议 |
| --- | --- |
| 9911~9916、9920~9929、9931~9934、9941~9943（商业化 + 七日目标共用） | 付费内容给随机物牵涉合规公示；且 `9911` 被商业化与七日目标**共用**，加权重会同时影响两个语义完全不同的入口 |
| 9001~9012（挂机） | 挂机是速率语义（§5.3），本 schema 覆盖不了 |
| 9501~9518（Boss） | 参与/排名都是应发数额 |
| 9701~9705 / 9601~9610 / 9801~9829（活跃度/日常/成就） | 这些是**运营承诺**的固定奖励（活跃度达标给什么），随机会让「我明明达标了」的客诉变多 |
| 9101~9115（任务） | 同上 |

### 6.3 导表流程（不要手改 JSON 作为最终态）

```
config-excel/drop.xlsx  →  ExportMain  →  shared-config/drop.json
```

**`groups` 列在 Excel 里怎么填**：`ExcelReader.cellValue` 对以 `[` 开头、以 `]` 结尾的单元格按 JSON 数组解析
（`serve/config-pipeline/src/main/java/com/game/pipeline/ExcelReader.java:119-128`，注释明确说「role.skills / skill.effects 这类数组字段在 Excel 里同样是 JSON 文本」）。
→ **`groups` 列 = 一个 JSON 文本单元格**，里面是嵌套数组：

```
[{"name":"bonus","entries":[{"key":"coin","count":0,"odds":6000,"min":10,"max":40}]}]
```

**必须先改导表门禁（否则导表直接失败）**：

```java
// serve/config-pipeline/src/main/java/com/game/pipeline/ContentV1Main.java:41-42
public static final Map<String, Set<String>> NEW_COLUMNS = ...;
// serve/config-pipeline/src/main/java/com/game/pipeline/ExportMain.java:45
static final Map<String, Set<String>> ALLOWED_NEW_COLUMNS = ContentV1Main.NEW_COLUMNS;
```

`ExportMain.checkColumns`（`ExportMain.java:144-165`）会拒绝任何不在 `ALLOWED_NEW_COLUMNS` 里的新列：

> 表 drop 多了列：groups（表结构变了要先走评审，别在导表工具里悄悄改）

→ **必须在这两处登记 `drop → {groups}`**（`ContentV1Main.java:40-42` 的注释明确要求两处一致）。

**老行的字节稳定性**：`ExportMain.normalizeBlanks`（`ExportMain.java:218-236`）按行号对齐旧表的字段存在性——
老行在 `groups` 列留空 → 该字段**不写进 JSON** → 老行输出**字节不变**。✔

**导表前的全量校验**：`ExportMain.java:116` 会跑一遍 `new ConfigLoader().load(staging)`，
不通过则**一个字节都不落**（`ExportMain.java:125-127`）。
→ **这意味着「服务端 schema 没上线就想先填 groups」会被导表期直接挡下**（`UnrecognizedPropertyException`）。
这是好事：它把上线顺序错误挡在导表期，而不是线上启动期。

### 6.4 上线顺序（写死，四步）

| 步 | 动作 | 谁 |
| --- | --- | --- |
| ① | 服务端 schema 合入（`DropDef.groups` + 校验规则），**不改任何现有 drop 行** | MiniMax（服务端线） |
| ② | 导表门禁登记 `drop → {groups}`（`ContentV1Main.NEW_COLUMNS` + `ExportMain.ALLOWED_NEW_COLUMNS`） | MiniMax（服务端线） |
| ③ | 内容线在 `config-excel/drop.xlsx` 填 `groups` 列，**走 `ExportMain` 导出** | 内容线 |
| ④ | 服务端开抽取（第 2 期：只开战斗 + 商业化两条主链路） | MiniMax（服务端线） |

**不许跳过 ③ 手改 `shared-config/drop.json` 作为最终态**（`wave3-commerce-content-review.md:101` 的既有约定）。
手改的 JSON 下次导表就被覆盖，而且内容线的门禁脚本对不上。

### 6.5 号段规则

1. **优先在已有行上加 `groups`，不新增行。** 权重是 drop 行级别的属性，新增行会破坏「一行 = 一个含义」。
2. 真要新增行，走内容线既有评审流程分配号段——**本提单不分配新号段**。
3. **已知锚点不得漂移**：
   - 商业化 provisional 1/2/5/7 的 `dropId`（9911 / 9911 / 9913 / 9916）—— `wave3-commerce-content-review.md:37`、`lab/runners/check-wave3-content.cjs:36-41`；
   - 波 3 新增段 9920~9929 / 9931~9934 / 9941~9943 —— `wave3-commerce-content-review.md:95-97`；
   - 擂台 9830~9838 —— `wave2b-content-gaps.md:96`。
4. **注意共享行**：`9911` 同时被 `commercial.json` 与 `seven-day.json` 引用。
   给共享行加权重 = 同时改两个业务的语义 → **共享行一律不加权重**（除非两个业务的语义确实一致）。

### 6.6 词条口径与「新代币 key」约束

| 约束 | 出处 |
| --- | --- |
| 任务描述 `TASK_DESC` **严格 ≤ 16 字** | `serve/config-loader/src/main/java/com/game/config/TermDef.java:37`（`TASK_DESC_MAX_CHARS = 16`） |
| 数值表里不写文案，文案只放 `term.json`（铁律 8） | `ConfigValidator.java:32`（`checkNoLiteralText`） |
| **不发明新代币 key** | 只允许 `ItemKeys.CURRENCIES` 的 4 个（`ItemKeys.java:16-23`）+ `item-proposal.json` 里已注册的道具 key（`equip.{weapon|armor|accessory}.t{1..4}`） |
| `exp` **不走 drop** | `wave2b-content-gaps.md:15-16`：走 `dungeon.json` 的独立 `exp` 字段，否则会落进 `player_item` 而不是 `player.exp` |
| 权重掉落**不引入新词条类型** | 掉落项不显示名字，客户端只显示 `key` + `count` |

---

## 7. 兼容与回退

### 7.1 老配置零改动可用

- 老行 JSON 里没有 `groups` → `groups() == List.of()` → 抽取器只发 `items` → **与今天逐字节一致**（S6）。
- 老行 JSON 里 `items` 的元素只有 `key`/`count` → `odds/min/max` 全是 `0` → 没有任何行为变化。
- `validateDrops` 的 `items` 段规则（R1~R5）**一字不改**。
- `SharedConfig.dropItems()` 不动。

### 7.2 权重能力默认不启用

**结论：靠「没有 `groups` 就不走权重」自然启用，不加全局开关位。**

理由：

1. **开关位本身要改表结构**（多一个字段 / 多一个 const），而且它会把「权重开关」与「哪些行有权重」拆成两个维度，
   产生「开关开了但只有部分行有权重」的中间态——排查时最难的就是这种。
2. `ConfigValidator` 会保证「有 `groups` 的行一定合法」，所以 **「表里写了 = 就是要生效」**，语义单一。
3. 真要紧急关停，**改表**（去掉 `groups`）比重启服务更快，而且有版本记录、可回滚。
4. `const.json` 加 `drop.weight.enabled` 的方案被否：它会让「配了不生效」成为可能。
   → 如果将来真的需要全局关停，**在第 3 期加 `const.drop.weight.enabled`（默认 0）**，
   并且**只在「已经上线过权重、确实需要一键关停」时才加**。现在加就是给自己挖坑。

### 7.3 回退手段

| 层级 | 手段 | 生效时间 | 数据影响 |
| --- | --- | --- | --- |
| 配置级 | 把该 drop 行的 `groups` 删掉 | 下次导表 + 重启 | 无（drop 表无状态） |
| 配置级（单行） | 把某 entry 的 `odds` 调成 0？—— **不行**（C5 会报错）。要下线一个 entry，删掉它 | 同上 | 无 |
| 代码级 | 把 `DropRoller` 的调用点摘掉，奖励回到 `dropItems()` | 重新部署 | 无 |
| 代码级（紧急） | `DropRoller` 里加一个硬编码的「全关」分支 | 重新部署 | 无 |

**不需要数据回滚**：drop 表是纯配置，抽取结果不落库（只落 `asset_log` 的流水，那是既有的、正确的）。

---

## 8. 风险

| # | 风险 | 触发条件 | 缓解 |
| --- | --- | --- | --- |
| 1 | **必掉性被破坏** —— 玩家应得的固定掉落没发 | 有人把固定项也放进 `groups`，或把 `items` 清空只留 `groups` | S1 写死「`items` 永远必掉」；C2 允许「items 空 + groups 非空」是**明确的需求**（纯概率掉落），但 **`items` 里有的项一条都不能少**；抽取器的输出契约里「固定项必在结果里」写成断言 |
| 2 | **随机不可复现 → 战报对不上** | 用了 `Math.random()`；或种子不含 rid；或扫荡只抽一次 | 强制 `DeterministicRandom`（§3.1）；种子公式写死并含 `ridHash`（§3.3）；扫荡逐次派生 `timesIndex`；**lab 门禁加静态扫描**（§9.8）；掉落结果与 seed 写进战报（§3.6） |
| 3 | **equip 道具掉落越权** | 给 9213~9218（已含 `equip.*` key）加权重 entry | **第 1/2 期禁止权重 entry 使用非货币 key**（只允许 `ItemKeys.CURRENCIES`）。另外：**现状就不一致**——`drop.json` 的 9213~9218 已含 `equip.*`，但 `shared-config/equip-rollout.json` 的 `status` 仍是 `PENDING_SERVER_REGISTRY`，而 `lab/runners/check-wave2b-content.cjs:107-110` 的 PENDING 分支断言「正式 drop.json 未启用品道具键」。→ **请内容线核对这两处口径**，本提单不改 `shared-config/**` |
| 4 | **权重和写错导致 100% 空掉落** | 组内 Σodds = 0，或所有 entry 的 odds 都写 0 | C5 强制 `odds ∈ [1,10000]`；**C6 对 Σodds == 0 单独报错**；C6b 对 Σodds == 10000 给警告；`.items` 与 `.groups` 不能同时为空（C2） |
| 5 | **多个组同时命中导致产出超预期** | 内容线配了多个 Σodds = 10000 的组 | 这是**设计语义**（S2：组间独立），但必须让内容线知道。缓解：① 抽取器返回**实际命中结果**，服务端把它写进 `asset_log`（rid 可反查）；② 提单给内容线期望值口径：`E[产出] = items + Σ_组 (Σ_项 odds/10000 × E[数量])`；③ C6b 警告让「必中的组」显式可见 |
| 6 | **与现有 `validateDrops` 冲突** | 「items 不能为空」（R2）与「纯概率掉落」冲突；「key 重复请合并」（R5）对 entries 不适用 | `validateDrops` 拆两段：**`items` 段规则一字不改**，`groups` 段新规则另起，错误文案分行写；entries 的重复 key 给 **警告**（C13）不拦启动 |
| 7 | **Jackson 严格模式 → schema 与内容表必须同批上线** | 内容线先加 `groups`，服务端 schema 没跟上 | `ConfigLoader.java:24` 是严格模式 + `DropDef` 没有 `@JsonIgnoreProperties` → 启动直接炸。**缓解**：① §6.4 的四步上线顺序写死；② **`ExportMain.java:116` 在导表期就会挡住**（一个字节都不落），把事故挡在发布前；③ **明确不改 `FAIL_ON_UNKNOWN_PROPERTIES`**（§2.3）——放宽会让「配了不生效」变成静默事故 |
| 8 | **Jackson 缺省值行为：`groups` 缺失是 `null` 不是空列表** | 老行解析后直接调 `d.groups().isEmpty()` | record 紧凑构造器里 `null → List.of()`（§2.2）；`Group.entries` 同样归一；**单测锁死这一条**（§9.7） |
| 9 | **构造器不兼容 → 全项目编译不过** | 删掉 `DropDef(int, List<Item>)` 或 `Item(String, long)` | 两个旧构造器**必须保留**（§2.2）。仓库现有 2 处调用点：`SharedConfigTest.java:1095`、`DungeonService.java:574` |
| 10 | **回包显示 ≠ 实际到账**（标志位入口换 rid 重放） | 邮件 / 商业化 / 七日目标 / 签到等「已领取」分支重新 roll | §3.5 结论 3：需要「发放记录表」。**第 2 期不开这些入口的权重**；第 3 期随迁移一起做 |
| 11 | **11 份 `changes()` / 14 份 `rewardRows()` 副本继续漂** | 只加抽取器不改公共方法 | 第 3 期把它们收敛成一个公共工具类（§5.1） |

---

## 9. 验收判据

### 9.1 新增 lab 门禁

新增 `lab/runners/check-wave3b-drop-weight.cjs`（纯 lab，不依赖 serve），
沿用 `lab/runners/check-wave3-content.cjs` 的写法（`require('./lib/runner-utils.cjs')` 的 `{ROOT, saveReport}`）。

| # | 断言 | 类型 |
| --- | --- | --- |
| G1 | 每个有 `groups` 的 drop 行：`groups` 是非空数组；每组 `name` 非空且行内唯一；`entries` 非空 | 错误 |
| G2 | 每个 entry 的 `odds ∈ [1, 10000]` | 错误 |
| G3 | 组内 `Σodds ≤ 10000`；`Σodds == 0` 单独判错 | 错误 |
| G4 | 每个 entry：`min ≥ 0`、`max ≥ 0`、`min ≤ max`（max>0 时）；`min==0 && max==0` 时 `count > 0` | 错误 |
| G5 | entry 的 `key` 可解析：∈ `{coin, silver, stamina, diamond}` ∪ `item-proposal.json` 的 key。**第 1/2 期只允许货币** | 错误 |
| G6 | **老行零改动**：所有**没有** `groups` 的行，其 `items` 数组与基线快照逐字节一致（快照存 `lab/fixtures/wave3b-drop-weight/drop-baseline.json`） | 错误 |
| G7 | 抽取分布：固定 seed 抽 N = 10000 次，各 entry 命中频次 / N 与 `odds/10000` 的偏差 ≤ **±1.5%**（N=10000 时 3σ ≈ ±0.95%，留一倍余量） | 错误 |
| G8 | 同 rid 重放一致：同 `deriveSeed` 输入两次 roll 出的结果**逐项相同**（含数量） | 错误 |
| G9 | 必掉性：roll 10000 次，`items` 里每一项 100% 出现且数量恒定 | 错误 |
| G10 | 不同 rid 不同结果：抽查 100 个不同 rid，结果不全相同（若某组 Σodds = 10000 则该组必然相同——这类组先被 G3 的警告标出） | 警告 |
| G11 | **静态扫描**：`serve/game-server/src/main/**` 与 `serve/config-loader/src/main/**` 里不出现 `Math.random(` / `ThreadLocalRandom` / `new Random(` | 错误 |
| G12 | 权重 entry 的 `key` 在第 1/2 期只允许货币（§8 风险 3） | 错误 |

### 9.2 服务端单测（`serve/config-loader`）

| # | 断言 |
| --- | --- |
| U1 | 缺 `groups` 的 JSON 行 → `d.groups()` 是**空列表不是 null**（回归测试锁死 §2.3 / 风险 8） |
| U2 | `new DropDef(9001, List.of(...))` 与 `new DropDef.Item("coin", 100)` **仍可编译**，且 `odds/min/max` 全为 `0` |
| U3 | `validateDrops`：组内 Σodds > 10000 → 报错 |
| U4 | `validateDrops`：`odds = 0` → 报错 |
| U5 | `validateDrops`：`min > 0 && max == 0` → 报错（§4.2） |
| U6 | `validateDrops`：`items` 与 `groups` 同时为空 → 报错 |
| U7 | `validateDrops`：**`items` 空但 `groups` 非空 → 不报错**（规则放宽生效） |
| U8 | `validateDrops`：`items` 段的 R1~R5 行为**一字未变**（老用例全绿） |
| U9 | `DropRoller`：老行 roll 出的结果 == `dropItems(dropId)`（逐项相等） |
| U10 | `DropRoller`：同 key 多 entry / 跨组 / 与固定 items 撞 key → 结果里 key 唯一且数量累加（S7） |
| U11 | `DropRoller`：`max > 0` 时数量落在 `[min>0?min:1, max]` 闭区间；`max==0 && min>0` → 数量 = min；`max==0 && min==0` → 数量 = count（S5） |
| U12 | `DropRoller`：Σodds < 10000 时，未命中的比例 ≈ `(10000-Σodds)/10000`（S4） |

### 9.3 服务端集成测试（`serve/game-server`）

| # | 断言 |
| --- | --- |
| I1 | 战斗奖励走 `DropRoller` 后，**同 rid 重复提交 → 战报与奖励完全一致**（可照抄 `ActivityBoxIntegrationTest.java:93` 的「换 rid 再领回放同一份结果」同类断言） |
| I2 | 商业化发货同 rid 重放 → 回包 `rewards` 与首次一致 |
| I3 | 概率掉落：同 rid 重复 → 不发两份（资产总额只增一次） |
| I4 | 现有 drop 相关集成测试**全绿且不需要改动**（回归保障） |
| I5 | 老 drop 行（无 `groups`）在所有 18 个接入点上的行为与今天**逐字段相等** |

### 9.4 导表门禁

| # | 断言 |
| --- | --- |
| E1 | `config-excel/drop.xlsx` 加一列 `groups` 并全部留空 → `ExportMain` 导出后 `drop.json` **字节不变** |
| E2 | `ExportMain` 在 `groups` 列有内容时正确导出嵌套数组 |
| E3 | schema 未上线时，填了 `groups` 的表在**导表期**被挡下（一个字节都不落） |

### 9.5 「可执行」的检查清单

```
# lab 门禁
node lab/runners/check-wave3b-drop-weight.cjs

# 服务端单测
mvn -pl serve/config-loader test
mvn -pl serve/game-server test

# 导表回归（老行字节不变）
mvn -pl serve/config-pipeline exec:java -Dexec.mainClass=com.game.pipeline.ExportMain     -Dexec.args="config-excel shared-config drop"
git diff --stat shared-config/drop.json     # 期望：零改动
```

---

## 10. 分期

### 第 1 期：schema + 解析 + 校验（**不启用抽取**）

**做什么**

| 文件 | 改动 |
| --- | --- |
| `serve/config-loader/src/main/java/com/game/config/DropDef.java` | 加 `groups` + 紧凑构造器归一 + `Group` record；保留两个旧构造器 |
| `serve/config-loader/src/main/java/com/game/config/SharedConfig.java` | 新增 `drop(int dropId)`；`dropItems()` 不动 |
| `serve/config-loader/src/main/java/com/game/config/ConfigValidator.java` | `validateDrops` 加 `groups` 段规则（C1~C13） |
| `serve/config-pipeline/src/main/java/com/game/pipeline/ContentV1Main.java` | `NEW_COLUMNS` 登记 `drop → {groups}` |
| `serve/config-pipeline/src/main/java/com/game/pipeline/ExportMain.java` | `ALLOWED_NEW_COLUMNS` 与上保持一致 |
| `lab/runners/check-wave3b-drop-weight.cjs`（新） | G1~G6、G11、G12 |
| `serve/config-loader/src/test/**` | U1~U8 |

**可验收的标志**

- [ ] a. `serve/config-loader` 单测全绿，且 **U1（缺 groups → 空列表不是 null）** 与 **U2（旧构造器仍可用）** 有专门的回归用例。
- [ ] b. `check-wave3b-drop-weight.cjs` 的 G1~G6、G11、G12 全绿。
- [ ] c. **`shared-config/drop.json` 一个字节未改**（`git diff --stat shared-config/drop.json` 为空）。
- [ ] d. 服务端启动日志与今天一致——老行解析结果不变。
- [ ] e. `config-excel/drop.xlsx` 加一列 `groups` 并留空 → 导表后 `drop.json` 字节不变（E1）。

### 第 2 期：抽取器 + 接入战斗 / 商业化两条主链路

**做什么**

| 文件 | 改动 |
| --- | --- |
| `serve/config-loader/src/main/java/com/game/config/DropRoller.java`（新） | 单一抽取入口，实现 S1~S8 |
| `serve/game-server/src/main/java/com/game/biz/BattleService.java` | 奖励改走 `DropRoller`（场景码 1/2）；`rewardsOf` 改为「各 roll 一次再合并」 |
| `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialService.java` | 发货改走 `DropRoller`（场景码 9） |
| `serve/game-server/src/main/java/com/game/wave2/arena/ArenaSeasonService.java` | 场景码 18（合成 rid，确定） |
| `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossRankSettler.java` | 场景码 7（合成 rid） |
| `serve/config-loader/src/test/**`、`serve/game-server/src/test/**` | U9~U12、I1~I5 |
| `lab/runners/check-wave3b-drop-weight.cjs` | 补 G7~G10 |

**可验收的标志**

- [ ] a. `BattleService` 与 `CommercialService` 的奖励来源**统一**改走 `DropRoller`；代码里**不再出现**直接把 `dropItems()` 转 `Change` 的分支（可用 grep 门禁断言：这两类文件里 `new SettleService.Change(it.key()` 只允许出现在公共实现里）。
- [ ] b. 集成测试 I1~I5 全绿。
- [ ] c. 概率分布测试（N = 10000，偏差 ≤ ±1.5%）全绿（G7）。
- [ ] d. 同 rid 重放一致（G8）、必掉性（G9）全绿。
- [ ] e. 静态扫描 G11 全绿——新增代码里没有 `Math.random`。
- [ ] f. **第 1/2 期仍不改 `shared-config/drop.json`**（权重表由内容线在第 3 期出）。第 2 期的验证用测试夹具里的 `groups` 行，不动生产表。

### 第 3 期：接入挂机 / 邮件 / 活动，并出第一批权重表

**做什么**

| 事项 | 说明 |
| --- | --- |
| 接入剩余 12 个入口 | 邮件、签到、日常、成就、活跃度宝箱、七日目标、通用任务、擂台、世界 Boss、副本、试炼塔、扫荡（§5.2 第 7~17、19 行） |
| 收敛 7 份 `changes()` / 14 份 `rewardRows()` | 抽成公共工具类（§5.1） |
| **发放记录表**（新增迁移） | 解决「换 rid 重放回包 ≠ 到账」（§3.5 结论 3）。**迁移编号已被别人占用，本轮不排期** |
| **挂机口径单独设计** | 不套用本 schema 的概率语义；保底 + 随机加成，或明确挂机不支持权重（§5.3） |
| **扫荡改为逐次独立抽取** | 逐次派生 `timesIndex`，同步改战报与回包 |
| 内容线出第一批权重表 | 建议从**试炼塔 9301~9400** 与**副本 9201~9218（仅货币）** 起步（§6.2） |
| 装备掉落是否上权重 | 取决于 `equip-rollout.json` 与 `drop.json` 的口径统一（内容线决策，§8 风险 3） |

**可验收的标志**

- [ ] a. **全部 14 处「drop 项 → Change」转换点收敛到 `DropRoller`**（grep 门禁：`serve/game-server/src/main/**` 里不再有第二份 drop→Change 逻辑）。
- [ ] b. 内容线交付 **≥ 2 张**带 `groups` 的 drop 表，且**走 `config-excel/drop.xlsx → ExportMain`** 导出（不是手改 JSON）。
- [ ] c. 「发放记录表」迁移落地，「换 rid 重放」的回包与到账**逐项相等**（新增集成测试）。
- [ ] d. 挂机与扫荡的口径**书面定稿**（在 `doc/contracts/` 补一份口径说明），不靠代码里的隐含行为。
- [ ] e. `check-wave3b-drop-weight.cjs` 全绿；服务端全量单测全绿；老 drop 行的行为**逐字段不变**。

---

## 附录 A：drop 号段 → 用途对照

见 §6.1。

## 附录 B：术语

| 术语 | 含义 |
| --- | --- |
| **固定掉落（`items`）** | 必掉的确定掉落。永远 100% 发出，与权重无关 |
| **权重组（`groups`）** | 一组互斥的概率项。每个组独立抽一次 |
| **entry** | 组内的一项：`key` + `odds` + 数量规则（`count` / `min~max`） |
| **组内互斥** | 一次抽取最多命中一个 entry |
| **未命中** | 组内 Σodds < 10000 时落空的概率。不发东西，不报错 |
| **场景码（sceneCode）** | 领取场景的稳定 int 枚举，参与种子派生（§3.4） |
| **合成 rid** | 没有客户端请求时，服务端自造的确定性 rid（如 `"ARENA_SEASON_"+seasonId+"_"+playerId`） |
| **回放** | 同一个 rid 再次请求，返回上次的结果，不重复发奖 |
| **必掉性** | 固定 `items` 里的项永远发出（§2.4 S1） |
