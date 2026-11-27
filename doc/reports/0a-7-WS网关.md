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

---

## 十一、第二批迁移（0b 联调后的续作）

### 1. 修掉 0b 发现的契约缺陷：`BattleUnitRow.camp`

0b 在浏览器真实联调时发现：**阶段 0 引擎的阵营是字符串**（WEI / SHU / WU / GOD / DEMON，
来自 role 表），而我把它在 proto 里写成了 `int32`，网关又用 `intOf(camp)` 映射——
于是所有阵营都变成 0，客户端的阵营色全错。

修正：

- `protocol/battle.proto`：`BattleUnitRow.camp` 改为 `string`（字段号 12 不变）；
- 网关映射改成 `.setCamp(str(u.get("camp")))`；
- **加了一条回归断言**：战报里每个单位的阵营必须是非空字符串。
  这条断言就是为这个缺陷留的——下一次谁再把某个字符串字段按 int 映射，
  测试会当场抓住。

### 2. 形状修正：另外三处 proto 原本对不上真实返回

迁移过程中逐个核对了服务端的真实返回形状，发现三处我原先写的 proto 与实现不符
（都是"照着想象写"而不是"照着代码写"）：

| 契约 | 原来的问题 | 现在 |
|---|---|---|
| `card.CardInstance` | 我自己编的字段（person_id / rarity / power），**和 REST 的行完全对不上** | 按 REST 行改：card_uid / role_id / level / star / breakthrough / chosen_camp / locked / upgrade_cost |
| `task.TaskMainResponse` | 我套了一层 `TaskInfo`，而服务返回的是**平铺的一层** | 按服务改：all_done / task_id / order / total / desc_term / cond / target / progress / goal / completed / rewards |
| `formation` 的 type 与 slots | type 写成 int32（实际是 `MAIN` 字符串）、slots 写成 int64 | type 改 string；slots 改 `repeated string`（格子是**混合类型**：空位=""、君主="LORD"、其余 card_uid 的十进制文本） |
| `idle.rate_stage_id` | REST 返回 null，proto 的 int32 会变成 0 | 约定：**可空字段一律用 -1 表示空**（0 是合法值，不能拿来做空值） |

**教训**：proto 必须照着**代码的真实返回**写，不能照着想象写。
每迁一个 cmd，先把服务方法的返回 map 逐字段核一遍，再写 proto。

### 3. 已迁移的 cmd（19 个）

| 域 | cmd |
|---|---|
| 基础 | 1003 心跳 / 1010 区服 / 1013 档案 / 1070 关卡 |
| 战斗 | 1060 挑战 / 1061 扫荡 |
| 卡牌 | 1050 列表 / 1051 升级 |
| 招募 | 1030 卡池 / 1031 抽卡 |
| 阵容 | 1080 保存 / 1081 读取 |
| 挂机 | 1040 信息 / 1041 领取 / 1042 快速 |
| 任务 | 1020 主线 / 1021 领奖 |
| 引导 | 1090 状态 / 1091 步骤 |
| 未迁移 | 1100 埋点 / 1101 背包 / 1102 流水 / 1103 建号 / 1104 卡包 / 1105 君主 → 回 50100 |

会改资产的 cmd（升级 / 抽卡 / 保存阵容 / 领取挂机 / 快速挂机 / 领任务奖励）
全部走 `IdempotentService`，endpoint 标签用 `ws.*` 前缀，与 REST 的缓存互不串味。

### 4. 顺手修掉的一处**测试脆弱**

全量回归在 23:26 跑时，`PlaytimeGuardIntegrationTest` 红了一条：
「在线满 60 分钟必须被拦住」没拦住。

查下来是**行为对的、测试不对**：每日配额按自然日算，
而用例从「此刻」开始拨 61 分钟——23 点多跑就跨了零点，
于是「在线 61 分钟」里只有 27 分钟落在当天，自然没超配额。

修法：用例的时钟**钉到当天中午**再开始拨（用例不该依赖墙上时间）。
顺带把这条语义写进了注释：跨零点的那一段算到第二天。

### 5. 测试与门禁

- WS 集成测试：**8 项**（1 条验收链路 + 6 条负向 + 1 条第二批迁移覆盖）；
- 全量：**269 项全绿**（sim-core 59 + config-loader 69 + config-pipeline 7 + protocol 2 + game-server 132）；
- `scripts/check-proto.sh`：**14 个 proto 全过**。

---

## 十二、第三批 + 0b 对照抓出的三处缺陷

### 1. 0b 的 REST/WS 对照抓出的三处真 bug（都在服务端）

| # | 现象 | 根因 | 修法 |
|---|---|---|---|
| 1 | WS 的玩家档案里 `accountId` 变成 0 | 网关只拿得到 playerId，`auth.profile(0L, playerId)` 把 0 当账号 id 传了进去 | `AuthService.profile` 的 accountId **以 DB 为准**（查询里带上 `p.account_id`），调用方传什么都不影响 |
| 2 | 战报单位的 `skills` 全是空数组 | service Map 里技能是 `int[]`，网关只认 `List` | 网关统一用反射摊平：**List / int[] / long[] / Number[] 都认** |
| 3 | 战报事件里的数值数组可能丢 | 同上，事件字段值也可能是数组 | 事件值同样走统一的摊平 |

前两条现在都有**回归断言**兜着：

- 档案的 accountId 必须 > 0；
- 战报里至少有一个单位的技能数组非空。

### 2. 第三批：玩家侧 6 个 cmd

| cmd | 接口 | 备注 |
|---|---|---|
| 1100 | 埋点 | 需要 serverId → **握手时就把账号 / 玩家 / 区服一起记进连接属性** |
| 1101 | 背包 | 钱包 + 道具 |
| 1102 | 资产流水 | 行字段按 REST 对齐（item_key / delta / balance_before / balance / reason / rid / created_at） |
| 1103 | 建号（君主初始化） | 带幂等 |
| 1104 | 卡包 | |
| 1105 | 君主 | |

### 3. 现在的 WS 覆盖：**25 个 cmd**

| 走 WS（25） | 走 REST（5） |
|---|---|---|
| 1003 心跳 / 1010 区服 / 1013 档案 / 1020 主线 / 1021 领奖 / 1030 卡池 / 1031 抽卡 / 1040 挂机 / 1041 领挂机 / 1042 快速挂机 / 1050 卡牌 / 1051 升级 / 1060 挑战 / 1061 扫荡 / 1070 关卡 / 1080 存阵容 / 1081 读阵容 / 1090 引导 / 1091 引导步骤 / 1100 埋点 / 1101 背包 / 1102 流水 / 1103 建号 / 1104 卡包 / 1105 君主 | 1001 版本 / 1002 健康 / 1011 登录 / 1012 实名 / 1014 登出 |

留在 REST 的 5 个都有理由：**登录**要发 token、**版本 / 健康**是 HTTP 探针、
**实名 / 登出**是会话生命周期操作（登出还要终止 WS 连接，放在 REST 更清楚）。

### 4. 契约又变了一次（客户端要重新生成）

`protocol/player.proto` 的三处消息按 REST 的真实行重新对齐了：

- `AssetLogRow`：去掉 id，补 balance_before / reason；
- `PlayerLordResponse`：按 lordOf 的真实行（look_id / camp / breakthrough / reset_count / linked_profession / linked_level）；
- `PlayerInitResponse`：补 initial_card_role_id。

TS 产物已随本次提交重新生成（`scripts/gen-proto.sh` 跑的）。

### 5. 测试与门禁

- WS 集成测试：**11 项**（1 验收链路 + 6 负向 + 2 批次覆盖 + 2 回归断言）；
- 全量：**272 项全绿**（game-server 135）；
- `scripts/check-proto.sh`：**14 个 proto 全过**。

---

## 十三、第四批：0b 对照（B2~B5）抓出的四处契约/网关问题

0b 把 B2~B5 全量切到 WS 后，REST/WS 对照又抓到四处问题，**都在服务端**，已全部修掉：

| # | 现象 | 根因 | 修法 |
|---|---|---|---|
| 1 | 抽卡结果的 `guarantee` 丢信息 | 协议写的是 bool，而服务层给的是字符串 `"HARD"` / `"TEN"` / null | `GachaResult.guarantee` 改 **string**（字段号不变），网关按字符串映射 |
| 2 | WS 的引导 `pending` 永远为空 | 服务层给的是**一个 guideId**（单个数），网关按数组解析 | 网关在 features 里按 guideId 找出那一条，放进 pending 数组 |
| 3 | 引导步骤的响应缺 pending | `GuideStepResponse` 只有 features | 补 `repeated GuideFeature pending = 2` |
| 4 | 存阵容时空位变成空串 | proto 的 `repeated string` 没有 null，而业务层与 DB 认的是 null | 网关保存前把 `""` 还原成 null |

### 一个重要的确认：契约已对齐到**字节级**

修完后把两侧生成的声明文件做了哈希比对：

```
455359  CF273A43C2733E986E9D12815A8F5BBC454C08C0A004AC789F38A097A8C1BD62  game/protocol/ts/net.d.ts
455359  CF273A43C2733E986E9D12815A8F5BBC454C08C0A004AC789F38A097A8C1BD62  game-client/app/assets/scripts/net/proto/net.d.ts
```

**SHA256 完全相同**：我这边用 `protobufjs-cli 2.7.1` 生成，0b 用同一版本生成，
契约改完两边产物一致——合并时 `net.js` / `net.d.ts` 不会再撞车。

### 回归断言

新增两条，针对的就是这次抓到的问题：

- 引导的 pending 必须是 features 里的那一条（且新号恰好有一条）；
- 存阵容后 **DB 里的空位是 null 而不是空串**（直接查 `formation.slots_json` 断言）。

### 测试与门禁

- WS 集成测试：**13 项**（1 验收链路 + 6 负向 + 3 批次覆盖 + 3 回归断言）；
- 全量：**274 项全绿**（game-server 137）；
- `scripts/check-proto.sh`：**14 个 proto 全过**。
