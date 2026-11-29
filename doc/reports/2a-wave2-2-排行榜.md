# 2a-wave2-2 排行榜（rank）服务端

- 日期：2026-11-29
- 分支：`2a-wave2`（worktree `E:\youxiworkspace\game-2a-wave2`）
- 契约：`doc/contracts/wave2-arena-mail-rank.md` §2（排行榜）、§0/§4（号段与评审点）
- 执行：MiniMax（2a 线）

> 本包只做**排行榜服务端**：读榜接口 + 写榜埋点 + 降级策略。
> 擂台（arena）与邮件公告（mail）是另外两个 worker 的活，本包没碰它们的目录。

---

## 1. 本次校验结论（先看这段）

- **MySQL 是真相、Redis 是热榜**：Redis 不可用时读榜自动降级 `ORDER BY ... LIMIT 100`，本机（无 Redis）实测走的就是这条路径。
- **名次口径**：分数降序 + playerId 升序；**同分共享名次**（1、1、3）；榜只回前 100 名 + 我的名次（我不在前 100 时也回名次与分数）。
- **写榜失败不影响业务**：写榜异常一律吞掉打 WARN；Redis 掉线还有 30 秒熔断冷却，不会在战斗流程里反复等 connect-timeout。
- **cmd 已占号**：1210 / 1211 / 1212，`WsCmd.java` 与 `0a-5-cmd-分配表.md` 同源更新。
- **实测**：`RankServiceIntegrationTest` 10/10 通过；`CardPowerIntegrationTest` 5/5、`FormationServiceIntegrationTest` 15/15 无回归；本地起服 REST 冒烟 8 项全通。

---

## 2. 文件清单

| 文件 | 动作 | 说明 |
|---|---|---|
| `serve/game-server/src/main/java/com/game/wave2/rank/RankType.java` | 新增 | 榜类型枚举（POWER / LEVEL / TOWER / BOSS_DAMAGE）+ 各类型的 **MySQL 真值 SQL** + extra 解析 |
| `serve/game-server/src/main/java/com/game/wave2/rank/RankService.java` | 新增 | 业务层：写榜 / 读榜 / 降级 / 重建 / Redis 熔断 |
| `serve/game-server/src/main/java/com/game/wave2/rank/RankController.java` | 新增 | REST：`/api/rank/list`、`/api/rank/me`、`/api/rank/rebuild` |
| `protocol/rank.proto` | 新增 | 协议契约（cmd 1210/1211/1212），风格照 `task.proto` |
| `serve/game-server/src/main/java/com/game/ws/WsCmd.java` | 改 | `RANK_BASE` 占位常量换成三个明确常量（**只改这三个**） |
| `serve/game-server/src/main/java/com/game/biz/LineupService.java` | 改 | 战力榜写点：`refreshPlayerPower` 里写一次榜（try/catch 包住） |
| `serve/game-server/src/test/java/com/game/biz/RankServiceIntegrationTest.java` | 新增 | 集成测试（连本机 MySQL） |
| `doc/reports/0a-5-cmd-分配表.md` | 改 | 波 2 排行榜 1210 段占号表 |

**没有新增迁移文件**，没有改既有 `protocol/*.proto`，没有动 `db/migration/**`。

---

## 3. 接口清单与 cmd 号段

| cmd | REST | 消息（proto） | 说明 |
|---|---|---|---|
| 1210 | `GET /api/rank/list` | `rank.RankListRequest/Response` | 前 100 名 + 我的名次 |
| 1211 | `GET /api/rank/me` | `rank.RankMeRequest/Response` | 只回我的名次与分数 |
| 1212 | `POST /api/rank/rebuild` | `rank.RankRebuildRequest/Response` | 按服重建（管理） |

常量：`WsCmd.RANK_LIST=1210`、`RANK_ME=1211`、`RANK_REBUILD=1212`（号段 1210~1219，剩下 7 个留给后续）。

### 请求参数

| 参数 | list / me | rebuild | 说明 |
|---|---|---|---|
| `type` | 必填 | 必填 | POWER / LEVEL / TOWER / BOSS_DAMAGE |
| `serverId` | 选填 | 选填 | 不传 = 玩家自己所在的服 |
| `bossId` | 仅 BOSS_DAMAGE | 仅 BOSS_DAMAGE | Boss id |
| `period` | 仅 BOSS_DAMAGE | 仅 BOSS_DAMAGE | 周期（ISO 周 `yyyy-Www`），不传按本周期 |

### 响应（`/api/rank/list`）

```json
{
  "type": "POWER", "serverId": 1, "key": "rank:power:1",
  "source": "MYSQL",          // REDIS = 热榜；MYSQL = 降级读真值
  "topN": 100,
  "entries": [ { "rank": 1, "playerId": 14949, "score": 4117099 } ],
  "myRank": 695, "myScore": 0, "ranked": true
}
```

- `myRank` 为 `-1` 表示不在榜上（仅 Boss 榜可能出现：没有该 Boss 该周期的记录行）。
- `ranked=false` 时 `myScore` 记 0。

---

## 4. Redis key 与真值口径

| 榜 | Redis key | MySQL 真值 | 备注 |
|---|---|---|---|
| 战力 POWER | `rank:power:{serverId}` | `player.power` | 由 `LineupService.refreshPlayerPower` 落库后写榜 |
| 等级 LEVEL | `rank:level:{serverId}` | `player.level` | 见 §6「等级榜写点待接」 |
| 爬塔 TOWER | `rank:tower:{serverId}` | `tower_record.max_floor` | **没有行 = 0 分**（LEFT JOIN，玩家仍在榜上） |
| Boss 伤害 BOSS_DAMAGE | `rank:bossdamage:{serverId}:{bossId}:{period}` | `world_boss_record.damage` | 按 boss_id + period 切榜；用周期累计值，不用 `SUM(world_boss_battle.damage)` |

- key 的类型段是**小写**（`power/level/tower/bossdamage`），与契约 §2.2 写的形态一致。
- ZSET member = 定长补零 19 位的 playerId（`RankStore.member`）：同分时字典序 == 数字序，名次不会随 id 位数漂。

### 名次口径（契约 §2.4）

1. 排序 = **分数降序、playerId 升序**（顺序稳定可复现）；
2. **同分共享名次**（1、1、3）：名次 = 「比我分高的人 + 1」，不是行号；
3. 榜只回前 100 名 + 我的名次；**我不在前 100 时仍然回我的名次与分数**。

实现上，热榜（Redis）与降级路径（MySQL）拿到的名次都会**按同分并列重算一遍**，避免同一个玩家在两条路径下看到不同的名次。

---

## 5. 降级策略

| 场景 | 行为 |
|---|---|
| Redis 正常 | 读 Redis ZSET；`source=REDIS` |
| Redis 不可用 | 读 MySQL `ORDER BY 分数 DESC, player_id ASC LIMIT 100`；`source=MYSQL` |
| Redis 正常但热榜为空 | 同样降级读 MySQL（热榜没灌过，别让玩家看到空榜） |
| 我不在热榜上 / 我的分数低于前 100 | 名次与分数回 MySQL 数一遍（`COUNT(score > 我的分数) + 1`） |
| 写榜失败（Redis 挂了 / 写炸了） | 只打 WARN，**不影响业务**；真相在 MySQL |
| Redis 掉线 | 30 秒熔断冷却（`REDIS_COOLDOWN_MILLIS`）：冷却期内不连 Redis，读榜走 MySQL、写榜跳过 |
| `rebuild` 时 Redis 不可用 | **跳过**：不清榜、不删任何数据，读榜本来就降级 MySQL |

> **为什么要熔断**：Redis 连不上时每次调用都要等 connect-timeout（2 秒），而写榜点在战力刷新（升卡、换阵、任务进度查询都会调）这种高频路径上。不熔断的话，Redis 挂一次能把整个战斗流程拖成 2 秒一卡——这正是「写榜不能拖垮战斗流程」要防的事。

---

## 6. 写榜埋点覆盖情况

| 榜 | 写点 | 状态 |
|---|---|---|
| 战力 POWER | `LineupService.refreshPlayerPower` 算完战力写一次 | **已接** |
| 等级 LEVEL | —— | **待接**（见下） |
| 爬塔 TOWER | `RankService.putTower(playerId, floor)` | **方法已提供**，写点由爬塔那条线接 |
| Boss 伤害 BOSS_DAMAGE | `RankService.putBossDamage(playerId, bossId, period, damage)` | **方法已提供**，写点由世界 Boss 那条线接 |

### 等级榜写点「待接」的原因

契约把等级榜的真值定成 `player.level`，但**本仓库目前没有任何一处推进 `player.level`**
（只有 `player_card.level` 在动，那是卡牌等级）。也就是说：

- 等级榜的**读**口径已经按契约写好（`player.level`，读的就是这一列）；
- 等级榜的**写**点没有触发源可挂——`RankService.putLevel(playerId, level)` 已提供，
  等内容线补上等级曲线、真正开始推进 `player.level` 的那条代码接上去即可；
- 顺带说明：本机库里 18697 个玩家中 18697 个 `level=1`、10 个 `level=5`
  （历史/其它线写入），所以这张榜现在不是死的，只是没有自动维护。

### 战力榜写点的写法

```java
public long refreshPlayerPower(long playerId) {
    long p = power(playerSide(playerId));
    jdbc.update("UPDATE player SET power = ? WHERE id = ?", p, playerId);
    try {
        ranks.putPower(playerId, p);          // 写榜失败绝不影响战力刷新
    } catch (RuntimeException e) {
        log.warn("[战力榜] 写榜失败，不影响战力刷新：player={} err={}", playerId, e.toString());
    }
    return p;
}
```

`refreshPlayerPower` 的调用方（升卡 `CardService`、换阵 `FormationController`、WS 存阵、任务进度查询）
都会顺带把战力榜刷新一遍——这正好覆盖契约里「升卡、换阵、领奖回血等战力变化时写」的口径。

---

## 7. 测试实测

### 7.1 集成测试

命令：

```
cd E:\youxiworkspace\game-2a-wave2\serve
mvn -B test -pl game-server -am "-Dtest=RankServiceIntegrationTest" "-Dsurefire.failIfNoSpecifiedTests=false"
```

> 注：PowerShell 里 `-D` 参数要加引号，否则 `-Dsurefire.failIfNoSpecifiedTests=false` 会被拆成非法 lifecycle phase。

**实测结果行：**

```
[INFO] Tests run: 10, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 24.14 s -- in com.game.biz.RankServiceIntegrationTest
[INFO] Tests run: 10, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

（本机没有 Redis，日志里能看到 `[排行榜] 写榜失败（降级 MySQL）: Unable to connect to Redis`
与 `[排行榜] 写榜跳过（Redis 冷却中）`——降级与熔断都真的跑到了。）

用例覆盖（10 条）：

| # | 用例 | 断言 |
|---|---|---|
| 1 | Redis 不可用时读榜降级 MySQL | `source=MYSQL`；按分数降序、playerId 升序；名次 1/2/3；我的名次 3、分数 100 |
| 2 | 同分共享名次 | 600→第 1；两个 500→**都是第 2**；400→第 4（1、1、3、4） |
| 3 | 我不在前 100 名 | 榜只回 100 条；我名次 **102**、分数 1、`ranked=true` |
| 4 | `/me` 只回名次与分数 | 不含 `entries` |
| 5 | 爬塔榜口径 | `tower_record.max_floor=42`；没有记录行的玩家按 **0 分在榜上** |
| 6 | Boss 伤害榜口径 | 按 boss_id + period 取 `world_boss_record.damage`；按伤害降序 |
| 7 | Boss 榜上没有记录行 | 名次 -1、分数 0、`ranked=false` |
| 8 | Redis key 口径 | `rank:power:1` / `rank:bossdamage:1:7:2026-W48` 等 |
| 9 | rebuild 不抛异常 | Redis 不可用时 `skipped=true`、`written=0`，**MySQL 数据一行没少** |
| 10 | 写榜失败不影响战力刷新 | 真 Redis 不可用时战力照常落库；注入「写榜必失败」的 RankStore 后战力结果不变、异常不外冒 |

测试用**专用测试服**（`RANK_TEST_*`，seq 取得很大以免别的用例按 `ORDER BY seq LIMIT 1` 选到它），
测完删除，玩家/账号一并清掉——不留垃圾数据（已核对：库里没有残留的 `RANK_TEST%` 区服）。

### 7.2 回归

```
[INFO] Tests run: 5,  Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.CardPowerIntegrationTest
[INFO] Tests run: 15, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.FormationServiceIntegrationTest
[INFO] Tests run: 10, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.RankServiceIntegrationTest
[INFO] Tests run: 30, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

（`LineupService` 构造函数加了 `RankService` 依赖，`CardPowerIntegrationTest` 与
`FormationServiceIntegrationTest` 走的是 Spring 注入，不受影响。）

### 7.3 真机 REST 冒烟（本地起服 `--spring.profiles.active=db --server.port=18099`）

```
LOGIN        playerId=19482 serverId=1 tokenLen=48
LIST_POWER   code=0 source=MYSQL topN=100 entries=100 myRank=695 myScore=0 ranked=True key=rank:power:1
LIST_POWER   top1 rank=1 playerId=14949 score=4117099
ME_POWER     code=0 myRank=695 myScore=0 ranked=True source=MYSQL
LIST_LEVEL   code=0 entries=100 myRank=11 top1score=5
LIST_TOWER   code=0 entries=100 top1score=99
LIST_BOSS    code=0 entries=0 myRank=-1 ranked=False
REBUILD      code=0 redis=False skipped=True written=0 key=rank:power:1
             msg=Redis 不可用，已跳过重建：读榜会自动降级读 MySQL，本次没有改动任何数据
BAD_TYPE     code=40001 msg=未知的排行榜类型：NOPE（可用：POWER / LEVEL / TOWER / BOSS_DAMAGE）
NO_TOKEN     code=40100
```

---

## 8. 部署注意

1. **Java 侧要带 `spring.data.redis.*`**：已在 `application-db.yml` 里配好，**密码走环境变量**
   `REDIS_PASSWORD`（服务器上的密码在 `/srv/sanguo/.env`，不进仓库）。
   环境变量：`REDIS_HOST`（默认 127.0.0.1）、`REDIS_PORT`（默认 6379）、`REDIS_PASSWORD`（默认空）。
2. **Redis 必须与 Java 进程同机或可达**：服务器上的 Redis 7 只绑 `127.0.0.1:6379`
   （`--maxmemory 128mb --maxmemory-policy noeviction`）。Java 进程不在同一台机器上就连不上——
   **连不上不会挂服**，读榜自动降级 MySQL（慢但正确），只是写榜不会生效。
3. **Redis 依赖已在 pom 里**（`spring-boot-starter-data-redis`），不需要额外装包。
4. **不配 Redis 也能起服**：RedisTemplate 是懒连接，配置缺失只是每次访问报一次 WARN。
5. `noeviction` 策略下榜不会自动淘汰；一个服的榜是几个 ZSET，内存占用可忽略。
6. **重建榜**：服务启动不清榜（契约要求）。榜空或热榜与真值不一致时，
   调 `POST /api/rank/rebuild {"type":"POWER","serverId":1}` 从 MySQL 全量灌回。

---

## 9. 边界与遗留

| # | 事项 | 现状 / 建议 |
|---|---|---|
| 1 | **等级榜写点未接** | 本仓库没有推进 `player.level` 的代码；`putLevel` 已提供，等等级曲线落地那条线接 |
| 2 | **爬塔 / Boss 写点未接** | 两个 public 方法已提供（`putTower` / `putBossDamage`），写点由对应那条线接（文件属于并行修改的 worker，本包没碰） |
| 3 | **rebuild 没有管理鉴权** | 本仓库没有 GM / 运营角色体系，接口只校验「已登录」。GM 入口落地后要补鉴权，否则任何登录玩家都能重建榜（重建是幂等的、只影响 Redis，风险有限，但不该长期裸奔） |
| 4 | **cmd 1210~1212 只走 REST** | 本包没进 WS 路由（`WsCommandRouter` 不在本包范围内）。WS 侧调这几个 cmd 会回 50100「尚未迁移到 WS」；迁移时在 `WsCommandRouter` 加 case 即可 |
| 5 | **Boss 榜的 MySQL 查询没有索引** | `world_boss_record` 主键是 `(player_id, boss_id, period)`，按 `(server_id, boss_id, period)` 过滤是全表扫。当前数据量下可接受（实测 121 行）；数据量上来后需要加索引——**本包按约束不新增迁移文件**，提给后续迁移批次 |
| 6 | **重建是「先 clear 再写」** | 重建途中 Redis 掉线会留下半份榜；此时读榜自动降级 MySQL（正确），Redis 恢复后重跑一次重建即可 |
| 7 | **榜只有前 100 名 + 我的名次** | 契约口径，没有「第 101~1000 名」的分页；客户端要更大范围时再加接口 |
| 8 | **Boss 榜的周期是 ISO 周** | `period` 用 `yyyy-Www`，与 `world_boss_record.period`、`WorldBossClock.weekPeriod()` 同口径；跨周自动换榜 |
| 9 | **同分并列会影响赛季奖励分档** | 契约 §4 评审点 #5：名次并列时，"第 5 名" 可能对应多个名次号。发奖分档若按名次号取档，要按「同分同奖」或「按 id 升序定唯一档位」明确，本包只负责名次口径本身 |
| 10 | **真 Redis 路径本机没跑到** | 本机没有 Redis，热榜读取分支（`source=REDIS`）与 `rebuild` 的写入分支**没有实测**，只测了降级分支。上服务器后建议跑一次 `rebuild` + `list` 验证 `source=REDIS` |

---

## 10. 附：与其它 worker 的交界

- `RankStore`（热榜存储层）由上游提供，本包**一行没改**，直接复用。
- `Wave1Time` / `Wave1Mode` / `wave1/**` 只读引用，未修改。
- 本包只改了 `com/game/biz/LineupService.java` 这一个 biz 文件；`com/game/biz/**` 的其它文件、
  `com/game/wave1/**`、`com/game/wave2/{mail,arena}/**` 全部未动。
- 本包未做 git add / commit / push。
