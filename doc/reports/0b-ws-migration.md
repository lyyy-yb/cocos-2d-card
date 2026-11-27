# 0b WS 迁移批次与 REST/WS 对照报告（2026-11-27）

- 结论：**B1 已切到 WS，并通过真实 REST/WS 对照；B2~B5 已建立客户端迁移路由表，等待 0a 网关逐批 live。**
- 分支：`0b-client`；依赖 MiniMax `0a-gateway`。

## 迁移批次

客户端不再散落地写 `if (protoWs.connected)`，统一走 `viaWsOrRest(cmd, body, restFallback)`。是否走 WS 由 [ProtoWsTransport.ts](../../app/assets/scripts/net/ProtoWsTransport.ts) 的迁移表决定：**必须“已连接 + 服务端已迁移”**，避免 proto 有 message 但网关返回 50100 的假切换。

| 批次 | 名称 | cmd | 当前状态 | 客户端动作 |
|---|---|---|---|---|
| B1 | 核心读 + 战斗 | 1010 区服 / 1013 档案 / 1070 关卡 / 1060 挑战 / 1061 扫荡 | **live** | GameApi 已切 |
| B2 | 卡牌 + 招募 | 1050 卡列表 / 1051 升级 / 1030 卡池 / 1031 抽卡 | ready | 未切；网关 live 后只改批次状态 |
| B3 | 任务 + 挂机 + 引导 | 1020 / 1021 / 1040 / 1041 / 1042 / 1090 / 1091 | ready | 未切 |
| B4 | 建号 + 君主 + 阵容 | 1103 / 1105 / 1080 / 1081 | ready | 未切 |
| B5 | 背包 + 流水 + 埋点 | 1100 / 1101 / 1102 | pending | 未切 |

`GameApi` 当前通过 `canUseWs(cmd)` 路由，未迁移 cmd 一定走 REST。客户端错误表新增 `NOT_MIGRATED=50100`。

## REST/WS 对照

新增可重复执行的 E2E：[ws-rest-parity.e2e.test.ts](../../app/tests/ws-rest-parity.e2e.test.ts)。

```bash
WS_E2E=1 npx vitest run tests/ws-rest-parity.e2e.test.ts
# 可选：
# WS_E2E_BASE_URL=http://127.0.0.1:8080
# WS_E2E_WS_URL=ws://127.0.0.1:8080/ws
```

本次真实结果：

```text
Test Files  1 passed (1)
Tests       1 passed (1)
Duration    574ms
```

对照项：

| 接口 | 对照口径 | 结果 |
|---|---|---|
| `1010 ServerList` | 比较 id/name/status/seq；REST 额外 recommend/open_at 是展示字段，不进 B1 契约 | ✅ |
| `1013 Profile` | 全字段深比较，含 wallet 四项 | ✅ |
| `1070 StageList` | 全业务字段深比较 | ✅ |
| `1060 Challenge` | 比较胜负 / 战力 / hints；`report` 去掉含 rid 的 `battleId` 后全量深比较，checksum / units / events 必须一致 | ✅ |
| `1061 Sweep` | 功能开放时比较 stageId/times/rewards/balances；新号可能被 SWEEP 引导锁住，此时跳过，网关集成测试已覆盖幂等 | ✅（B1 E2E 本次条件跳过） |
| `1050 CardList` | 服务端未迁 WS，必须显式 50100；随后 REST fallback 可用 | ✅ |

挑战对照特别重要：REST 与 WS 用不同 rid，但战斗 seed 不含 rid，所以去掉 `battleId` 后战报必须完全等价。这个用例能同时抓“skills 数组丢失”“camp 类型丢失”“动态事件类型丢失”。

## 对照抓出并修复的真实缺陷

1. **`ProtoWsTransport` 漏 import `HttpClient`**
   - Node 单测曾经没直接跑到 ticket，浏览器真实换票会 `HttpClient is not defined`。
   - 已修；ticket 正常签发、消费。

2. **WS Profile 丢 `accountId`**
   - REST `/api/player/profile` 返回 `accountId=9561`，WS 返回 `0`。
   - 原因：网关调用 `auth.profile(0L, playerId)`，而 SQL 没查账号 id，直接输出入参。
   - 修复：`AuthService.profile` SQL 增加 `a.id AS account_id`；入参大于 0 优先，否则 DB 值兜底。

3. **WS 战报丢单位技能**
   - REST units 有 `skills:[20001,20101,20102,20103]`，WS 是 `[]`。
   - 原因：service Map 里是 `int[]`，`WsCommandRouter.ints()` 只识别 `List<?>`。
   - 修复：新增 `numbers()`，支持 `Collection / int[] / long[] / Number[]`。

4. **WS 战报事件里的数值数组可能丢**
   - `BattleEventValue.kind=4` 原来只识别 `List<?>`；引擎事件字段可能是原始数组。
   - 修复：`eventValue()` 统一走 `numbers()`，保证 canonical/checksum 所需类型不丢。

5. **WS Sweep 响应丢 balances**
   - 客户端旧类型只写了 rewards，但 REST 实际也返回 balances。
   - 适配层补齐 `balances`，`GameApi.SweepResult` 同步补类型。

6. **错误帧只有 code，没有服务端文案**
   - WS 错误 body 是 UTF-8 文本，不是 response proto。
   - `unwrapProtoFrame` 现在尝试按 UTF-8 解出服务端错误，本次测试立即定位到“关卡不存在/引导未开放”。

7. **Playtime 测试零点前会挂（顺带发现）**
   - `MutableClock` 原来从 `Instant.now()` 开始；23 点后 +61 分钟跨到第二天。
   - 配额按“今天”口径只统计跨零点后的分钟，测试就从“大概率过”变成“零点前必挂”。
   - 修复：测试时钟固定当天中午，`reset()` 回到 base，而不是当前时间。

## 门禁

### 客户端

- `npx vitest run`：**46 passed / 6 skipped**（新增 REST/WS E2E 默认跳过）。
- `WS_E2E=1 npx vitest run tests/ws-rest-parity.e2e.test.ts`：**1 / 1 通过**。
- Cocos web-mobile 构建：**exit 36**。

### 服务端

- 全量 surefire 报告聚合：**261 tests，0 failures，0 errors，0 skipped**。
- 修复后重点回归 `PlaytimeGuardIntegrationTest`：6 / 6 通过。

## 下一步

1. MiniMax 按 B2 → B3 → B4 → B5 逐批把网关路由接上；每批完成后把对应批次状态从 `ready` 改为 `live`。
2. 我每批跑同一套 REST/WS E2E：
   - 读接口全字段对照；
   - 写接口用独立新号或幂等 rid 对照；
   - 未迁移 cmd 断言 50100；
   - 批次 live 后把 client route 打开。
3. 推送 `10010 BALANCE_CHANGED` 在 B2/B3 上线后挂钱包增量刷新。
