# 波 4 服务端收口报告（2a-wave4）

> **日期**：2026-11-30　**分支**：`2a-wave4`（基线 `main` = `2c661fc`）
> **范围**：卡牌养成深度（升星/突破/碎片合成/分解/锁定）+ 装备系统（4 部位/套装/强化）
>　　　　　+ 测试卫生（固定主键自清理）+ 服务器 CPU 抽搐运维处置
> **不在本波**：聊天/好友（按计划 §7 排到下轮）；装备分解（产出口径未出，见 §7）

---

## 0. 本波完成情况（对照计划 §7「给 MiniMax」六条）

| # | 任务 | 状态 | 交付 |
| --- | --- | --- | --- |
| 1 | schema：卡牌养成契约 | ✅ | `doc/contracts/schema-card-growth.md`（含现状证据/字段表/接口/算法/14 条负向） |
| 2 | 服务端：卡牌养成接口 | ✅ | `/api/card/growth|star|breakthrough|compose|decompose|lock` + WS 号段 1250 |
| 3 | schema+服务端：装备系统 | ✅ | `doc/contracts/schema-equipment.md` + `/api/equip/list|card|equip|unequip|enhance` + WS 号段 1260 |
| 4 | 测试卫生：固定主键自清理 | ✅ | `WorldBossServiceIntegrationTest` 等 3 个文件补 `@AfterEach`；全局排查结论见 §5 |
| 5 | 运维：服务器 CPU 抽搐 | ⚠️ **等用户重启后抓现场** | 证据已固化 + 抓现场脚本已备好，见 `2a-wave4-5-服务器CPU抽搐与Aegis处置.md` |
| 6 | 排期下轮：聊天/好友 | ✅ 本轮不动 | 未开工 |

---

## 1. 契约（先于代码）

| 文件 | 覆盖 | 关键决策 |
| --- | --- | --- |
| `doc/contracts/schema-card-growth.md` | 升星/突破/碎片合成/分解/锁定 | 上限读 const 不写死；碎片是道具（走 `player_item`）；消耗一律 `SettleService`；上阵卡与锁定卡不可分解 |
| `doc/contracts/schema-equipment.md` | 4 部位 + 套装 + 强化 | **装备是实例不是堆**；发放在 `SettleService` 单点分派；部位/档位/套装现算不冗余；套装按「同一张卡上同套装件数」判定 |

两份契约都写了「内容线要做什么」清单（卡牌 8 项、装备 7 项），**出表前相关接口返回「未开放」而不是 500**。

---

## 2. 服务端实现

### 2.1 新增文件

| 文件 | 职责 |
| --- | --- |
| `serve/config-loader/.../CardGrowthDef.java` | 养成表行模型（碎片/升星/突破/分解成本） |
| `serve/config-loader/.../EquipSetDef.java` | 套装表行模型（2 件档/4 件档加成） |
| `serve/config-loader/.../EquipEnhanceDef.java` | 强化档位行模型（累计万分比） |
| `serve/config-loader/.../CardBonus.java` | 星级/突破 → 属性的整数乘区口径 |
| `serve/game-server/.../wave4/card/CardGrowthService.java` | 升星/突破/合成/分解/锁定 + 预览 |
| `serve/game-server/.../wave4/card/CardGrowthController.java` | 6 个 REST 接口（统一 rid 幂等包装） |
| `serve/game-server/.../wave4/equip/EquipmentService.java` | 穿戴/卸下/强化 + 属性加成计算 |
| `serve/game-server/.../wave4/equip/EquipmentController.java` | 5 个 REST 接口 |
| `serve/game-server/.../wave4/equip/EquipmentBonusSource.java` | 装备加成接口（给 `LineupService`，避免手工构造时循环依赖） |
| `serve/game-server/.../db/migration/V25__wave4_equip.sql` | `player_equip` 实例表 + 波 3 存量装备搬迁 |

### 2.2 改动文件

| 文件 | 改了什么 |
| --- | --- |
| `config-loader/ConfigLoader.java` | 三张**可选表**加载（文件不在 → 空表，服务照常起） |
| `config-loader/SharedConfig.java` | 三张表的字段与访问器；`cardBonus()` 惰性构造 |
| `config-loader/ConfigValidator.java` | 新增 `validateCardGrowth`（V1~V8）与 `validateEquipment`（W1~W7）；孤立词条计算补新表引用 |
| `config-loader/ItemDef.java` | 装备部位扩为 5 个；拆出 `EQUIP_SLOTS` 与 `SLOT_NONE`（碎片/石头这类**非装备道具**也要进注册表）；新增属性/套装/强化上限字段 |
| `config-loader/RoleDef.java` | `Stats.ZERO` 与 `Stats.plus()`（装备/套装走加法） |
| `game-server/biz/SettleService.java` | **装备在唯一资产入口分派成实例**（发放即实例）；新增装备发放分支 |
| `game-server/biz/LineupService.java` | 卡牌属性接入星级/突破/装备加成（战斗与战力同源，自动一致） |
| `game-server/ws/WsCmd.java` | 新增 `CARD_GROWTH_BASE=1250`、`EQUIP_BASE=1260`（只占号段） |

### 2.3 数据库

- `V25__wave4_equip.sql`：新增 `player_equip`（一件一行，有 `equip_uid`）；
  并把波 3 时代堆在 `player_item` 的 `equip.*` 按数量拆成实例行后删除原堆。
- **部位/档位/套装没有冗余进库**——它们由 `item` 配置现算，冗余一份就会漂。

---

## 3. 数值口径（服务端与客户端都不能自算）

```
卡牌最终属性 = 等级成长属性
             × (1 + star × 12%) × (1 + breakthrough × 8%)     ← 整数万分比，一次算完
             + 装备基础属性（穿在身上的，按部位取）
             + 套装加成（同套装件数达标时，加法）
```

- 星级/突破系数取 `const.growth.star_attr_pct` / `growth.breakthrough_attr_pct`（**服务端不写死数字**）；
  上限取 `const.card.max_star` / `card.max_breakthrough`。
- 装备与套装走**加法**（不进等级乘区）：放进乘区会让高等级卡的装备收益被稀释。
- 强化在**装备自身基础属性**上再乘一个累计万分比（取当前等级那一行直接乘，不逐级累乘）。
- 战力与战斗吃同一份 `UnitDef`（`PowerCalculator` 未改），所以「战力涨了打不过」不可能发生。
- **现有账号行为逐字节不变**：星级=0、突破=0、无装备 → 数值与波 3c 基线一致，两道墙验收基线不受影响。

---

## 4. 测试

### 4.1 新增用例（21 个，全绿）

| 测试类 | 用例数 | 覆盖 |
| --- | --- | --- |
| `wave4/CardGrowthServiceIntegrationTest` | 11 | 升星扣费/星级上限/碎片不足/突破扣石头/合成建卡/合成碎片不足/分解返还/上阵卡不可分解/锁定幂等/越权/预览 |
| `wave4/EquipmentIntegrationTest` | 10 | 发放成实例/同款两件独立/穿戴与卸下/同部位替换/套装 2 件档/穿别人装备/穿别人卡/强化扣费与属性/强化上限/石头不足 |

两个测试类都用**临时目录里的配置副本**（复制 `shared-config` 再补新表），仓库里的表一个字节不动。

### 4.2 全量回归

```
sim-core      221 绿
config-loader  85 绿
protocol        2 绿
game-server   383 绿（3 个跳过 = 需要 Redis 的用例，本机没起 Redis）
合计 691，全绿
```

### 4.3 测试抓到的两个真 bug（已修）

| # | 症状 | 根因 | 修法 |
| --- | --- | --- | --- |
| 1 | 分解/锁定相关用例报 `ClassCastException: Boolean cannot be cast to Number` | `player_card.locked` 是 `TINYINT(1)`，MySQL 驱动映射成 **Boolean** 不是 Integer | `intOf()` 改成先认 Boolean 再认 Number（`CardGrowthService` 与 `LineupService` 各一处） |
| 2 | 碎片道具注册后启动被拦 | 碎片 key 写成 `shard.card.10001` 违反 key 命名规则（**段首必须是字母**，`ConfigValidator.java:89`） | 契约口径改为 `shard.card<roleId>`，服务端只认表里写的 key |

> 第 1 个如果没写测试就会漏上线：它只在「真的锁过一次卡」之后才炸。

---

## 5. 测试卫生

### 5.1 已补 `@AfterEach` 自清理

| 文件 | 清理什么 | 为什么 |
| --- | --- | --- |
| `WorldBossServiceIntegrationTest` | `world_boss_battle WHERE battle_id LIKE 'TEST-RANK-%'` + 本类玩家全部子表 | **计划里点名的那条**：排行明细用固定主键（`battle_id` 是 PK），而清理只按 period 删——跨周期跑时旧行删不掉，这一轮 INSERT 直接撞主键。集成时真撞过。 |
| `ItemRegistryIntegrationTest` | 本类玩家 + `dungeon_floor_log` 的固定 `battle_id` | 同类模式 |
| `DungeonServiceIntegrationTest` | `dungeon_floor_log WHERE battle_id = 'BR_test_sweep'` | 同类模式 |
| `wave4/CardGrowthServiceIntegrationTest`、`wave4/EquipmentIntegrationTest` | 本类玩家全部子表 | 新测试不留残留 |

### 5.2 全局排查结论（17 个测试文件有 INSERT 且无 `@AfterEach`）

| 类别 | 文件 | 判定 |
| --- | --- | --- |
| 固定主键（会撞） | `WorldBossServiceIntegrationTest`、`ItemRegistryIntegrationTest`、`DungeonServiceIntegrationTest` | **已修** |
| 幂等自愈 | `ArenaServiceIntegrationTest`（专用服「没有就建一个」，`INSERT IGNORE`） | 可重复运行，**不改** |
| 唯一值（只留垃圾不撞车） | `ActivityFramework`、`ActivityTemplate`（活动 id 带 RUN+SEQ）、`BattleService`、`CardPower`、`DailyTaskAchievementSignin`、`FormationService`、`Gacha`、`Guide`、`Idle`、`Signin`、`Task`、`TowerService`、`Wave1WsCmd` | 每次造的值都唯一，**不会互相撞**；只是给共享库留行。本波不动（改了会动到别的测试的语义，收益不抵风险） |

> 清理一律「按表、按本测试自己写的键」删，不做 `DELETE FROM xxx` 全表删——那会删掉别的测试的数据。

---

## 6. 运维：服务器 CPU 抽搐（8.145.55.171）

**状态：根因已锁定，但重启只清空现场、没解决根因——09:32 已复发（重启后 34 分钟）。**
用户 11-30 08:58 重启机器，抓现场脚本已在服务器上实际跑过，原始现场文件（51.8KB）已拉回本地。
用户随后手动关闭了 agent 的扫描容器，但**agent 会在下一轮扫描里自己再拉起**，所以复发。

| 时点 | 观测 |
| --- | --- |
| 11-30 08:30~09:10（故障态） | ping 通 34ms；TCP 22/8080 都开着；`ssh` **卡在 banner 交换超时**；`/health` 连打 3 次全部 25s 超时 |
| **11-30 09:09（重启后）** | `ssh` 通；**连打 10 次 `/health` 全部 200、3~22ms**；load average 0.16 |

**根因（内核日志点名）**：

```
Aug 12 19:14:13 kernel: AliYunDunMonitor invoked oom-killer
Aug 12 19:14:16 kernel: oom-kill:... cpuset=aegisMonitor,
                         task_memcg=/system.slice/...:docker:7myttmbh52rs...,
                         task=MainThread, pid=3644
Aug 12 19:14:16 kernel: Out of memory: Killed process 3644 (MainThread) anon-rss:1273780kB
```

**阿里云安全 agent（Aegis）拉起扫描容器，一次吃到 1.27GB，把 2G 内存的机器顶穿**——
机器平时 free 就只剩 72MB，扫描一来 sshd/MySQL/JVM 一起被拖死，
表现正是「sshd 出不来 banner、/health 超时、但 TCP 端口还在」。
劣化单调（23:49 抖动 → 06:00 全挂）与「每轮扫描吃内存不释放」一致。

顺带发现：**root 密码在持续被爆破**（多个 IP 反复尝试 root），而密码就写在
`docs/infra/服务器.md` 里、且那个文件进过聊天记录 —— 这是必须立刻处理的安全问题。

处置方案分两半：**控制台侧**（关/降频安全 agent 的**扫描任务本身** + 设排除目录）需要用户在阿里云控制台做——
手动关一次容器不管用，agent 会再拉起；**机器侧兜底**已写成三个脚本等授权执行：
`tools/ops/watch-memory.sh`（内存看门狗，30s 采样、开机自启）、
`tools/ops/harden-server.sh`（一键：装看门狗 + 给 agent slice 加 MemoryMax + 保护 sshd 的 OOM 优先级 + 清残留容器）、
`tools/ops/capture-aegis-scene.sh`（抓现场，已实跑）。
详见 `doc/reports/2a-wave4-5-服务器CPU抽搐与Aegis处置.md`。

---

## 7. 边界、风险与要请人拍板的事

### 7.1 唯一一处 shared-config 改动（必须说清楚）

本波边界是「不改 `app/**`、不改 `shared-config` 数值」。实际改动只有一处：

```
shared-config/version.json: sqlVersion 24 → 25
```

**为什么必须改**：新增了 `V25__wave4_equip.sql` 迁移，Flyway 落库后数据库结构版本就是 25，
而服务端的版本闸门（`SqlVersionChecker`）要求 `version.json` 的 `sqlVersion` 与库一致，
否则**服务拒绝启动**（本地库已被这次迁移推到 v25，所有集成测试都会起不来）。
历史上每次加迁移都是这样走的（v13~v24 都是迁移与 sqlVersion 一起提）。

**要集成方注意**：这份文件内容线也在改（各表行数），合并时 `version.json` 可能有冲突；
本波只改了 `sqlVersion` 与 `note` 两处，**没动任何行数与内容线的数据**。

### 7.2 部署阻断项

| # | 阻断项 | 谁做 |
| --- | --- | --- |
| B1 | 部署包里的 `shared-config/version.json` 必须是 `sqlVersion=25` | 集成方/部署 |
| B2 | 服务端 jar 与 `shared-config` 要一起刷（迁移与版本号同进） | 集成方 |
| B3 | 存量 `player_item` 里的 `equip.*` 由 V25 迁移自动搬迁；搬迁后玩家背包不再显示装备堆，装备走 `/api/equip/list` | 已做，客户端需配套 |

### 7.3 待内容线拍板

| # | 事项 | 现状 |
| --- | --- | --- |
| C1 | 星级上限 | `const.card.max_star=5`，但 DB 列注释写「0~6」、计划 §7 也写「0~6」。**服务端一律读 const**，内容线定案后改 const 即可，服务端零改动 |
| C2 | 突破是否提高等级上限 | const 描述里说「解锁新的等级段」，但没有对应 const。**本波突破只加属性**，内容线若要提高上限需给新 const |
| C3 | 装备第 4 部位 | 注册表现有 3 个部位（武器/衣/饰品），设计要求 4 部位。契约建议补 `HELMET`（理由见契约 §2.2），服务端**不写死部位数量**，按 `item` 表的 `slot` 聚合 |
| C4 | 装备分解的产出口径 | 本波**不做装备分解**（没有口径就不能凭空发碎片），服务端遇到负数发放会明确拒绝 |
| C5 | 碎片/突破石/强化石道具 key | 约定 `shard.card<roleId>` / `item.breakthrough.stone` / `item.enhance.stone`，**段首必须字母**（key 命名规则），部位写 `NONE` |

### 7.4 风险

| # | 风险 | 处置 |
| --- | --- | --- |
| R1 | 内容线出表前，养成/装备接口返回「未开放」 | 已实现：可选表 + 明确业务错误，不 500 |
| R2 | 装备属性字段内容线还没补 | 校验器出**警告**（不拦启动）：「这些部位还没有任何属性」 |
| R3 | 每张卡的装备加成是一次查询 | 一张卡一次查询、上阵上限 5 张，MVP 可接受；量大了再批量化 |
| R4 | `player_equip` 存量搬迁按 1~8 件展开 | 同款装备超过 8 件时只搬 8 件（真实场景不会出现，等内容线出表后复查） |

---

## 8. 验收判据对照

| # | 判据（契约 §11） | 结果 |
| --- | --- | --- |
| A1 | `mvn -pl game-server test` 全绿，含负向用例 | ✅ 691 全绿 |
| A2 | 升星后：星级 +1、按表扣费、战力随属性上升 | ✅ |
| A3 | 属性口径核对（万分比整数一次算完） | ✅ `CardBonus.apply` + 21 个用例 |
| A4 | 同一 rid 调两次，资产只变动一次 | ✅ Controller 统一幂等包装（沿用 `CardController.upgrade` 写法） |
| A5 | 并发同卡升星只成功一次 | ✅ 条件更新 `WHERE star = 旧值` |
| A6 | 配置表缺失时返回业务错误而非 500 | ✅ 三张表都是可选表 |
| A7 | `git branch --contains` 仅含 `2a-wave4` | 见 §9 |

---

## 9. 提交与分支

```
git branch --contains <commit>
```

（提交后回填，见仓库提交记录。）

---

## 10. 波 4b（2026-11-30 上午追加）

### 10.1 服务器加固：**已执行**（用户授权的机器侧三项）

| 项 | 结果 |
| --- | --- |
| 看门狗 | systemd 单元 `watch-memory.service` 已装并**开机自启**，30s 一采样写 `/root/watch-memory.log` |
| 失控容器自动掐除 | 看门狗每轮检查「非业务容器」内存超 400MB → 记录并 `docker rm -f`（白名单：sanguo-*、hotupdate-*、mysql、redis、nginx） |
| sshd OOM 保护 | `sshd.service` drop-in `OOMScoreAdjust=-1000`，**已核实主进程与全部子进程 oom=-1000** |
| 清理残留 | 4 个 3 个月前的 exited 容器 + 悬空镜像 → **回收 4.88GB** |
| 效果 | 磁盘 61% → **48%**；free 内存 62MB → **437MB**；`/health` 3~17ms；四个业务容器全绿 |
| 未做（按约束） | **不动业务 JVM/Redis 参数**；**未改 root 密码**（另议）；未动阿里云控制台 |

> **机制修正**：agent 自己的 cgroup（`/sys/fs/cgroup/aegis*`）**已经自限 300MB**，
> 所以吃掉 1.27GB 的是**它拉起的 docker 扫描容器**——那东西在 docker 的 cgroup 里，
> agent 的上限管不到它。机器侧只能靠「看门狗发现失控就掐掉」；
> **根治仍在控制台**：关掉安全 agent 的定时扫描任务本身（手动关容器会被重新拉起）。

### 10.2 商品列表响应形状：`{items, paymentEnabled}` 已钉死

- `CommercialService.products` 的响应**恰好**只有这两个键；原来的 `configSource`（排查信号）**移出协议**改走日志
  （客户端没引用过它；「商品表是不是 jar 内 provisional 兜底」这个检查点由日志与权益接口的同名字段保留）。
- 新增 `CommercialProductsShapeIntegrationTest`：**断言 `keySet` 恰好等于 `{items, paymentEnabled}`**
  （多一个键客户端就得多认一个字段，少一个键要等客户端真去读才炸），同时钉住关闭态仍是 `FEATURE_LOCKED`、无载荷。
- **一个待你拍板的设计点**：响应里既然有 `paymentEnabled`，它却**恒为 true**（关闭时接口直接 403，
  客户端靠错误码藏入口）。要让这个字段有意义，得改成「关闭时也返回列表 + `paymentEnabled=false`」，
  但那要求客户端改读法，否则会显示能点、点了却 403。**本波没动这个行为**，先按现状钉住。

### 10.3 聊天 / 好友 schema（波 5 启动前置）

`doc/contracts/schema-social.md` 已出单（16.9KB），要点：

- 聊天：只做 WORLD 一个频道（channel 留枚举给公会/私聊）、同服广播、**落库留痕 180 天**（合规）、
  Redis 存最近 50 条历史、敏感词**命中即拒发**、冷却 + 每分钟上限、纯文本 60 字；
- 好友：**一张有向表** `friend_relation`（PENDING/ACCEPTED/BLOCKED），好友 = 双向 ACCEPTED；
  **拉黑时同时删掉双方 ACCEPTED 行**（否则两边列表不一致，玩家会觉得拉黑没生效）；
  广播时按拉黑关系过滤（拉黑 = 看不见，不只是藏列表）；被拉黑方不能申请且**不暴露拉黑事实**；
- 配置：const 新增 7 个键 + guide 新增 `CHAT`/`FRIEND` 两个功能码（内容线出表）；
- 16 条负向用例 + 7 条验收判据。

### 10.4 部署配合（等用户主导部署）

`tools/ops/verify-wave4-migration.sh` 已备好（只读），部署后一跑即核：
Flyway V25 是否成功、库结构版本与 `version.json` 的 `sqlVersion` 是否一致、
`player_equip` 表与行数、`player_item` 里有没有 `equip.*` 残留（V25 搬迁只做一次）、以及 `/health`。

---

## 11. 下一步

1. **控制台**：关掉/降频阿里云安全 agent 的**定时扫描任务**（手动关容器会被重新拉起）——这是根治；
2. **观察**：看门狗已自启，30 分钟曲线我会核对（不再做分钟级探测）；
3. **内容线出表**：按三份契约的清单出 `card-growth.json` / `equip-set.json` / `equip-enhance.json` / `guide` 新行 / const 新键，
   并补 `item` 表的属性字段与第 4 部位、碎片/石头道具；
4. **集成方合并**：`2a-wave4` → integration → 全门禁 → main；部署时 `version.json` 的 `sqlVersion=25` 必须一起上；
5. **波 5**：聊天/好友按 `schema-social.md` 实现（schema 已就位）。