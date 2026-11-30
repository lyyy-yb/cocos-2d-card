# 波 6（1b）：聊天 / 好友客户端 WS 化——WS 优先 + REST 兜底 + 服务端推送

> **日期**：2026-11-30　**分支**：`1b-wave6-social-ws`（基于 main `f12c607`，独立工作树 `game-1b-wave6-ws`）
> **范围**：只做客户端。服务端（波 5b 已合入 main）不动。
> **契约**：`doc/contracts/schema-chat-friends.md` §5.3（cmd 编号唯一来源）
> **留给集成**：模拟器回归（聊天发送 / 好友申请→同意→删除 / 活动页 / 装备页 / Spine 上屏）——本机不用模拟器（与主会话共用），按任务书明确留给集成。

---

## 1. 改了什么

### 1.1 proto 产物重新生成（`gen-proto.sh`）

- `protocol/social.proto`（波 5b 新增）入列：`net.ChatSend*` / `net.ChatHistory*` / `net.Friend*` 共 20 条消息；
  推送 4 条在 `push.proto`（`PushChatMessage` / `PushChatPrivate` / `PushFriendRequest` / `PushFriendResult`）。
- `protocol/ts/net.js|net.d.ts` 重新生成并整目录同步到 `app/assets/scripts/net/proto/`（规矩照 proto README，未手改）。
- pbjs 口径：`package net` 下所有文件的消息**平铺**进 `net` 命名空间（Java 侧嵌套 `net.Social` 外层类，JS 侧没有），
  所以 Codec 登记的是 `net.ChatSendRequest` 这样的平铺名。

### 1.2 `Cmd.ts` 补常量（契约 §5.3，与服务端 WsCmd 复核后的编号一致）

| 请求 | 推送 |
| --- | --- |
| `CHAT_SEND=1270`、`CHAT_HISTORY=1271` | `PUSH_CHAT_MESSAGE=10030` |
| `FRIEND_REQUEST=1280`、`FRIEND_AGREE=1281`、`FRIEND_REJECT=1282` | `PUSH_CHAT_PRIVATE=10031` |
| `FRIEND_REMOVE=1283`、`FRIEND_BLOCK=1284` | `PUSH_FRIEND_REQUEST=10032` |
| `FRIEND_LIST=1285`、`FRIEND_REQUESTS=1286` | `PUSH_FRIEND_RESULT=10033` |

1287~1289（解除拉黑 / 搜索 / 已发申请）服务端未迁，客户端不占号。

### 1.3 `SocialApi.ts`：纯 REST → `viaWsOrRest`（波 1 同款）

- 9 个 cmd 全部 `viaWsOrRest(cmd, body, rest)`：`canUseWs`（已连接 + 批次 live）走 WS，否则 REST。
- **形状以 `social.proto` 为准**，与 REST 不一致处：
  - WS 1270/1271 响应**无 serverId**（proto 未定义）→ `ChatMessage.serverId` 改为可选字段；
    View 不用该字段，上层无感知（e2e 对拍时按 proto 口径投影 serverId 再比）。
  - WS 1282/1283/1284 响应回 `{playerId}`，REST 回 `{}` —— 客户端方法签名是 `Promise<unknown>`，无感知。
  - 1280/1281/1285/1286 两条通道形状完全一致，零适配。
- **rid 口径**：好友五项写操作带业务 rid（`nextRid()`），同一逻辑操作在 WS body 与 REST body 里用**同一个** rid；
  发言不带业务 rid（契约 C5；REST 传输层 `HttpClient.post` 注入的 rid 服务端直接忽略）。
- 解除拉黑（`friendUnblock`）保持纯 REST，供后续 UI 接入。

### 1.4 `Codec.ts`：契约登记 + 推送解码

- `MESSAGE_NAMES` 补 9 个 cmd 的 request/response 消息名（漏一条 `encodeProtoBody` 就显式抛「契约未登记」）。
- 新增 `decodePushChatMessage` / `decodePushChatPrivate` / `decodePushFriendRequest` / `decodePushFriendResult`：
  protobuf → camelCase 形状，与 SocialApi 的 REST/WS 响应字段名一致（View 拿到的是同一套形状）。
  10031 的 channel 服务端不推，客户端定死 `'PRIVATE'`。

### 1.5 `ProtoWsTransport.ts`：迁移批次 8 + 四个订阅入口

- 批次 8「波 5b 社交」status=**live**（服务端已迁移）。
- `subscribeChatMessages` / `subscribeChatPrivate` / `subscribeFriendRequests` / `subscribeFriendResults`：
  与既有 `subscribeBalances` 同款，回调直接给业务形状。
- 注释里写死生命周期约定：**页面 render 建一次订阅、dispose 统一退订；不要在 onStatus 回调里反复 subscribe**。

### 1.6 `ChatView.ts`：5 秒轮询下线 → 订阅 10030

- 进频道拉一次 `history(30)`（WS 优先）；
- 订阅 `PUSH_CHAT_MESSAGE`，收到推送合并重绘（150ms 去抖，整表重绘走 history 单一来源）；
- **重连成功补拉一次 history 兜底**：WS 断线期间的消息推不达不算丢（已落库，历史接口是唯一真相）；
  「重连」判定用 `connectedAtOpen`（打开页面时是否已连接）——首连不补拉，断→连转变才补拉；
- 自己发言服务端不回推（广播跳过发送者），发送成功后本地刷新一次；
- `dispose()` 统一退订（替代原 `stopPoll`）；并发刷新用序号守卫，旧响应不盖新数据。

### 1.7 `FriendsView.ts`：订阅 10032/10033 + 删除/拉黑

- 订阅 10032（收到申请）/ 10033（申请结果）→ toast + 合并刷新（150ms 去抖）；重连成功同样补拉一次列表；
- 好友行按钮：删除（1283，原有，改走 WS 优先）+ **拉黑（1284，新增）**。
  拉黑不可逆（删好友 + 单向屏蔽，本页无解除入口），用**两段式确认**：首点置「确认拉黑」高亮，
  3 秒内再点才执行，超时自动复位；确认状态放本行闭包（与数字键盘 buffer 同款写法），
  列表刷新重建按钮时自然复位到安全侧。项目没有弹窗组件，不新造弹窗。
- `dispose()` 收口；`SocialView.showTab` 切 tab 时显式 dispose 旧 tab 视图——
  订阅挂在 WsClient 上、不随节点销毁，不退订会回调堆积（旧代码的轮询定时器同样有这个泄漏，顺手修掉）。

## 2. 测试与验证

### 2.1 单测（无需服务端）

`cd app && npx vitest run` → **12 个文件，68 条全绿**（基线 58 + 新增 10）。

新增 `app/tests/social-push.test.ts`（10 条）：

- 9 个 cmd 契约登记：`encodeProtoBody` 按 proto 编码、`decodeProtoBody` 还原 camelCase（漏登/名错显式抛）；
- `unwrapProtoFrame` 错误帧 → `ApiError`（40300 + UTF-8 文本 msg）；
- 4 条推送解码形状逐字段断言；
- 订阅链路（FakeWebSocket 注入整条 Frame→protobuf→回调）：10030 转发 ChatMessage 形状、
  **退订后不再回调**（dispose 契约）、握手子协议不受迁移影响。

### 2.2 出包前自检（语法解析 + 类型比对 + web-mobile 构建）

三道都过：

1. **语法解析门禁**（新增 `app/tools/check-ts-parse.cjs`）：对 `app/assets/**/*.ts` 全量 parse、
   解析诊断零容忍——正是「尾部孤立花括号单测绿、整包黑屏」那类事故的闸。结果 **59 个文件 0 条诊断**。
   不做类型检查的原因：assets 在编辑器 tsconfig 下本就有一批历史类型噪音（App.ts 的 UIBase、
   lib es2015 缺 flatMap 等），与 0b-3 的 tsconfig 自包含决策一致。
2. **类型比对**（Cocos 自带 tsc，同一组选项分别打本树与 main）：main 62 条错误、本树 58 条——
   **新增代码零新增类型错误**，还顺手修掉 4 条历史的（`ProtoSweepResponse` 未登记接口、
   FriendsView `FriendList` 漏 import、`stopPoll` 私有方法跨类调用 ×2；其余差异均为行号漂移）。
   用的临时配置在 `%TEMP%/w6tscheck/`（types 指向各树 `temp/declarations`，skipLibCheck），
   工程内另留了 `app/tsconfig.check.json`（继承 `temp/tsconfig.cocos.json`）供 IDE/人工复跑。
3. **web-mobile 构建**：`CocosCreator.exe --build "platform=web-mobile;debug=true;orientation=portrait"`
   → **exit 36（成功码），build Task Finished in 45s**，产物在 `app/build/web-mobile/`。
   新工作树的 `temp/tsconfig.cocos.json` 由这次构建顺带生成。

   > 踩坑记录：Git Bash 里 `--project E:\\youxi...` 的反斜杠被 shell 吃掉，Cocos 拿到
   > `E:youxiworkspace...` 的坏路径静默挂起（无 temp/ 无输出，进程不退）。**路径必须用正斜杠**。

### 2.3 本地真实服务端对拍（自建隔离库 + 空闲端口）

```bash
# jar：本工作树（服务端代码 = main f12c607）mvn -pl game-server -am package -DskipTests
# 隔离库：CREATE DATABASE sanguo_w6ws（Flyway 自动迁到 V26）
java -jar serve/game-server/target/game-server.jar \
  --server.port=18080 \
  "--spring.datasource.url=jdbc:mysql://127.0.0.1:3306/sanguo_w6ws?useUnicode=true&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false" \
  "--game.config-dir=E:/youxiworkspace/game-1b-wave6-ws/shared-config"
# 对拍（8080 没动；本机没起 Redis，聊天限流/历史自动降级，属预期）
cd app && WS_E2E=1 \
  WS_E2E_BASE_URL=http://127.0.0.1:18080 \
  WS_E2E_WS_URL=ws://127.0.0.1:18080/ws \
  npx vitest run tests/ws-rest-parity.e2e.test.ts   # 2/2 绿
```

新增的社交对拍覆盖（`ws-rest-parity.e2e.test.ts` 第二条用例，双号 A/B）：

- **9 个 cmd 每条 WS、REST 两条通道都真打**：1270（世界+私聊）、1271（世界+私聊历史对拍）、
  1280（A→B WS 与 REST 各一次）、1281（B 同意 WS 与 REST 各一次）、1282（拒绝 REST 与 WS 各一次）、
  1283（删除 WS 与 REST 各一次）、1284（拉黑 REST + WS 幂等重放）、1285/1286（列表对拍，双向可见性断言）；
- **4 条推送用真实服务端字节断言**：10030（A REST 发言→B 的第二条 WS 收到）、10031（A 私聊→B 收到）、
  10032（A 申请→B 收到）、10033（ACCEPTED 与 REJECTED 各一次，A 收到）；
- CHAT/FRIEND 门槛（通关 201）不靠 DB 直推：测试号**通过 API 真打 101→102→103→201** 解锁
  （体力只在胜利时扣；战斗 seed 派生自 playerId，同号同关胜负确定，打不赢换新号重试，至多 5 次）；
  全都推不过的极端兜底：未推关新号做**错误路径对拍**（1270/1280 两条通道同回 40300 + 同文案）。

对拍 harness 顺手修的三处（不修跑不起来，均为环境/年代问题，不属业务改动）：

1. `CONFIG_VERSION` 写死 0.19.0 停在波 2 时代，服务端已 0.20.0 且战闸精确匹配 → `beforeAll` 按
   `/api/version` 取服务端真值；
2. 资产流水 `created_at`：REST 行是 JVM 本地时区文本、WS 行是 Codec 刻意的 UTC 文本（同一 instant
   两种写法，见 `millisToLocalIso` 注释）→ 对拍按同一 instant 归一后比业务字段（本机 JVM/Node 同时区）；
3. 双号第二条 WS：换票读外壳 `data.ticket`；`waitForPush` 同时接受 `protoWs`（`subscribePush`）
   与裸 `WsClient`（`subscribe`）。

## 3. 没做的 / 留给集成

- **模拟器回归**（任务书明确留给集成）：聊天收发（双端互见）、好友申请→同意→删除/拉黑、
  活动页 / 装备页 / Spine 上屏（上轮欠的截图）一并补。
- 私聊 UI（会话列表 / 私聊入口）：契约与推送（10031/解码）就绪，但波 5 客户端本来就没有私聊入口，
  本波不加新页面（ prefab-spec 流程另开）。
- 解除拉黑入口（接口 `friendUnblock` 已就绪、纯 REST）：无解除入口是现状的已知限制，等产品定交互。
- 世界频道仍只渲染最近 18 条（占位 UI 原样）；滚动加载、头像、表情不在本波。
- Redis 本机没起：限流/历史走了服务端降级路径（预期内），公网/联调环境有 Redis 时行为不变。

## 4. 提交清单（均在 `1b-wave6-social-ws`，未推送）

| commit | 内容 |
| --- | --- |
| `a27a197` | gen-proto 产物重新生成（social.proto 入列） |
| `5c8c765` | 社交 9 cmd WS 优先 + REST 兜底，推送解码与订阅（net 层） |
| `3c9612c` | 聊天/好友页推送订阅 + 删除/拉黑（ui 层 + 单测） |
| `4499879` | 对拍 harness 环境适配三处 |
| `6211e97` | 并发刷新序号守卫（ChatView/FriendsView 旧响应不盖新数据） |
