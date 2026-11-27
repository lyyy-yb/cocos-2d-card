# 0a-7 WS 网关 + 契约补齐 完成报告

> 分支：`0a-gateway`（从 `0a-server` 开出）｜ 执行：MiniMax ｜ 日期：2026-11-27
> 上游：Claude 的 0a-7 下发（WS 网关 + 契约补齐）
>
> **握手鉴权方案已评审通过**：一次性 ticket 走 `Sec-WebSocket-Protocol`（不进 URL）。

## 结论

**完成。** 13→14 个 proto、WS 网关（同进程 /ws 端点）、握手票据、cmd 路由、
推送、7 项集成测试（1 条验收链路 + 6 条负向）全部落地；全量 **268 项全绿**。

---

## 一、架构决定：网关跑在 game-server 进程内

```
game-server 进程
├── 8080  REST  /api/*          （既有 27 个接口，登录 / 版本 / 健康 / 支付回调保留 HTTPS）
└── /ws   WS    二进制 Frame     （业务接口逐步迁过来）
```

**为什么不另起一个网关进程**：业务 service 就在 game-server 进程里，
独立网关只能再走 HTTP 回调，多一跳，而且鉴权与幂等要重做一遍——
而幂等键 (player_id, rid) 的正确性恰恰是 0a-2 刚修好的东西，不能让它有第二份实现。
同进程共用 IdempotentService 与 session 表，是唯一能保证「两条通道一套语义」的做法。

**为什么先不单独占 8081**：8081 的安全组已放行，但拆成独立进程要等网关有独立扩缩容需求时再做。
协议与客户端不用变，只是换个监听端口。

---

## 二、握手鉴权（方案 A，已评审）

浏览器的 WebSocket 握手**不能自定义请求头**，能带凭据的地方只有 URL / Cookie / 子协议。
长效 token 进 URL = 进 access log = 进浏览器历史 = 拿到日志就能登号。

所以走**一次性票据**：

```
1) HTTPS  POST /api/ws/ticket          （带 X-Auth-Token 头）
        -> { ticket: "<base64url 32B>", expiresIn: 30 }
2) WS     Sec-WebSocket-Protocol: sanguo-v1, ticket.<base64url>
        服务端取出票据**用后即焚**（ConcurrentHashMap.remove 是原子的）
        票据 30 秒过期；长效 token 全程只在 HTTPS 头里
```

| 防护 | 做法 |
|---|---|
| 票据一次性 | `remove()` 原子消费：并发两次握手只有一个成功 |
| 票据短时效 | 30 秒；握手慢一步就作废 |
| 不进 URL | 走子协议头，默认 nginx access log 不记它 |
| Origin 白名单 | `game.ws.allowed-origins`；为空 = 不校验（启动打 WARN），生产必须显式配 |
| 票据接口本身 | 要 `X-Auth-Token` 头 → 跨站页面拿不到票据（第二道防线） |

票据存内存：多实例部署要换共享存储（Redis / DB）。本期单实例，进程重启后未用票据作废。

---

## 三、契约补齐

| 文件 | 动作 |
|---|---|
| `protocol/frame.proto` | **一字未动** |
| `protocol/battle.proto` | 追加：1060 挑战 / 1061 扫荡 的 Request/Response + 阶段 0 战报消息 |
| `protocol/push.proto` | **新建**：10001 顶号 / 10002 过期 / 10010 余额变更 |
| `protocol/auth.proto` | 追加：`WsTicketRequest / WsTicketResponse` |
| `protocol/error.proto` | 追加 `ERR_NOT_MIGRATED = 50100` |
| 其余 9 个 | 未动 |

`battle.proto` 的改动是**纯追加**：任务书给定的 UnitSnapshot / Hurt / BattleLog /
`BattleReport` 四个 message 与全部字段号一字未动（只在 `package battle;` 后加了一行
`import "player.proto";`，末尾追加新 message）。

### 战报字段类型不能丢

阶段 0 的引擎还是 v1，产出的是**扁平事件行**（`t` / `type` + 各自字段），
字段随事件类型而变，固定字段的消息装不下。所以 events 用动态字段行
（`BattleEventRow` + `BattleEventValue`，带 `kind` 类型标签：1=数值 2=文本 3=布尔 4=数值数组）。
**类型必须无损**：两端都靠它复算 canonical 串与 checksum，
把 Long 塞成文本或反过来，checksum 立刻对不上。
引擎升到 v2（设计稿 §8 的结构化 BattleLog）后，再换成固定消息——届时按迁移步骤追加新 message，不改旧字段号。

---

## 四、顺手修掉的一处**真实断裂**

`AuthController.realname / logout` 仍在**从 JSON body 取 token**
（`requireString(body, "token")`，缺了就报 40001）；
而客户端按 0a-2 已经把**所有业务接口 body/query 里的 token 都删了**，只走 `X-Auth-Token` 头。
⇒ 客户端的**实名与登出当时必然失败**。这不是契约洁癖，是会立刻报错的功能断裂。

本次改成从请求头取会话，body 里不再要 token ✓。

---

## 五、cmd 路由（第一期）

| cmd | 接口 | 状态 |
|---|---|---|
| 1003 | Ping | ✅ 心跳（30s），回 `PingResponse` |
| 1010 | 区服列表 | ✅ |
| 1013 | 玩家档案 | ✅ |
| 1070 | 关卡列表 | ✅ |
| 1060 | 挑战 | ✅（含幂等 + configVersion 闸门 + 战报） |
| 1061 | 扫荡 | ✅（含幂等） |
| 1011 登录 / 1001 版本 / 1002 健康 | — | 保留 HTTPS（要发 token / 版本号，走 WS 没意义） |
| 其余业务 cmd | — | 明确回 **50100「尚未迁移到 WS，请走 REST」**，不返回空数据 |

**业务接口逐步走 WS**：每迁一个 cmd = 一条 proto 消息 + 一个路由分支 + 一条测试。
没迁的明确报错，客户端能立刻知道该走哪条路——比默默返回空数据好。

### 幂等与推送

- 幂等沿用 `IdempotentService` 的 `(player_id, rid)`；WS 与 REST 用**不同的 endpoint 标签**
  （`ws.battle.challenge` / `ws.battle.sweep`），两条通道的幂等缓存互不串味。
  WS 缓存的是 **protobuf 字节（Base64）**，不是 JSON——响应体本来就是二进制。
- 每帧都复查会话（一次 DB 往返）：顶号 → 推 `PUSH_SESSION_KICKED`（10001）并拒掉该帧；
  过期 → 推 `PUSH_SESSION_EXPIRED`（10002）。客户端已有的
  `PUSH_SESSION_KICKED` / `PUSH_SESSION_EXPIRED` 分发逻辑直接可用 ✓。
- 战斗 / 扫荡结算后余额变了 → 推 `PUSH_BALANCE_CHANGED`（10010）给该玩家的**其它**连接
  （发起这次请求的连接已经从响应体里拿到余额了，不必再推一遍）。
- 每帧一次会话查询有成本。本期可接受；量大之后改成「登录时把会话状态推进缓存、踢号时推事件失效缓存」。

---

## 六、测试（7 项：1 条验收链路 + 6 条负向）

文件：`serve/game-server/src/test/java/com/game/biz/WsGatewayIntegrationTest.java`
（真 HTTP + 真 WS + 真库；WS 客户端用 JDK 自带的 `java.net.http.WebSocket`）。

| 用例 | 断言 |
|---|---|
| fullWalkthroughOverWebSocket | 登录 → 换票 → 连 WS → 区服 / 档案 / 关卡 → 挑战 → **可解析的 BattleReport**（battleId / checksum / events / units 都在） |
| handshakeWithoutTicketIsRejected | 没票据就握手 → 直接被拒（连都连不上） |
| ticketIsSingleUse | 同一张票据第二次握手 → 被拒 |
| wrongConfigVersionIsRejected | configVersion 不一致 → **50010**，不开打 |
| duplicateRidReplaysAndDoesNotDoubleCharge | 同 rid 两次 → 回放同一份战报，**余额与第一次一样**（没重复扣体力） |
| sameRidAcrossPlayersDoesNotReplay | 跨玩家同 rid → **checksum 不同**（不是 A 的回放）+ idem_record 留 2 行 |
| kickedSessionIsRejectedAndPushed | 被顶号 → 40101 + 推 `PUSH_SESSION_KICKED` |

全量回归：**268 项全绿**（sim-core 59 + config-loader 69 + config-pipeline 7 + protocol 2 + game-server 131）。
契约检查：`scripts/check-proto.sh` → **14 个 proto 全过**（无 map / proto3 / 契约文件完好）。

---

## 七、验收对照（Claude 的四条标准）

| 标准 | 结果 |
|---|---|
| Java 测试全绿 | ✅ 268 项（含 7 项 WS 集成测试） |
| check-proto.sh 全绿 | ✅ 14 个 proto |
| WS 集成测试跑通：登录 → 区服/档案/关卡 → 挑战 → 可解析 BattleReport | ✅ |
| 负向：未授权帧 / 错 configVersion / 重复 rid / 跨玩家 rid / 会话被踢 | ✅ 6 条负向全绿 |

---

## 八、本地联调命令

```powershell
# 1) 启动服务端（需要本机 MySQL）
cd E:\youxiworkspace\game\serve
$env:JAVA_HOME='C:\Program Files\Eclipse Adoptium\jdk-17.0.17.10-hotspot'
mvn -pl game-server -am spring-boot:run '-Dspring-boot.run.profiles=db' `
  '-Dspring-boot.run.arguments=--game.config-dir=../shared-config'

# 2) 登录拿 token
curl -s -X POST http://127.0.0.1:8080/api/auth/login `
  -H 'Content-Type: application/json' -d '{"guest":true,"serverId":1}'

# 3) 换一次性票据（30 秒有效）
curl -s -X POST http://127.0.0.1:8080/api/ws/ticket -H 'X-Auth-Token: <token>'

# 4) 连 WS：子协议里带票据（**不放 URL**）
#    ws://127.0.0.1:8080/ws
#    Sec-WebSocket-Protocol: sanguo-v1, ticket.<ticket>
```

集成测试一条命令：

```powershell
mvn test -pl game-server -am '-Dtest=WsGatewayIntegrationTest' '-Dsurefire.failIfNoSpecifiedTests=false'
```

---

## 九、需客户端（0b）配合的一件事

**客户端需要一个 protobuf 版 Codec**。现在的 `WsClient` 默认用 `JsonCodec`（mock），
而网关收发的都是二进制 protobuf 帧。`Codec` 接口本来就是为这次替换留的：
实现一个 protobuf codec 后 `wsClient.configure(codec)` 即可，调用方一行不用改。
帧格式见 `protocol/frame.proto`（seq / cmd / code / trace_id / rid / body）✓。

握手时客户端要：

1. HTTPS `POST /api/ws/ticket`（带 `X-Auth-Token` 头）换票据；
2. `new WebSocket(url, ['sanguo-v1', 'ticket.' + ticket])`。

---

### 0b 侧一个小提示（不影响联调）

服务端对心跳（cmd 1003）会回一帧（同 seq）。客户端的 `WsClient` 目前只把
`request()` 发出的帧登记进 pending，所以心跳的回帧会被判成「收到无主响应」
并打一条 `console.warn`。**功能不受影响**（任何下行帧都会复位心跳看门狗），
但日志里会有一条噪音。建议 0b 把心跳的 seq 也登记进 pending，或对 cmd=1003 静默。

## 十、未决问题 / 需要协调的点

1. **cmd 号表要补 push 的三个号**：`protocol/push.proto` 已定义 10001 / 10002 / 10010，
   与客户端 `Cmd.ts` 现值一致 ✓；`doc/reports/0a-5-cmd-分配表.md` 需要补上推送段。
2. **阶段 1 引擎升级后战报换结构**：v2 的结构化 `BattleLog` 落地时，
   `BattleEventRow` 这一套要换成固定消息——按设计稿 §9 的迁移步骤追加，不改旧字段号。
3. **每帧一次会话查询**：量大后要改成缓存 + 踢号事件失效。
4. **Origin 白名单默认不校验**：生产必须显式配 `game.ws.allowed-origins`。
5. **WS 目前在 8080 的 /ws**，不是 8081：等有独立扩缩容需求再拆端口（协议不变）。
6. **票据存内存**：多实例部署要换共享存储。
