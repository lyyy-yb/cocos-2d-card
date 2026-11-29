# 0a-5 cmd 号分配表（单一来源：protocol/*.proto 的注释）

> 分支：`0a-server` ｜ 执行：MiniMax ｜ 日期：2026-11-27
> **这是 cmd 号的唯一来源。** Codex（0b-4）按这份表写客户端常量表；
> 要改号段先改 protocol/*.proto 的注释并知会 Claude，不要单方面占用。

## 分配原则

- 请求类 cmd：`1xxx`（按域分段，每段 10 个号，域内留空位）。
- 服务端推送 cmd：`>= 10000`（本期还没推送需求，号段留着）。
- 同一个 cmd 号**不允许**给两个接口用——它是路由键，不是编号。

## 号段

| cmd | 旧 REST 端点 | 消息（proto） | 说明 |
|---|---|---|---|
| 1001 | GET /api/version | misc.VersionRequest / VersionResponse | 三个版本号 |
| 1002 | GET /health | misc.HealthRequest / HealthResponse | 健康检查 |
| 1003 | POST /api/ping | misc.PingRequest / PingResponse | 协议探针 |
| 1010 | GET /api/server/list | auth.ServerListRequest / ServerListResponse | 区服列表 |
| 1011 | POST /api/auth/login | auth.LoginRequest / LoginResponse | 登录 |
| 1012 | POST /api/auth/realname | auth.RealnameRequest / RealnameResponse | 实名（mock） |
| 1013 | GET /api/player/profile | auth.ProfileRequest / ProfileResponse | 玩家档案 |
| 1014 | POST /api/auth/logout | auth.LogoutRequest / LogoutResponse | 登出 |
| 1020 | GET /api/task/main | task.TaskMainRequest / TaskMainResponse | 当前主线 |
| 1021 | POST /api/task/main/claim | task.TaskClaimRequest / TaskClaimResponse | 领主线奖励 |
| 1030 | GET /api/gacha/pools | gacha.GachaPoolsRequest / GachaPoolsResponse | 卡池公示 |
| 1031 | POST /api/gacha/draw | gacha.GachaDrawRequest / GachaDrawResponse | 抽卡 |
| 1040 | GET /api/idle | idle.IdleInfoRequest / IdleInfoResponse | 挂机信息 |
| 1041 | POST /api/idle/claim | idle.IdleClaimRequest / IdleClaimResponse | 领挂机收益 |
| 1042 | POST /api/idle/quick | idle.IdleQuickRequest / IdleQuickResponse | 快速挂机 |
| 1050 | GET /api/card/list | card.CardListRequest / CardListResponse | 卡牌列表 |
| 1051 | POST /api/card/upgrade | card.CardUpgradeRequest / CardUpgradeResponse | 卡牌升级 |
| 1060 | POST /api/battle/challenge | battle 相关（见 battle.proto） | 挑战关卡 |
| 1061 | POST /api/battle/sweep | battle 相关 | 扫荡 |
| 1070 | GET /api/stage/list | stage.StageListRequest / StageListResponse | 关卡列表 |
| 1071 | GET /api/battle/report | battle.BattleReplayRequest / BattleReplayResponse | 按 battle_id 取回完整战报（1a-server-battle M2） |
| 1072 | GET /api/battle/reports | battle.BattleRecentRequest / BattleRecentResponse | 本玩家最近 N 场战报列表（1a-server-battle M2） |
| 1080 | POST /api/formation/save | formation.FormationSaveRequest / FormationSaveResponse | 保存阵容 |
| 1081 | GET /api/formation | formation.FormationLoadRequest / FormationLoadResponse | 读取阵容 |
| 1090 | GET /api/guide | guide.GuideStateRequest / GuideStateResponse | 引导状态 |
| 1091 | POST /api/guide/step | guide.GuideStepRequest / GuideStepResponse | 引导步骤 |
| 1100 | POST /api/track | player.TrackRequest / TrackResponse | 埋点 |
| 1101 | POST /api/bag/query | player.BagQueryRequest / BagQueryResponse | 背包 |
| 1102 | POST /api/asset/log | player.AssetLogRequest / AssetLogResponse | 资产流水 |
| 1103 | POST /api/player/init | player.PlayerInitRequest / PlayerInitResponse | 建号（君主 + 卡） |
| 1104 | POST /api/player/cards | player.PlayerCardsRequest / PlayerCardsResponse | 卡包 |
| 1105 | GET /api/player/lord | player.PlayerLordRequest / PlayerLordResponse | 君主 |

## 推送（0a-7 补齐，定义在 protocol/push.proto）

| cmd | 消息 | 触发时机 |
|---|---|---|
| 10001 | net.Push.PushSessionKicked | 账号在其它设备登录 -> 当前连接被顶下线 |
| 10002 | net.Push.PushSessionExpired | 会话过期 |
| 10010 | net.Push.PushBalanceChanged | 资产余额变了（战斗 / 扫荡结算后推给该玩家的其它连接） |

> 号段与客户端 app/assets/scripts/net/protocol/Cmd.ts 现值一致。
> 10000+ 仍是预留段：**未定义前不得占用**。

## WS 端点

| 项 | 值 |
|---|---|
| 地址 | ws://<host>:8080/ws（同进程主端口；将来拆独立网关才换 8081，协议不变） |
| 帧 | 二进制 protobuf net.Frame（seq / cmd / code / trace_id / rid / body） |
| 握手 | 一次性 ticket 走 Sec-WebSocket-Protocol: sanguo-v1, ticket.<b64>（**不进 URL**） |
| 心跳 | cmd 1003，30 秒一次 |
| 已走 WS 的 cmd | 1003 / 1010 / 1013 / 1020 / 1021 / 1030 / 1031 / 1040 / 1041 / 1042 / 1050 / 1051 / 1060 / 1061 / 1070 / 1080 / 1081 / 1090 / 1091 / 1100 / 1101 / 1102 / 1103 / 1104 / 1105 / 1071 / 1072（共 27 个） |
| 仍走 REST 的 cmd | 1001 版本 / 1002 健康 / 1011 登录 / 1012 实名 / 1014 登出（WS 返回 50100） |

| 重连 | seq 换新、rid 不变（服务端按 rid 幂等） |
| 票据 | POST /api/ws/ticket（带 X-Auth-Token 头），30 秒有效、用一次即焚 |

## 留给推送的号段

| cmd | 用途 |
|---|---|
| 10000+ | 服务端推送（本期未定义） |

## 给 Codex 的两条提醒

1. **1060 / 1061 的请求体在 battle.proto 里**（战斗请求 / 扫荡请求），
   战报结构是 battle.BattleReport。
2. **rid 由客户端生成 UUID v4**（服务端已按 `(player_id, rid)` 做幂等，
   见 0a-2）：带资产变动的请求（战斗、扫荡、升级、抽卡、领奖、布阵、建号）
   都要带 rid。

---

## 波 1 / 波 2 号段追加（2026-11-29）

> 波 1 的五个玩法此前只有 REST，没进过 WS。本次统一编号，
> **号已分配、迁移待做**——服务端在 WS 侧尚未实现这些 cmd 时按 50100（还没迁到 WS）回，
> 客户端先按本表做常量表。

### 波 1（11xx 段）

| cmd | 旧 REST 端点 | 常量名 | 说明 |
|---|---|---|---|
| 1110 | GET /api/dungeon/list | DUNGEON_LIST | 副本列表（含今日次数、首通、未解锁状态） |
| 1111 | POST /api/dungeon/challenge | DUNGEON_CHALLENGE | 挑战副本 |
| 1112 | POST /api/dungeon/sweep | DUNGEON_SWEEP | 扫荡副本（对齐遗留新增） |
| 1120 | GET /api/tower/info | TOWER_INFO | 塔进度（当前层、最高层、今日次数、敌方战力） |
| 1121 | POST /api/tower/challenge | TOWER_CHALLENGE | 挑战塔层 |
| 1130 | GET /api/worldboss/list | WORLD_BOSS_LIST | 世界 Boss 列表（含开放日、本周次数、共享血条、全服排行） |
| 1131 | POST /api/worldboss/challenge | WORLD_BOSS_CHALLENGE | 挑战世界 Boss |
| 1140 | GET /api/daily-task/list | DAILY_TASK_LIST | 每日任务列表（当日进度） |
| 1141 | POST /api/daily-task/claim | DAILY_TASK_CLAIM | 领每日任务奖励 |
| 1150 | GET /api/achievement/list | ACHIEVEMENT_LIST | 成就列表 |
| 1151 | POST /api/achievement/claim | ACHIEVEMENT_CLAIM | 领成就奖励 |
| 1160 | GET /api/signin/state | SIGNIN_STATE | 签到状态（本月天数、连续、今天能不能签） |
| 1161 | POST /api/signin/claim | SIGNIN_CLAIM | 签到 |
| 1162 | POST /api/signin/makeup | SIGNIN_MAKEUP | 补签（对齐遗留新增，每日限 1 次） |
| 1170 | GET /api/activity-box/list | ACTIVITY_BOX_LIST | 活跃度宝箱（对齐遗留新增） |
| 1171 | POST /api/activity-box/claim | ACTIVITY_BOX_CLAIM | 领活跃度宝箱 |

### 波 2（预留号段，未占号）

| 号段 | 玩法 | 备注 |
|---|---|---|
| 1200~1209 | 擂台 arena | 1200~1204 已占号，见下 |
| 1210~1219 | 排行榜 rank | 走 Redis ZSET 按服（1210~1212 已占号，见下） |
| 1220~1229 | 邮件 / 公告 mail | 领奖幂等 + WS 推送 |
| 10020~10029 | 波 2 推送 | 邮件新信 / 公告 / 排行变动 |

**号段只预留、不占号**：契约冻结（`doc/contracts/`）出来之后再逐个落地，
避免"先占后废"把号段搞脏。

### 波 2 擂台（arena，1200 段已占号）

| cmd | 旧 REST 端点 | 常量名 | 说明 |
|---|---|---|---|
| 1200 | GET /api/arena/info | ARENA_INFO | 擂台信息：当前赛季、我的积分与名次、今日剩余次数 |
| 1201 | GET /api/arena/opponents | ARENA_OPPONENTS | 候选对手：同服 ±30% 战力真人 + 机器人填充 |
| 1202 | POST /api/arena/challenge | ARENA_CHALLENGE | 挑战（rid 必填，幂等） |
| 1203 | GET /api/arena/records | ARENA_RECORDS | 我的挑战记录 |
| 1204 | GET /api/arena/rank | ARENA_RANK | 赛季积分榜（前 N 名 + 我的名次） |
| 1205 | POST /api/arena/settle | ARENA_SETTLE | 赛季结算（按名次发奖）；**默认关闭**（`game.ops.arena-settle-enabled`），打开前需先定运营鉴权 |

> 契约：`doc/contracts/wave2-arena-mail-rank.md` §1；实现与口径见 `doc/reports/2a-wave2-1-擂台.md`。
> 战报：`battle_report.battle_mode = 41`（ARENA）、`stage_id = 0`；战报 id `BR_<rid>`，擂台挑战记录 id `ARENA_<rid>`。
> 防守阵容赛季内第一次被挑战时冻结；真人不足时用机器人填充；赛季按 `seasonDays` 天滚动（不是自然周）。

### 波 2 排行榜（rank，1210 段已占号）

| cmd | 旧 REST 端点 | 常量名 | 说明 |
|---|---|---|---|
| 1210 | GET /api/rank/list | RANK_LIST | 榜列表：前 100 名 + 我的名次 |
| 1211 | GET /api/rank/me | RANK_ME | 只回我的名次与分数 |
| 1212 | POST /api/rank/rebuild | RANK_REBUILD | 按服重建榜（管理，从 MySQL 灌回 Redis） |

> 契约：`doc/contracts/wave2-arena-mail-rank.md` §2；实现与口径见 `doc/reports/2a-wave2-2-排行榜.md`。
> 名次口径：分数降序 + playerId 升序，**同分共享名次**（1、1、3）；榜只回前 100 名 + 我的名次。
> MySQL 是真相、Redis 是热榜：Redis 不可用时读榜自动降级读 MySQL（`from_cache=false`）。

### 三条纪律（不变）

1. **同一个 cmd 号不允许给两个接口用**——它是路由键，不是编号。
2. **改号必须先改本表并知会客户端**（`WsCmd.java` 与本表同源）。
3. **带资产变动的请求都要带 rid**（副本/塔/Boss/领奖/签到/补签/宝箱/扫荡一律要）。


---

## 波 3 号段追加（2026-11-29）

> 商业化与活动框架：契约见 `doc/contracts/wave3-commercialization.md`，
> 实现与实测见 `doc/reports/2a-wave3-4-商业化与活动框架.md`。
> **支付总开关默认关**（`const.payment.enabled=0`）：关闭期间 1230/1231/1232 一律
> `FEATURE_LOCKED(40300)`，客户端据此把整个充值入口藏掉。

### 波 3 商业化（commercial，1230 段已占号）

| cmd | 旧 REST 端点 | 常量名 | 说明 |
|---|---|---|---|
| 1230 | GET /api/commercial/products | COMMERCIAL_PRODUCTS | 商品列表（限购余量 + 奖励预览）；**支付开关关闭时 40300** |
| 1231 | POST /api/commercial/order | COMMERCIAL_ORDER | 下单（rid 必填，幂等）；**支付开关关闭时 40300** |
| 1232 | POST /api/commercial/mock-pay | COMMERCIAL_MOCK_PAY | 模拟发货（管理端；rid 必填 + `X-Ops-Token`；**默认关闭** `game.commercial.mock-pay-enabled`） |
| 1233 | GET /api/commercial/orders | COMMERCIAL_ORDERS | 我的订单（只读；支付关闭时也允许查） |

> 1234~1239 预留（下一轮：渠道下单 / 渠道回调 / 退款 / 对账）。
> 常量在 `com.game.wave2.commercial.CommercialDef`（与 `WsCmd.COMMERCIAL_BASE` 同源）。

### 波 3 活动框架（activity，1240 段已占号）

| cmd | 旧 REST 端点 | 常量名 | 说明 |
|---|---|---|---|
| 1240 | GET /api/activity/list | ACTIVITY_LIST | 进行中的活动 + 我的进度（七日含 7 档状态） |
| 1241 | POST /api/activity/claim | ACTIVITY_CLAIM | 领奖（rid 必填，幂等；`target` = 第几档） |

> 1242~1249 预留（下一轮：活动后台注册 / 结算 / 排行 / 兑换）。
> 常量在 `com.game.wave2.activity.ActivityRegistry`（与 `WsCmd.ACTIVITY_BASE` 同源）。

### 三条纪律（不变）

1. **同一个 cmd 号不允许给两个接口用**——它是路由键，不是编号。
2. **改号必须先改本表并知会客户端**（`WsCmd.java` 与本表同源）。
3. **带资产变动的请求都要带 rid**（下单 / 模拟发货 / 活动领奖一律要）。

