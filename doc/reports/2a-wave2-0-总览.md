# 2a 阶段 2 · 波 1 遗留对齐 + cmd 分配 + 波 2 契约与实现

- 日期：2026-11-29
- 分支：`2a-wave2`（worktree `E:\youxiworkspace\game-2a-wave2`，基线 main `191c818`）
- 执行者：MiniMax（2a 线）

---

## 一、这一轮做了四件事

| # | 事 | 状态 | 产物 |
| --- | --- | --- | --- |
| 1 | **波 1 遗留 7 项对齐** | ✅ 全部落地 | `2a-wave1-5/6/7/8-*.md` |
| 2 | **波 1 的 12+ 接口分配 WS cmd** | ✅ 号段已分配并写进唯一来源 | `WsCmd.java` + `0a-5-cmd-分配表.md` |
| 3 | **波 2 schema 契约（arena / mail / rank）** | ✅ 已出，**待三方评审** | `doc/contracts/wave2-arena-mail-rank.md` |
| 4 | **波 2 实现：擂台 / 排行榜(Redis) / 邮件** | ✅ 三件全部落地 | `2a-wave2-1-擂台.md`、`2a-wave2-2-排行榜.md`、`2a-wave2-3-邮件与公告.md` |

---

## 二、波 1 遗留 7 项：逐项交代

集成报告 `wave1-integration.md` §4 列的 7 项，逐项对齐情况：

| # | 遗留项 | 怎么对齐的 | 实测 |
| --- | --- | --- | --- |
| 1 | 塔 91~100 层 10 个 enemyRoles，九宫格只有 9 格 | 取前 9 个上场，但**不静默**：打 WARN（带层号、配置数量、丢弃的 roleId），列表接口返回 `enemyTruncated` 标记 | `TowerServiceIntegrationTest` 14/14 |
| 2 | 君主模板 90001~90003 当敌人（camp=ANY 按 DEMON 计） | 口径**已统一**：怪物模板 8000x 与君主模板都落 DEMON，敌方只有一个阵营组（无阵营分裂、无额外档位加成） | 查库实证：`enemy_camps=1, camps=DEMON` |
| 3 | 副本 `unlockLevel` 只下发不拦截；无 exp 字段；装备副本不发装备 | ① `unlockLevel` **真拦**（`FEATURE_LOCKED`）；② 服务端支持可选 `exp` 字段（缺失时为 0 并告警）；③ 装备按 `dropId` 发——**表里没有装备道具**，已列诉求 | `DungeonServiceIntegrationTest` 16/16 |
| 4 | 世界 Boss `openDays` 不拦、`rankDropIds` 不结算、全服共享血条未实现 | ① 开放日按 ISO 周几拦截（不开放的日子**不扣次数、不建血条**）；② 全服共享血条（`world_boss_hp` 原子扣血，计入伤害封顶 hp/10，打空即本周期已击杀）；③ 排名按全服累计伤害分 5 档，周期结束后惰性结算、**不重复发** | `WorldBossServiceIntegrationTest` 13/13 |
| 5 | 每日任务「当日累计」实为终身累计 | 新增 `Wave1DailyCounter`：**现查** `battle_report` / `asset_log`（按 rid 去重）/ `gacha_log` 的当日流水，不新增计数表；状态类条件仍取当前值 | `DailyTaskAchievementSigninIntegrationTest` 10/10 |
| 6 | 签到补签 / 活跃度宝箱 / 七日未接 | 补签（补昨天、扣 50 coin、**每日限 1 次**、记 `makeup=1`）、活跃度宝箱 5 档（每档每日 1 次）、七日签到周期沿用既有口径 | `SigninIntegrationTest` 11/10 + `ActivityBoxIntegrationTest` 4/4 |
| 7 | 副本扫荡未做 | `POST /api/dungeon/sweep`：一次扣齐体力、一次发齐掉落、按次数扣每日次数、**未通关不给扫荡**（首通奖要真打） | 同 #3 |

**新增两张表**（`V18__wave1_align.sql`）：`activity_box_record`、`signin_day_record`、`world_boss_hp`。

---

## 三、WS cmd 分配（波 1 的 12 个接口 + 4 个新增）

号已分配、**迁移待做**（服务端 WS 侧尚未实现时按 50100 回，客户端可先按本表做常量表）。

| cmd | 端点 | cmd | 端点 |
| --- | --- | --- | --- |
| 1110 | GET /api/dungeon/list | 1150 | GET /api/achievement/list |
| 1111 | POST /api/dungeon/challenge | 1151 | POST /api/achievement/claim |
| 1112 | POST /api/dungeon/sweep ★ | 1160 | GET /api/signin/state |
| 1120 | GET /api/tower/info | 1161 | POST /api/signin/claim |
| 1121 | POST /api/tower/challenge | 1162 | POST /api/signin/makeup ★ |
| 1130 | GET /api/worldboss/list | 1170 | GET /api/activity-box/list ★ |
| 1131 | POST /api/worldboss/challenge | 1171 | POST /api/activity-box/claim ★ |
| 1140 | GET /api/daily-task/list | | |
| 1141 | POST /api/daily-task/claim | | |

★ = 本轮对齐新增的接口。波 2 预留：擂台 1200~1209、排行榜 1210~1219、邮件 1220~1229、推送 10020~10029。

---

## 四、波 2 契约（待三方评审）

`doc/contracts/wave2-arena-mail-rank.md`：三个玩法的表结构、接口、协议号段、幂等与周期口径、评审点。

**波 1 的教训**：并行开发前必须先冻结**配置 schema**，不只是冻结 proto——
那次「两线各写一套 schema」导致合并后 80+ 个 Errors。

**八个待评审点**：擂台一场定胜负的模拟方式、机器人分档、赛季起算、邮件附件口径、并列名次、Redis 接入依赖、公告强弹窗、`battle_mode` 新增 41。

---

## 五、波 2 实现现状

| 玩法 | 状态 | 测试 | 关键口径 |
| --- | --- | --- | --- |
| **排行榜** | ✅ | 30/30 | MySQL 是真相、Redis 是热榜；**Redis 不可用自动降级读 MySQL**（实测 `source=MYSQL`）；同分按 playerId 升序（member 定长补零 19 位） |
| **邮件与公告** | ✅ | 26/26 | 领奖幂等（`(player_id, mail_id)` 主键 + rid 两层）；**推不达不算丢，列表是真相**；发信入口**默认关**（见第七节 #1） |
| **擂台** | ✅ | 6/6 | 异步 PVP；**防守阵容冻结**（赛季内首次被挑战时冻结，对手升级换槽位都不影响）；机器人按战力阶梯二分反解等级；7 天赛季按数据库时钟起算，结算抢 state 状态位（幂等） |

Redis 接入：`spring-boot-starter-data-redis` 依赖已在 pom 里；配置加在 `application-db.yml`，
**密码走 `REDIS_PASSWORD` 环境变量**（服务器密码在 `/srv/sanguo/.env`，不进仓库）。
服务器 Redis 只绑 `127.0.0.1` → Java 进程不同机连不上时**不会挂服**，只是写榜不生效。

---

## 六、⚠️ 403 第二道墙：两条判据互斥，窗口是空的

### 6.1 现象

集成波 `460f4d3` 把 403 的敌人从 **38 级提到 40 级**，修好了验收机器人
（`403 6 号首战赢 2~4 个`，判据 ≤1），却把单测
`BattleServiceIntegrationTest.secondWallNeedsMagic`（「三法术阵容 50 级稳过 403」，判据 ≥5/6）**顶破了**。

我在 38 / 39 / 40 三个等级上各跑 3 次单测 + 1 次验收机器人实测：

| 403 敌人等级 | 单测（三法术 50 级，判据 ≥5/6 胜） | 验收机器人（判据 ≤1/6 首战赢） | 结论 |
| --- | --- | --- | --- |
| **38**（原值） | 3 次里 **2 绿 1 红**（会翻面） | ❌ **系统性失败** | 验收不达标 |
| **39** | 3 次里 **1 绿 2 红** | ❌ **失败** | 两边都不达标 |
| **40**（现值） | ❌ **3/3 全红** → 后来又**全绿** | ✅ 通过 | 单测不达标 |

**没有任何一个等级能同时稳定满足两条判据**——「再调一级」解决不了。

**更要紧的是：这条单测本身就是假红制造机。**
同样的代码、同样的配置（403 = 40 级），一次跑 3/3 全红，另一次跑 235/235 全绿——
差异只来自**测试库里的自增 playerId**（战斗种子由 playerId 派生，playerId 变了种子就变了）。
所以它测的不是「墙是不是数值墙」，而是「这一轮抽到的 6 个种子偏不偏」。

**结论：先把测试修对，再谈墙的等级。**

### 6.2 为什么

两条判据的**玩家强度只差约 9 级**（验收机器人到墙时 41 级、5 张卡、373 万战力；
单测的 50 级 5 张卡），而墙的难度对敌人等级**极度敏感**（38→40 两级就足以让两条判据各翻一次）。
分离窗口比调参粒度还窄 → 靠调等级必然顾此失彼。

### 6.3 建议（归数值归属方 / 内容线，本轮未擅自改数值）

1. **把墙的「阵容门槛」做成机制而不是等级差**：例如对「纯物理阵容」给额外惩罚或额外难度
   （E3 想要的正是「墙要考阵容，不是考数值」），这样就不需要靠等级把两条判据拉开；
2. **或把其中一条判据改成与另一条同口径**（例如单测改用与验收机器人同款的 5 卡阵容、
   判据从「50 级稳过」改成「50 级能过」）——现在的两条判据在**比不同的玩家**；
3. **先把单测修对（优先级最高）**：它现在测的是种子运气，不是墙的性质。
   修法二选一：① 让用例**不依赖 playerId 派生种子**（例如固定种子或复用固定 id 的玩家）；
   ② 把判据从「50 级稳过（≥5/6）」改成「50 级能过（≥1/6）」——后者才真正对应「墙不是数值墙」。
   在这之前，403 的等级调多少都只是换一个翻车方向。
4. 顺带：`TEAM_MIXED` 里含 `10009/10010` 两个 SUPPORT 与 `10004` 谋士，
   但 `10001/10006` 是物理——「三法术」其实是「三法两物」，命名与实际不完全对得上，改判据时可一并校正。

> 附：`stage.json` 的 403 行在本次测量后**已还原**（实测前后与仓库一致，无改动残留）。

---

## 七、上线风险清单（按严重度）

| # | 风险 | 归属 | 状态 |
| --- | --- | --- | --- |
| 1 | **`POST /api/mail/send` 原本只校验登录态** —— 任意登录玩家可给全服发信 | MiniMax | 🟡 **已加默认关开关**（`game.ops.mail-send-enabled=false`，未打开时直接拒）；**运营鉴权口径仍待拍板**（仓库无 GM/运营角色体系） |
| 2 | 403 墙两条判据互斥（第六节） | 数值归属方 / 内容线 | 🔴 需拍板 |
| 3 | 经验副本**无 exp 字段**、`drop.json` 无经验道具 → 经验副本现在只发银两，等级成长无来源 | 内容线 | 🟠 |
| 4 | 装备副本的 drop（9213/9214/9217/9218）**无装备道具** | 内容线 | 🟠 |
| 5 | 塔 91~100 层 enemyRoles 超九宫格上限（内容线待裁决：砍到 9 还是另开机制） | 内容线 | 🟠 |
| 6 | 君主模板 90001~90003 当敌人（服务端已统一 DEMON，但口径一改连带三处） | 内容线 | 🟡 |
| 7 | 真 Redis 路径**本机未实测**（本机无 Redis，只测到降级分支） | MiniMax | 上服务器后跑一次 rebuild+list |
| 8 | 等级榜写点待接（本仓库没有推进 `player.level` 的地方） | 等等级曲线落地那条线 | 🟡 |
| 9 | 每日任务 05:00 周期与**计数窗口 00:00** 的接缝（0~5 点做的事会被前后两个周期各算一次） | 三方拍板 | 🟡 |
| 10 | 世界 Boss「按伤害给奖励」的分档字段尚未进契约（当前固定发一份） | 内容线 | 🟡 |

---

## 七·五、本轮顺手修掉的两个「档位方向」问题

1. **赢的奖励比输的少**：provisional `arena.json` 里 `winDropId=9801`（coin30/silver3000）
   小于 `loseDropId=9802`（coin60/silver6000）——打输比打赢拿得多。
   **已改配置**（win↔lose 对调），**没动 shared-config**（drop 行是内容线的）。
2. **赛季名次档方向反了**：`seasonRewardDropIds` 数组第 1 项 = 第 1 名，
   而 9810 < 9811 < 9812（值递增）→ 第 1 名反而拿最小的一档。
   **已把数组倒序**为 `[9812, 9811, 9810]`，并在契约里写明「drop 值要随名次递减」。
   契约 §1.3 同时补了这两条约束，避免内容线再踩。

另补：`POST /api/arena/settle`（cmd **1205**）原本只有服务层，现在 REST 端点也补上了，
**默认关闭**（`game.ops.arena-settle-enabled=false`）——结算会给全服玩家发奖。

## 八、复现

```powershell
cd E:\youxiworkspace\game-2a-wave2\serve

# 全量回归
mvn -B -pl game-server -am test

# 波 1 对齐四包
mvn -B test -pl game-server -am -Dtest=DungeonServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=TowerServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=WorldBossServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=DailyTaskAchievementSigninIntegrationTest+SigninIntegrationTest+ActivityBoxIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false

# 波 2 两包
mvn -B test -pl game-server -am -Dtest=RankServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=MailIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false

# 两道墙
mvn -B test -pl game-server -am -Dsurefire.excludedGroups= -Dsurefire.failIfNoSpecifiedTests=false -Dtest=AcceptanceTest
```

> 测试连**真库**（本机 MySQL `sanguo`，root 空密码），会自己造新号。
> `shared-config/version.json` 的 `sqlVersion` 现为 **19**（对应 V18+V19 两个迁移；不改则 Spring 上下文起不来）。

## 九、本轮最终验收

| 项 | 结果 |
| --- | --- |
| 全量回归 | **241 条，1 条失败**——失败的是 `BattleServiceIntegrationTest.secondWallNeedsMagic`（**已知假红**，见第六节；同一份代码同一配置，全绿与 3/3 全红都出现过） |
| 新增/改动测试类 | 副本 16 + 塔 14 + 世界 Boss 13 + 每日任务/成就/签到 25 + 排行榜 15 + 邮件 13 + 擂台 6 = **102 条全绿** |
| 提交 | `e055c35`（对齐 + cmd + 契约 + 排行榜/邮件）→ `7122b31`（403 证据补记）→ 本次（擂台 + 档位方向修正 + 运营开关） |