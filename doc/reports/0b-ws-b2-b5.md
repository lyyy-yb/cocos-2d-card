# 0b B2~B5 WS 全量切换与对照报告（2026-11-28）

- 结论：**客户端 B2~B5 已全部翻 live；25 个业务 cmd 的 REST/WS 对照已跑通。**
  服务端有意保留 REST 的 5 个 cmd 不迁移：`1001 版本 / 1002 健康 / 1011 登录 / 1012 实名 / 1014 登出`。
- 分支：`0b-client`；上游：`origin/0a-gateway ed91e5d`。

## 客户端切换

| 批次 | cmd | 状态 | GameApi 动作 |
|---|---|---|---|
| B1 核心读 + 战斗 | 1010 / 1013 / 1070 / 1060 / 1061 | live | 已切 |
| B2 卡牌 + 招募 | 1050 / 1051 / 1030 / 1031 | live | 已切 |
| B3 任务 + 挂机 + 引导 | 1020 / 1021 / 1040 / 1041 / 1042 / 1090 / 1091 | live | 已切 |
| B4 建号 + 君主 + 阵容 + 卡包 | 1103 / 1105 / 1080 / 1081 / 1104 | live | 已切 |
| B5 埋点 + 背包 + 流水 | 1100 / 1101 / 1102 | live | 已新增 `track/bag/assetLog` 并切 |

- `WS_MIGRATION_BATCHES` 全部标为 `live`，新增 `REST_ONLY_CMDS` 常量。
- `GameApi` 继续统一走 `viaWsOrRest`：WS 未连上时仍自动 REST，登录/建号竞态不会挂。
- 补齐 proto/REST 差异适配：任务 `-1/null`、挂机 `-1/null`、卡池、抽卡、阵容九宫格、卡牌 snake_case、君主、背包、流水等。

## 重连换票

服务端票据是一次性的；旧实现断线后会带已消费 ticket 重连，必然 401。

已修：

- `WsClient.connect(url, protocols, onProtocols?)` 增加重连协议提供器。
- 每次自动重连前调用 `onProtocols()`，重新 `POST /api/ws/ticket`。
- 换票失败走既有指数退避；不会泄漏/重放旧 ticket。
- `ProtoWsTransport.connect()` 每次初始连接与重连都生成新 ticket。

## REST/WS 对照

扩展 [ws-rest-parity.e2e.test.ts](../../app/tests/ws-rest-parity.e2e.test.ts)，从 B1 扩到 B1~B5：

```bash
WS_E2E=1 npx vitest run tests/ws-rest-parity.e2e.test.ts
```

真实结果：

```text
Test Files  1 passed (1)
Tests       1 passed (1)
Duration    514ms
```

对照项：

| 批次 | 接口 | 对照口径 | 结果 |
|---|---|---|---|
| B1 | 1010 / 1013 / 1070 / 1105 / 1060 / 1061 | 契约字段、档案、关卡、君主、战报、扫荡 | ✅ |
| B2 | 1050 / 1104 / 1030 / 1031 | 卡列表、卡包、卡池、抽卡结构 | ✅ |
| B3 | 1020 / 1040 / 1090 / 1091 | 主线、挂机、引导状态/步骤 | ✅ |
| B4 | 1081 / 1080 | 读阵容、存阵容 slots/power | ✅ |
| B5 | 1100 / 1101 / 1102 | 埋点 accepted、背包、资产流水 | ✅ |

写接口不都做两次真实累计对照（例如抽卡两次会扣两次元宝、领奖会改变状态），按风险分层：
读接口全字段深比；战斗战报去掉含 rid 的 `battleId` 后全量深比；写接口优先形状/关键结果对照，幂等与负向由服务端集成测试覆盖。

## 对照/切换中发现并修复的问题

### 服务端/契约

1. **抽卡 `guarantee` 用 bool 丢类型**
   - REST 真实值是 `"HARD" / "TEN" / null`，proto 原来是 bool。
   - 修为 `string guarantee = 4`，网关 `setGuarantee(str(...))`，客户端空串还原为 `null`。
2. **Guide pending 丢失**
   - `GuideService.state` 的 `pending` 是 `Integer guideId`，网关误用 `guides(List)` 解析，导致 WS pending 永远空。
   - 修复 `pendingGuides()`：按 guideId 从 features 里还原同一条。
3. **GuideStep 响应缺 pending**
   - REST `/api/guide/step` 实际返回完整 `{features, pending}`。
   - `GuideStepResponse` 增加 `repeated GuideFeature pending`。
4. **WS 保存阵容把空位传成 `""`**
   - proto repeated string 不能表达 null；业务层/DB 仍用 null 表示空位。
   - 网关进入 `formation.save` 前把空串还原为 null，否则战力计算 `Long.parseLong("")` 会 500。

### 客户端

1. **重连使用旧 ticket**：见上，已改为每次重连换新票。
2. **B2~B5 响应形状适配**：
   - `taskId=-1/rateStageId=-1/nextCost=-1/linkedLevel=-1` 按旧 REST 语义还原为 `null`；
   - 九宫格 `'' -> null / 'LORD' -> 'LORD' / 数字文本 -> number`；
   - 卡牌 proto camel 转旧 REST snake；
   - 资产流水 proto 毫秒转 REST `LocalDateTime` 本地 ISO 文本，空 rid 转 null。
3. **GameApi 扩展 B5**：新增 `track / bag / assetLog`，不再让 B5 只停在网关侧。

## 门禁

### 客户端

- `npx vitest run`：**46 passed / 6 skipped**。
- `WS_E2E=1 ...ws-rest-parity.e2e.test.ts`：**1 / 1 通过**。
- Cocos web-mobile：**exit 36**。

### 服务端

- `bash scripts/check-proto.sh`：**14 个 proto 全过**。
- 全量 surefire 报告聚合：**265 tests，0 failures，0 errors，0 skipped**。

## 还需要 MiniMax 配合的点

1. **同步两个契约修正**
   - `protocol/gacha.proto`：`GachaResult.guarantee` 从 bool 改 string。
   - `protocol/guide.proto`：`GuideStepResponse` 增加 pending。
   - 已在 `0b-client` 重新生成 Java/TS 产物；MiniMax 需要把这两处带进 `0a-gateway`，避免下次合并回退。
2. **同步网关修复**
   - guide pending 从 Integer 还原；
   - formation 保存前空串还原 null。
3. **部署复验**
   - 本地全绿后，服务器需要带这些修复重新部署；
   - 公网复验建议跑一次浏览器新号：登录 → WS → 建号 → 布阵 → 挑战 → 抽卡/任务/引导页。
4. **推送消费**
   - `10010 BALANCE_CHANGED` 已能到 `WsClient` 分发层；下一步在 UI 层订阅后刷新钱包，而不是每次都全量拉 profile。
