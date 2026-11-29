# 2a 波 1 · 工作包 6：世界 Boss 对齐遗留（开放日 / 全服共享血条 / 排名结算）

> 范围：`serve/game-server/src/main/java/com/game/wave1/worldboss/**` + `WorldBossServiceIntegrationTest` + 本报告。
> 分支 `2a-wave2`，基线 main `191c818`。
> **没有**改迁移脚本、`shared-config/**`、`app/**`、`lab/**`、`serve/config-loader/**`、`serve/sim-core/**`、`protocol/**`，也**没有**改公共骨架（`Wave1Config/Wave1Time/Wave1Mode/Wave1Progress/Wave1DailyCounter`）与 `BattleService/SettleService`。
> 本包对应波 1 集成报告 §4「没做完的」第 4 项（`2a-wave1-config-alignment.md` §八 第 7、8 条）。

---

## 一、这次补齐了什么

表注原文（`shared-config/world-boss.json`）：

> 每周 3 次挑战机会（周一/周三/周五各开一次），全服按累计伤害排名结算。modeId=31 由 MiniMax BattleMode 配置对齐（DAMAGE_RANK / maxRounds=30 / 允许替补 / 入场 buff 由 bossPhases 挂）。hp 为全服共享血条总量，单次伤害上限 = hp/10 防止一人秒杀。

这句话里有四条规则，此前服务端只实现了「每周 3 次」「打一次算一次伤害」「发参战奖」：

| # | 规则 | 之前 | 现在 |
| --- | --- | --- | --- |
| 1 | **开放日**（周一/周三/周五各开一次） | 只下发 `openDays/open`，**不拦截** | 挑战时按 ISO 周几拦截，报 `FEATURE_LOCKED`，报错里写清开放日 |
| 2 | **每周 3 次** | 有（跨开放日累计） | 保留，并补测试证明它与开放日是两条独立规则 |
| 3 | **全服共享血条** | 没有（每场战斗 Boss 都是满血 1.2 亿） | 有：`world_boss_hp` 按 `(boss_id, server_id, period)` 共享，原子扣血，单次上限 hp/10，打空即本周期已击杀 |
| 4 | **名次结算**（`rankDropIds` 5 档） | 只下发 `rankRewards[]`，**从不结算** | 有：周期结束后的首次访问惰性结算上一周期，按全服累计伤害排名发奖，结算过一次不重复发 |

---

## 二、口径（只有一份实现，都落在代码注释里）

### 2.1 开放日与次数：两件事

| 项 | 口径 | 为什么这么定 |
| --- | --- | --- |
| 开放日判定 | `openDays` 是 **ISO 周几**（1=周一 … 7=周日），拿「今天」（`WorldBossClock.today()`，运营时区 Asia/Shanghai）比 | 表注写的是「周一/周三/周五」，ISO 口径与 `DayOfWeek.getValue()` 一致，不用自己另定一套 |
| 拦截点 | 在**占次数之前**、在**建血条之前** | 不开放的日子不该扣玩家次数，也不该凭空建出血条 |
| 报错 | `BizException(FEATURE_LOCKED, "世界 Boss 今天不开放（开放日：周一/周三/周五）")` | 只说「今天不开放」玩家会当成 bug 或去骂客服；把开放日写出来一句话就说清了 |
| 次数 | `weeklyAttempts=3` 是「每周 3 次」，**跨开放日累计**：周一用掉一次，周三还能再打两次 | 表注两句话并列（每周 3 次 / 周一三五各开一次），次数与开放日是两个维度 |
| 次数上限来源 | 逐 Boss 的 `weeklyAttempts`（没有表级默认值） | 内容线给每个 Boss 单独配的 |
| 跨周 | `world_boss_record` 主键 `(player_id, boss_id, period)`，`period` = ISO 周 `yyyy-Www` | 周期进主键 = 跨周自动重置，不靠定时任务清零 |

### 2.2 伤害与共享血条：口径与理由

**血条是什么**：`world_boss_hp` 一行 = 「某区服、某周、某个 Boss 的一条血」，
主键 `(boss_id, server_id, period)`。同区服同周的所有玩家打的是**同一条**血。
本周第一次挑战时按配置 `hp` 建行（`total_hp = hp_left = hp = 120000000`），跨周 `period` 变 → 自动是新的一条。

**「单次伤害上限 = hp/10」的读法**：表注的落点是「**防止一人秒杀**」，
限制的是<b>计入共享血条</b>的量，不是战斗里飘的数字。所以实现为：

```
计入血条的伤害 = min(事件流累加的原始伤害, hp / 10)
```

- 战斗里玩家该打多少还打多少（事件流是客户端播的那一份，服务端不另算一套）；
- <b>记账</b>时封顶在 `hp/10`：一个人打满 30 回合约进 `hp/10`，要打空整条血至少 10 个满额挑战，全服一起打才打得空；
- 榜单、玩家累计、共享血条用的是<b>同一个被封顶后的数</b>，不会出现「榜单算你 3000 万、血条只认 1200 万」的分叉。

另一种读法是「战斗内 Boss 的血量设成 hp/10」，两者推出的上限一样（单次最多计入 hp/10），
但会改动既有测试「战报里 Boss 的 maxHp = 120000000」的口径，且本次任务书明确「战斗里的敌方血量用 hp」，
所以<b>战斗内敌方血量仍取配置 `hp`</b>（120000000），封顶只在记账层做。
响应里同时给两个数：`damage`（计入血条 = 进榜单的数）与 `rawDamage`（事件流原始累加）。

**扣血必须原子**：`UPDATE world_boss_hp SET hp_left = hp_left - ? WHERE ... AND hp_left >= ?`，
靠影响行数判成败；扣不动（血被并发扣空）就按 0 算，响应里用 `hpLeft/bossKilled` 说明。
扣不动时会重读一次剩余血量再扣（最多 3 次），这样「两个人同时打最后一点血」不会有一方白打。

**血条打空**：`hp_left <= 0` = 本周期该 Boss 已被击杀 → 再挑战直接拒绝（「世界 Boss 本周已被击杀（下周血条重置）」），
列表接口 `bossKilled=true`。跨周自动开新的一条。

### 2.3 名次结算：时机与幂等

| 项 | 口径 |
| --- | --- |
| 排名范围 | **同区服、同周、同一个 Boss**，按 `world_boss_battle` 里每个玩家的 `SUM(damage)` 降序；分数相同按 `player_id` 升序（名次必须稳定） |
| 分档 | 第 1 名拿 `rankDropIds[0]`，第 2 名拿 `rankDropIds[1]`……前 5 名有奖（第 6 名往后没有） |
| **结算时机** | **周期结束后的首次访问触发上一周期的惰性结算**。「访问」= 打开列表（`/api/worldboss/list`）或发起挑战（`/api/worldboss/challenge`），两者都会触发 |
| 为什么惰性 | 不用定时任务，就不会有「周期切换那一瞬间准点跑、跑失败就漏发」；玩家下次上线自动补上 |
| 回溯范围 | 只结算「当前周期之前」有数据的周期（最多回溯 8 个）。**玩家几周没上线会漏掉更早那周的名次奖**——这是已知取舍，见 §六 |
| **幂等** | 「结算过一次不能重复发」：每次发奖用**可复算**的 rid `worldboss-rank:{bossId}:{period}:{playerId}` 写进 `asset_log`，这个 rid 就是「这一档名次已发过」的标记；发之前先锁住收奖人钱包行，再做一次**加锁读**（`SELECT ... FOR UPDATE`）确认标记不在 |
| 为什么用加锁读 | 普通读走事务快照：两个并发结算都读到「没发过」就会各发一份。加锁读读的是最新已提交的数据 |
| 为什么锁顺序固定 | 按名次从小到大锁钱包，两个并发结算不会互相等死 |
| 为什么不用 IdempotentService | 它的记录有 TTL（`idempotency.ttl_seconds=600`）会被定时清理，拿它当「本周结算过」的永久标记，十分钟后标记就没了，下次访问会再发一份 |
| **参与奖** | `participateDropId` **挑战成功当场发**（不论胜负），不等结算：打完就能拿到手，比「下周回来领」少一次客诉 |
| 结算失败 | 不影响玩家玩：结算异常只记日志，下一次访问会重试（标记没写进去） |

**结算来源（`asset_log.reason`）**：

| reason | 含义 | rid |
| --- | --- | --- |
| `WORLD_BOSS` | 参战奖（挑战当场发） | 客户端的挑战请求 id |
| `WORLD_BOSS_RANK` | **名次奖（本次新增，字面量）** | `worldboss-rank:{bossId}:{period}:{playerId}` |

---

## 三、文件清单与关键改动

| 文件 | 改动 |
| --- | --- |
| `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossClock.java`（新增） | 世界 Boss 的「今天 / 本周」口径。运营时区固定 Asia/Shanghai；`period` 算法与 `Wave1Time.weekPeriod()` 逐字一致（ISO 周），但「今天」来自**注入的 `Clock`**——所以测试能拨时间，生产逻辑一行没改 |
| `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossHp.java`（新增） | 全服共享血条：建行、读、条件更新原子扣血（带重试）、封顶规则 `capForBar(raw, total) = min(raw, total/10)` |
| `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossRankSettler.java`（新增） | 名次结算：周期选择、排名查询、按名次发奖、幂等（固定 rid + 钱包行锁 + 加锁读）。独立事务，与挑战流程不共用事务（避免交叉锁钱包死锁） |
| `serve/game-server/src/main/java/com/game/wave1/worldboss/WorldBossService.java`（改） | ① 开放日拦截（`FEATURE_LOCKED`）；② 共享血条：建行 / 已击杀拒绝 / 原子扣血；③ 伤害改用「封顶后计入血条」的值落明细与累计；④ 列表下发 `openDaysText/open/hpTotal/hpLeft/bossKilled/maxDamagePerChallenge/remainingAttempts`；⑤ 列表与挑战都触发上一周期的惰性结算；⑥ 响应补 `rawDamage/hpLeft/hpDeducted/bossKilled/openDaysText` |
| `serve/game-server/src/test/java/com/game/biz/WorldBossServiceIntegrationTest.java`（改） | 既有 4 条保留；**追加 9 条**（见 §四）；新增可拨动时钟（`@TestConfiguration` + `@Primary Clock`）、按服隔离的专用测试服、血条重置辅助 |
| `doc/reports/2a-wave1-6-世界Boss对齐.md`（新增） | 本报告 |

**公共类与迁移一个没动**：`Wave1Config / Wave1Time / Wave1Mode / Wave1Progress / Wave1DailyCounter`、
`BattleService / SettleService / IdempotentService`、`db/migration/**`（V18 的 `world_boss_hp` 由维护者提供，本包直接用）。

---

## 四、测试

### 4.1 新增/保留的用例（13 条）

| # | 用例 | 断言要点 |
| --- | --- | --- |
| 1 | 挑战一次世界 Boss（既有） | 战报 `battle_mode=31`、Boss 显式 hp/atk/def 落到敌方单位、伤害入账、排行里有自己、配置字段按表下发 |
| 2 | 本周次数用完后再挑战被拒（既有） | 报「次数」，次数不多扣、不留明细 |
| 3 | Boss 不存在被拒（既有） | 报「不存在」，不占次数、不留明细 |
| 4 | 同一个 rid 重放只累计一次（既有） | 伤害只累计一次、参战奖励只发一次 |
| 5 | **今天不在 openDays → 拒绝** | `ErrorCode.FEATURE_LOCKED`；报错含「不开放」与「周一/周三/周五」；不占次数、不留明细；列表 `open=false` |
| 6 | **开放日当天可挑战，次数按次扣** | 周三 `open=true`；打一次 `attempts=1 / remainingAttempts=2` |
| 7 | **次数用完 → 拒绝，且换个开放日仍是「次数」** | 周三用完 3 次后，周五再打报的是「次数」而不是「不开放」→ 证明两条规则独立 |
| 8 | **两名玩家打同一个 Boss：共享血条被扣两次** | 扣掉总量 = 两人计入伤害之和；`total_hp=120000000`；别的区服的血条不受影响 |
| 9 | **血条打空 → 再挑战被拒** | 剩 1 点时只能扣 1（不扣成负数）；血条归零后 `bossKilled=true`；第三次被拒且不占次数 |
| 10 | **单次计入血条的伤害 ≤ hp/10** | `maxDamagePerChallenge=hp/10`；扣血量 = 计入伤害 ≤ hp/10；封顶函数对超限伤害返回 hp/10 |
| 11 | **名次奖结算** | 构造上一周期名次 → 访问列表触发结算 → 第 1 名拿 `rankDropIds[0]`、第 2 名拿 `rankDropIds[1]`，发到对应玩家钱包；重复访问不重复发 |
| 12 | **参与奖挑战即发** | 钱包当场到账；`asset_log` 有 `reason=WORLD_BOSS`、`rid=挑战请求 id` 的流水（每资源一条） |
| 13 | **同一 rid 重放不重复扣血条、不重复发奖** | 血条剩余量与钱包余额与第一次完全一致 |

### 4.2 实测结果

```
tests=13 succeeded=13 failed=0 skipped=0        # 连跑两次都是 13/13
```

**跑法（维护者给的命令）**：

```
cd E:\youxiworkspace\game-2a-wave2\serve
mvn -B test -pl game-server -am -Dtest=WorldBossServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
```

**实测输出**：

```
[INFO] Tests run: 13, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 18.90 s -- in com.game.biz.WorldBossServiceIntegrationTest
[INFO] Tests run: 13, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

**过程中的两个插曲（都不在本包范围内，本包没有去改别人的文件）**：

1. 第一次跑这条命令时，`game-server` 的**主源码编译**先失败，报错来自另一个 worker 的新文件
   `serve/game-server/src/main/java/com/game/wave2/rank/RankStore.java:161`
   （`ZSetOperations.members(String)` 在本仓库的 spring-data-redis 版本里不存在）。
   按任务约定「别的包的编译错误先重跑一次、不要改别人的文件」，本包没碰那个文件；
   等对方改好后重跑即通过。
2. `SqlVersionChecker` 一度把上下文卡住（库已到 v19、`version.json` 仍声明 17），
   期间本包用一份**仓库外**的 `shared-config` 副本（`sqlVersion` 改 19）+ JUnit Platform Launcher
   跑了同一批用例做等价验证（13/13，连跑两次一致）。
   仓库里的 `shared-config/**` 一个字节都没改。

共享血条是**跨运行持久**的（同一周同一条血），所以三个血条用例在开头显式重置本服本周的血条，
保证反复跑都成立。

---

## 五、诉求（要维护者做，本包没做也不该做）

### 5.1 `shared-config/version.json` 的 `sqlVersion`（已被 wave2 worker 调到 19）

本包跑测试期间出现过这个卡点（**当时**库已到 v19、声明还停在 17）：

```
数据库结构版本与配置声明不一致，拒绝启动：数据库当前 v19（flyway_schema_history），
version.json 声明 sqlVersion=17
```

- V18（`world_boss_hp`，本包要用）与 V19（`V19__wave2_arena_mail.sql`，wave2 worker 加的）都已进库；
- wave2 worker 已把 `shared-config/version.json` 的 `sqlVersion` 调到 **19**（11:08 复跑通过：
  「数据库结构版本校验通过 sqlVersion=19」）。

**规则留在这里**：`SqlVersionChecker` 是「不一致就拒绝启动」的硬门禁，
**再加一个迁移脚本就必须把 `sqlVersion` 加 1**，否则所有连库的集成测试都起不来（不只本包的用例）。
该文件由导表工具生成，属于内容线/维护者的口径，本包没动。

### 5.2 【可选】一张名次结算台账表 `world_boss_settle`

当前实现的幂等是「`asset_log` 里一条固定 rid 的流水 + 收奖人钱包行锁」，**能跑、能防重复发**，
但运营查「本周名次奖到底发完了吗」只能去查 `asset_log`（那里混着参战奖）。
若要一张显式台账，建议（**本包没有新增迁移，等维护者加**）：

```sql
CREATE TABLE IF NOT EXISTS `world_boss_settle` (
    `boss_id`    INT UNSIGNED    NOT NULL COMMENT 'world-boss.json 的 id',
    `server_id`  INT UNSIGNED    NOT NULL COMMENT '区服',
    `period`     VARCHAR(10)     NOT NULL COMMENT 'ISO 周 yyyy-Www（被结算的那一周）',
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `rank`       INT UNSIGNED    NOT NULL COMMENT '名次（1 起）',
    `damage`     BIGINT UNSIGNED NOT NULL COMMENT '结算时的累计伤害',
    `drop_id`    INT UNSIGNED    NOT NULL COMMENT 'world-boss.json rankDropIds[rank-1]',
    `settled_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`boss_id`, `server_id`, `period`, `player_id`),
    KEY `idx_wbs_rank` (`server_id`, `period`, `boss_id`, `rank`),
    CONSTRAINT `fk_wbs_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '世界 Boss 名次奖结算台账';
```

主键 `(boss_id, server_id, period, player_id)` 本身就是幂等凭据（插不进去 = 已结算过），
比现在的「asset_log 标记 + 行锁」更直观；加表后本包的结算器应改为「先插台账、插不进去就跳过」。
上线时还需要一份历史数据回填脚本（把已发过的 `WORLD_BOSS_RANK` 流水回填成台账行）。

### 5.3 【可选】`world_boss_battle` 加一列 `raw_damage`

现在明细表里的 `damage` 存的是**封顶后计入共享血条与榜单**的伤害，
事件流原始累加只在响应里（`rawDamage`）出现，库里查不到。
若运营要复核「谁打了一次 500 万」，建议加列：

```sql
ALTER TABLE `world_boss_battle`
    ADD COLUMN `raw_damage` BIGINT UNSIGNED NOT NULL DEFAULT 0
        COMMENT '事件流原始累加伤害（damage 是封顶后计入共享血条与榜单的伤害）' AFTER `damage`;
```

---

## 六、边界与遗留

1. **不动的**：共享骨架（`Wave1Time` 等）、`BattleService` / `SettleService`、迁移脚本、`shared-config/**`。
   「今天」的可拨动时钟做在 `worldboss` 包内（`WorldBossClock`），没有污染公共骨架。
2. **战斗内敌方血量仍取配置 `hp`（1.2 亿）**——按任务口径。副作用：`bossPhases` 的阶段阈值
   （`hpPctBelow` 5000 / 2000，即 50% / 20%）是相对敌方血量算的，单场战斗很难打到那么低，
   所以<b>阶段 buff 在单场内基本不会触发</b>。若内容线希望阶段可见，需要二选一：
   战斗内敌方血量改用「共享血条剩余量」，或把阶段阈值按 `hp/10` 的量级重配。**这条提给内容线裁决**。
3. **结算回溯上限 8 个周期**：玩家几周没上线再回来，更早那周的名次奖不会补发
   （数据还在库里，人工可补）。可接受与否由产品定。
4. **封顶值与榜单的一致性**：封顶后计入的数才是榜单分。如果产品希望榜单按<b>原始伤害</b>排
   （而只有血条按封顶扣），需要改一处口径（明细表存原始值、榜单聚合时再封顶），
   本次按「榜单与血条同一把尺子」实现。
5. **并发**：扣血是条件更新（并发不会扣成负数、不会超扣）；名次发奖是钱包行锁 + 加锁读
   （并发结算不会重复发）。两条都做了并发安全，但**没有写并发压测用例**
   （需要多线程打同一个 Boss），本包只验证了单线程语义与幂等重放。
6. **`world_boss_hp.total_hp` 取本周第一次挑战时的配置值**：内容线中途改 `hp` 不会改到本周已有的血条
   （跨周才生效），避免「血条总量在周中变了，扣血口径分叉」。
7. **本包没有改任何 git 状态**（无 add / commit / push），也没删改别人的文件。
