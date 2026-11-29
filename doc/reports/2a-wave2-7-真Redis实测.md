# 2a 真 Redis 实测（上线风险清单 #7）

- 日期：2026-11-29
- 范围：排行榜的热榜路径（`wave2/rank`）在**真 Redis** 上跑通
- 分支：`2a-wave2b`（基线 main `33d9b37`）

---

## 一、结论

**风险 #7 关闭**：真 Redis 路径此前只在纸面上存在（`RankServiceIntegrationTest` 跑的是
「Redis 不可用 → 降级读 MySQL」那条路）。现在用 SSH 隧道连服务器上的真 Redis 实测，
**3 个用例全绿（Skipped: 0）**。

| 项 | 结果 |
| --- | --- |
| 服务可达性 | 服务器 `8.145.55.171` 的 Redis 7（只绑 127.0.0.1）经 `ssh -L 16379:127.0.0.1:6379` 隧道可达 |
| 鉴权 | `AUTH` → `+OK`；`PING` → `+PONG` |
| 隔离 | 实测跑在 **db15**，**db0（线上热榜库）零写入**（实测后 `db0 DBSIZE=0`、`KEYS rank:*` 为空） |
| 写榜 | `putPower` 落 Redis 成功 |
| 读榜 | `list` / `me` 的 `source` = **REDIS**（不是降级的 MYSQL） |
| 名次口径 | Redis 与 MySQL **一致**（并列名次 1、2、2、4） |
| rebuild | `rebuild` 从 MySQL 灌回 Redis（`redis=true`、`written≥2`），清掉热榜后重建仍能读出来 |
| 清理 | 用例结束清掉自己的 key；实测后 db15 与 db0 的 `rank:*` 均为空 |

---

## 二、怎么跑（可复现）

```powershell
# 1. 开隧道（服务器 Redis 只绑 127.0.0.1）
ssh -N -L 16379:127.0.0.1:6379 root@8.145.55.171

# 2. 跑（password 取服务器 /srv/sanguo/.env 的 REDIS_PASSWORD）
cd E:\youxiworkspace\game-2a-wave2b\serve
mvn -B test -pl game-server -am -Dtest=RankRedisLiveIntegrationTest `
    -Dsurefire.failIfNoSpecifiedTests=false `
    -Dspring.data.redis.host=127.0.0.1 -Dspring.data.redis.port=16379 `
    -Dspring.data.redis.password=<password> -Dspring.data.redis.database=15
```

实测输出：

```
[INFO] Tests run: 3, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 15.46 s -- in com.game.biz.RankRedisLiveIntegrationTest
```

> **隧道要用常驻进程**：`Start-Process` 起的 ssh 会在工具调用结束时被回收，
> 隧道一断，测试就变成「Skipped: 3」（不是失败）。跑之前先确认端口可达。

## 三、两条安全闸（写进测试里）

1. **连不上 Redis → 跳过，不是失败**：CI 没有 Redis 时不该红；
   跳过与通过的区分很重要——「Skipped」说明这条路**没被验到**，不能当绿看。
2. **拒绝在 db0 上跑**：db0 是线上热榜库，测试写进去会污染玩家的真实榜单。
   必须显式指定非 0 库（本轮用 15）。这条闸是断言，不是注释。

---

## 四、实测暴露的两个问题

### 4.1 「热榜只有写进去的人才在榜上」→ 上线必须 rebuild 一次

- `list` 的逻辑是「Redis 有数据就信 Redis，不与 MySQL 合并」；
- 而写榜点是**战力变化时**（升卡、换阵、任务进度查询）才写；
- ⇒ **上线瞬间，老玩家的战力一个都不在 Redis 里**，榜会显示成「只有刚动过的人」，
  直到他们下次改阵容才出现。看起来像功能坏了。

**处置（上线清单里的一条）**：部署后**按服 rebuild 一次**（`POST /api/rank/rebuild`，cmd 1212）。
或者更彻底：读榜时发现 Redis 的条目数远少于 MySQL 的玩家数就自动重建——
但那是热榜完整性策略，属于设计决策，本轮没擅自加。

### 4.2 同分名次：Redis 与 MySQL 必须是同一套算法

- MySQL 路径的名次 = 「比我分高的人数 + 1」→ 并列（1、2、2、4）；
- Redis 的 `ZREVRANK` 给的是**位置序号**（1、2、3），直接用会让同一份数据在
  「Redis 在线」与「Redis 挂掉降级」两种情况下**名次不一样**；
- 现实现已经用 `withSharedRanks` / `sharedRankOf` 把两边都换算成并列名次 ✓，
  本轮实测确认**两边口径一致**（本次用例就是照降级路径的同阵容断言写的）。

> 这个坑值得留着测试：它正是「榜查错了是信任问题」的典型形态，
> 而**只有真 Redis 跑一遍才暴露得出来**（降级路径永远看不到）。

---

## 五、给内容线 / 运营的说明

1. 服务器 Redis 的 Java 侧配置走环境变量：`REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD`；
   **密码不进仓库**（在 `/srv/sanguo/.env`）。
2. Redis 只绑 127.0.0.1 → **game-server 必须与 Redis 同机**，或改成内网可达 + 防火墙放行。
3. `redis:7-alpine` 的上限是 `--maxmemory 128mb --maxmemory-policy noeviction`：
   榜大了会**写失败**（不会静默淘汰），写榜失败只影响榜单、不影响战斗流程（有冷却熔断）。
4. 上线顺序：**先部署 → 再按服 rebuild → 再对客户端开放排行榜**。

## 六、边界与遗留

- 实测用的是**服务器上的真 Redis**，但跑在 db15；**db0 上的真实数据路径**（含线上已有 key 的读写）
  没有碰——那属于上线后的运营动作。
- 真 Redis 路径的**并发/大榜**场景没压（100 名 × 多服），属于后续性能项。
- 本机没有 Redis，所以**默认跑测试仍然是降级路径**；真 Redis 实测要人工开隧道，
  CI 里需要一条带隧道的流水线才能常态化。