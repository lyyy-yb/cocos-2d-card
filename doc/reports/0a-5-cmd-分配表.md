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
