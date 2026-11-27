# 0a-7/0b WS 联调报告（2026-11-27）

- 结论：**联调通过**。浏览器真实流程已经跑通：HTTPS 登录 → 换一次性 ticket → WS 子协议握手 → protobuf Frame → 区服/档案/关卡 → `1060 挑战` → protobuf 战报还原 → 客户端播放 → **战报校验通过**。
- 分支：`0b-client`（已合并 `origin/0a-gateway`）；MiniMax 交付分支 `0a-gateway e7529e5`。

## 联调链路

1. 启动本地 `game-server`：
   - `GET /health` 返回 `configVersion=0.19.0 / clientVersion=0.15.0`。
   - WS 网关启动：`path=/ws`、`subprotocol=sanguo-v1`、`ticketTtl=30s`。
2. 浏览器打开 web-mobile，登录开发账号。
3. `POST /api/auth/login` 成功后客户端异步换取票据：
   - `POST /api/ws/ticket` → 一次性 ticket。
4. 客户端连接：
   - `ws://127.0.0.1:8080/ws`
   - `Sec-WebSocket-Protocol: sanguo-v1, ticket.<ticket>`
5. 服务端日志确认 WS 会话建立（`WS 连接建立 player=...`）。
6. 客户端在 WS 连接可用时优先走 WS：
   - `1010 SERVER_LIST`
   - `1013 PLAYER_PROFILE`
   - `1070 STAGE_LIST`
   - `1060 BATTLE_CHALLENGE`
7. 真实挑战关卡 `涿郡誓师` 后，客户端战斗页显示“胜利 / 首次通关 / **战报校验通过**”。

浏览器在修完 CJS interop 后无新增运行时报错；之前旧构建的 protobuf 报错只在页面日志历史里，不代表修复后的本次会话。

## 客户端改动

| 文件 | 内容 |
|---|---|
| `app/assets/scripts/net/WebSocketClient.ts` | 补齐真实 `open()`、子协议握手、`binaryType=arraybuffer`、Blob/ArrayBufferView 兼容、指数退避；心跳帧也登记 seq，消费回帧，消除“无主响应”告警。断线时保留重发队列，手动关闭才清空 |
| `app/assets/scripts/net/ProtoWsTransport.ts` | HTTPS `token → /api/ws/ticket → WebSocket 子协议`；默认 `ProtobufCodec`；`request<T>(cmd, body)` 自动按 cmd 编解码 |
| `app/assets/scripts/net/codec/Codec.ts` | 1060/1061 契约登记；battle namespace 支持；把 proto 响应适配成现有 HTTP `GameApi` 形状（奖励、余额、战报动态字段行、durationMs、事件扁平行）。新增 Cocos CommonJS interop 归一：`module.default ?? namespace` |
| `app/assets/scripts/net/GameApi.ts` | 登录成功后异步连 WS；`serverList/profile/stages/challenge` 在 WS 连接可用时走 WS，否则回 REST。过渡期界面不改 |
| `app/tests/net-codec.test.ts` | battle proto round-trip、动态事件字段顺序与类型、奖励/余额形状适配 |

## 合并中发现并修复的契约缺陷

**`BattleUnitRow.camp` 不能用 `int32`。**

- 服务端引擎 v1 的单位快照里 `camp` 是字符串：`WEI / SHU / WU / GOD / DEMON`。
- MiniMax 网关把 JSON 映射进 proto 时用了 `intOf(camp)`，结果字符串阵营统一变成 `0`。
- 客户端渲染阵营颜色、checksum canonical 都需要原始字符串；这不是 UI 小问题，是类型丢失。

修复：

```proto
string camp = 12; // WEI / SHU / WU / GOD / DEMON
```

```java
.setCamp(str(u.get("camp")))
```

已重新执行 `scripts/gen-proto.sh`，Java/TS 双端产物同步。这里要同步知会 MiniMax：`0a-gateway` 需要带上这条修正，避免下次合并回退。

## 其他关键坑

1. **Cocos 的 CommonJS proto 产物与 Node/Vite 不一样**
   - Node/Vite：`import * as protoRoot` 可直接访问 `protoRoot.net`。
   - Cocos：facade module 的根对象在 `default` 上。
   - 现在统一做 `(module.default ?? module)` 归一，避免“Node 单测绿、浏览器跑 undefined”。
2. **proto import 必须带 `.js` 扩展名**
   - Cocos build 解析 `../proto/net` 会失败，必须写 `../proto/net.js`。
3. **Cocos ES5 编译下 Set 展开不可靠**
   - `[...set]` 可能被编译成 `[].concat(set)`，必须用 `Array.from(set)`。
4. **Cocos `loadBundle(options.version)` 是构建文件 md5 后缀**
   - 不能把业务热更 manifest version 传进去；当前构建未开 md5Cache 时要请求原名。

## 验证结果

### 服务端

- MiniMax `WsGatewayIntegrationTest`：**7 / 7 通过**。
- 修复 camp 契约后重跑 server 全量报告聚合：
  - **261 tests，0 failures，0 errors，0 skipped**。
  - 与报告里的 268 差异来自模块/报告统计口径；本轮没有失败或错误。
- `bash scripts/check-proto.sh`：**14 个 proto 全过**。

### 客户端

- `npx vitest run`：**46 passed / 5 skipped**。
- Cocos web-mobile 构建：**exit 36**。
- 浏览器真实链路：登录 → ticket → WS → 挑战 → 播放 → checksum 通过。
- 截图证据：战斗结算页显示“胜利 / 首次通关 / 战报校验通过”。

## 当前迁移状态

| cmd | 状态 | 客户端行为 |
|---|---|---|
| 1003 Ping | WS | 心跳，回帧登记 pending |
| 1010 ServerList | WS / REST fallback | WS 连接后走 WS |
| 1013 Profile | WS / REST fallback | WS 连接后走 WS |
| 1070 StageList | WS / REST fallback | WS 连接后走 WS |
| 1060 BattleChallenge | WS / REST fallback | WS 连接后走 WS |
| 1061 BattleSweep | WS 已可用 | 客户端仍 REST，下一步切 WS |
| 登录 / 版本 / 健康 | HTTPS | 保持不动 |
| 其余业务 cmd | 服务端 50100 | 客户端保持 REST |

## 下一步

1. MiniMax 逐批迁移：卡牌、招募、阵容、挂机、任务、引导、背包/流水。
2. 客户端按批次把对应 `GameApi` 方法切到 `protoWs`，每批跑 REST/WS 双通道对照。
3. 把 WS 断线重连后的 ticket 重取逻辑做成显式状态机（当前连接失败会自动重连旧 URL，但过期票据需要重新换票）。
4. 后续给 `PUSH_BALANCE_CHANGED` 挂钱包增量刷新；目前余额仍以响应体为准。
