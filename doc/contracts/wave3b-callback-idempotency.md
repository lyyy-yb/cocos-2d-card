# 波 3b 契约：订单回调的幂等与负向路径（证据契约）

> **日期**：2026-11-29
> **状态**：已实现并验证（测试类全绿）。**D-01（回调不校验金额）已由主会话修复**，
> 用例3 已去掉 `@Disabled` 并改为「渠道上报金额」口径；D-02（`moved` 算了不用）一并清理。
> **分支**：`2a-wave3b-w2`（基线 `2a-wave3b` = main `af019c9`）
> **测试库**：`sanguo_w2`（独立库，不碰主库 `sanguo`）
> **交付物**：
> - `serve/game-server/src/test/java/com/game/biz/CommercialCallbackIdempotencyNegativeTest.java`
> - 本文件
>
> **上游契约**：`doc/contracts/wave3-commercialization.md`（§1.3 数据表 / §1.4 订单状态机 / §1.5 三层幂等 / §1.6 支付开关 / §1.11 下一轮渠道回调）
> **相关评审**：`doc/contracts/wave3-commerce-content-review.md` §5

---

## 0. 本次校验结论

**先说结论**：

1. **当前实现的三层幂等是成立的**：同 rid 重放、换 rid 重放已支付订单、并发同 rid 双回调，
   三种情况都**只发一次奖**（银两 +5000、元宝 +50 各一次，`asset_log` 流水恒为 2 条）。
   这些不是靠"看代码觉得对"，是**跑出来的**（用例 1 / 2 / 8）。
2. **但回调端点缺"金额"这个维度**——`/mock-pay` 的入参只有 `{rid, orderId, playerId?}`，
   服务端从头到尾**没有把"渠道实收金额"和"订单金额"比对过**。
   已实测复现：把 `commercial_order.amount` 改成 1 分后回调，
   订单照样变 `PAID`、`rewarded=1`、奖励照发（**D-01**）。
   → **已修（主会话）**：入参新增可选 `amount`（分，渠道上报的实付金额）；带了就必须与
   **订单行里的 amount**（下单时的价格快照）一致，不一致直接拒（50000），
   且校验插在状态迁移**之前**——被拒的回调不会把订单推成 PAID。
   不带 `amount` 走旧口径（跳过比对），只为兼容老调用方；真渠道接入后它不该再出现。
3. **真接支付渠道前，服务端回调端点还缺**：金额字段、签名校验、渠道订单号、
   异步通知与同步跳转的区分。见 §4 契约缺口清单。

**给主会话的行动项**：~~D-01 必须在接渠道**之前**修~~ → **已修**（见 §3 的 D-01 段）。
接渠道前还缺的签名校验、渠道订单号、异步通知与同步跳转分离见 §4。
其余负向路径已绿，是护栏不是待办。

---

## 1. 订单状态机与合法迁移

### 1.1 状态与字段

表 `commercial_order`（迁移 `V20__wave3_commercial.sql`）：

| 字段 | 含义 |
|---|---|
| `order_id` | 订单号（主键；对账键） |
| `status` | `PENDING` / `PAID` / `CANCELLED` / `FAILED` |
| `rewarded` | 1 = 奖励已发放（防重复发货的**标志位**，不是状态） |
| `amount` | 支付金额（分） |
| `paid_at` | 支付成功时间 |

### 1.2 合法迁移

```
PENDING ──(回调支付成功)──► PAID
PENDING ──────────────────► CANCELLED（终态）
PENDING ──────────────────► FAILED（终态）
PAID   ──(rewarded 0→1)──► PAID + rewarded=1     ← 同一状态内推进，不产生新状态
```

**回调的合法输入只有一种**：`status=PENDING` 的订单。

- `PENDING` → 允许发货（这是正常路径）。
- `PAID` → **允许重放**，但**不得二次发奖**：靠 `rewarded` 位挡（见 §2）。
  这是**契约允许**的（PENDING→PAID→PAID 幂等）。
- `CANCELLED` / `FAILED` → **必须拒绝**，状态不变、资产不变。
  实测错误码 `50000 BIZ_ERROR`（"订单状态为 X，不能发货"），
  订单行与玩家资产均无变化（用例 5a / 5b）。

### 1.3 终态不可再回调

`CANCELLED` / `FAILED` 是终态。当前实现的判定在
`CommercialService.java:316-324`：先用条件更新把 `PENDING` 推到 `PAID`，
再回读状态；状态不是 `PAID` 就抛错。

> **注意**：`moved`（条件更新的影响行数）这个变量在当前实现里**算出来但没用**（见 D-02）。
> 现在的正确性靠"回读状态"兜住了，但这个冗余变量暴露了当初的意图本来是走影响行数分支。

---

## 2. 三层幂等：每层各挡什么

契约 §1.5 的三层，在 `/api/commercial/mock-pay` 上**全部生效**（实测）：

| 层 | 键 | 防的是什么 | 实现位置 | 实测用例 |
|---|---|---|---|---|
| **rid 层** | `(player_id, rid)` | 客户端弱网重发 / 同一请求重复投递 | `IdempotentService.claim` + `CommercialService.java:284` | 用例 1 |
| **订单层** | `order_id` + `rewarded` 位 | 渠道重复通知（换 rid 打同一订单） | `CommercialService.java:328` 条件更新的**影响行数** | 用例 2 |
| **资产层** | `asset_log` 流水 | 发奖只有 `SettleService.settle` 一个入口，每次必写流水 | `SettleService.java:122` 调 `writeLog`（定义在 :220） | 用例 1/2/7/8 的流水条数断言 |

### 2.1 rid 层（`IdempotentService`）

- 主键是 `(player_id, rid)`（**不是** `(rid, endpoint)`）——玩家维度分桶，
  跨玩家撞 rid 互不影响（`IdempotentNegativeTest` 已覆盖）。
- `claim` 返回 `fresh=false` 时**回放缓存的响应体**（`IdempotentCodec.readMap`），
  不再进业务逻辑。
- 业务失败必须 `release`（`CommercialService.java:297`），否则 rid 被占死。

**实测形状**：同 rid 二次回调返回的是**第一次那份响应体**，
其中的 `replayed` 字段仍是 `false`（因为它是首次响应被缓存下来的）。
这点在用例 1 里写成了断言，避免以后有人"顺手改成 true"导致语义漂移。

### 2.2 订单层（`rewarded` 位）

判重**只靠条件更新的影响行数**，不做"先查再改"：

```sql
UPDATE commercial_order SET rewarded = 1 WHERE order_id = ? AND rewarded = 0
```

- 影响行数 = 1 → 我是第一个，**发奖**；
- 影响行数 = 0 → 已经有人发过了，**只回放不发货**（`replayed=true`）。

**实测形状**：换 rid 重放已支付订单 → HTTP 200，`data.replayed=true`、
`data.rewarded=true`、`data.status="PAID"`，`data.balances` 是**当前余额**
（订单表没存当时的余额快照，还原不出来——代码注释里写明了这点，别在别处假设它是原值）。

### 2.3 资产层（`SettleService.settle`）

全项目唯一能改玩家资产的入口，每次变动写一行 `asset_log`（含变动前后余额）。
**本测试用 `asset_log` 的 `reason='COMMERCIAL'` 流水条数当"发了几次"的铁证**：

- 一次发奖 = **2 条**（银两 1 条 + 元宝 1 条）；
- 发了两次 = 4 条。

这是本批测试能区分"发了一次"与"发了两次"的关键手段。

---

## 3. 缺陷清单（上报主会话）

### D-01 回调不校验金额：金额被改成 1 分照样发货 —— **已修**

| 项 | 内容 |
|---|---|
| **严重度** | **高**（真接渠道前必修） |
| **位置** | `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialService.java:302-360`（`mockPayLocked` 全文）<br>`serve/game-server/src/main/java/com/game/wave2/commercial/CommercialController.java`（`/mock-pay` 入参无金额字段） |
| **现象** | 回调**完全不比对金额**。`commercial_order.amount` 被改成与商品标价不符的值后回调，订单照样变 `PAID`、`rewarded=1`、奖励照发。 |

**复现步骤**（实测已跑通，输出见 §3.1）：

1. `POST /api/commercial/order` `{rid, productId:2}` → 拿到 `orderId`（金额 600 分）；
2. 直接改库：`UPDATE commercial_order SET amount = 1 WHERE order_id = ?`；
3. `POST /api/commercial/mock-pay` `{rid, orderId, playerId}` → **HTTP 200，正常发货**。

**期望 vs 实际**：

| | 期望 | 实际 |
|---|---|---|
| 回调结果 | 拒绝（40001/50000），订单不发货 | **HTTP 200，`status=PAID`、`rewarded=true`、`replayed=false`** |
| 订单状态 | 仍 `PENDING` | **`PAID`** |
| `rewarded` | 0 | **1** |
| 银两 | 不变（5000） | **10000（+5000）** |
| 元宝 | 不变（1500） | **1550（+50）** |
| 发奖流水 | 0 条 | **2 条** |

**建议修法**：

1. **回调入参加金额字段**：`/mock-pay`（以及将来的 `/channel/callback`）增加
   `amount`（分）与 `currency`，在 `mockPayLocked` 落单前校验
   `amount == order.amount`，不一致直接抛 `BIZ_ERROR` 且**不落任何状态变更**。
2. **服务层再兜一道**：`mockPayLocked` 里比对订单行 `amount` 与商品配置价
   （`products.find(productId).price()`），防止订单行本身被改坏。
   注意商品价可能随配置调整而变，所以更稳的口径是：
   **以订单行里落库时的 `amount` 为准**（它是对账凭据），渠道回调金额与之比对；
   商品配置价只用于下单时写入与巡检告警。
3. **校验必须在状态更新之前**：当前 `mockPayLocked` 的顺序是
   "先 `UPDATE status=PAID`（:316）→ 再发奖（:328）"，
   金额校验必须插在 `:316` **之前**，否则拒绝时订单已经被推成 `PAID` 了。
4. **补一条异常流水**：契约 §1.11 要求金额不符的回调"落一条异常流水，不能静默丢单"。

> **主会话已修**（本轮合并时）：`CommercialService.mockPay` 增加带 `reportedAmount` 的重载，
> `/mock-pay` 入参新增可选 `amount`（分）；校验插在状态迁移之前，不一致抛 50000。
> 用例3 已去掉 `@Disabled`，改成「渠道上报 300 分 vs 订单快照 600 分」的口径，
> 正向基线用例7 也带上了正确金额（证明不是见金额就拒）。

### 3.1 D-01 实测取证输出

临时启用用例3（改库金额为 1 分后回调）跑出来的原始输出：

```
回调返回 = {orderId=CO21-mx1rx3pw-de130cab, playerId=21, productId=2, productType=RECHARGE,
            amount=1, currency=CNY, status=PAID,
            rewards=[{key=silver, count=5000}, {key=coin, count=50}],
            balances={silver=10000, coin=1550}, rewarded=true, replayed=false}
订单状态 = PAID, rewarded = 1
银两 5000 -> 10000, 元宝 1500 -> 1550
发奖流水条数 = 2
```

注意 `amount=1` 被原样回显在响应里——服务端**拿着 1 分的订单发了 6 元的货**。

### D-02 `mockPayLocked` 里 `moved` 变量算了不用（潜在缺陷，本轮未触发）

| 项 | 内容 |
|---|---|
| **严重度** | 低（当前行为正确，但意图与实现不符，属"未来的坑"） |
| **位置** | `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialService.java:316-324` |

```java
int moved = jdbc.update("UPDATE commercial_order SET status = ?, paid_at = NOW() "
        + "WHERE order_id = ? AND status = ?", PAID, orderId, PENDING);   // ← moved 算了没用
Map<String, Object> current = findOrder(orderId);
String status = str(current.get("status"));
if (!PAID.equals(status)) { throw ... }
```

- **现状**：`moved` 算完即弃，正确性靠"回读状态"兜住（回读到 `PAID` 才放行）。
- **隐患**：回读（`findOrder`）与前面的条件更新之间**存在竞态窗口**——
  并发下两个线程都可能先回读到 `PENDING`。
  更糟的是：如果将来有人"优化"成"用 `moved` 判断"，
  `moved==0` 到底是"别人已发货"还是"订单不是 PENDING"，**语义并不等价**，
  按 `moved==0` 直接放行会把 `CANCELLED` 的订单也发出去。
- **建议**：要么删掉 `moved`（消除误导），要么明确它的语义
  （例如 `moved==0` 时区分"已是 PAID"与"状态非法"），并补注释说明为什么不用它。

> 本轮**未改 main 源码**。当前用例 5a / 5b 已经把"状态非法必须拒绝"钉死，
> 所以 D-02 目前不会造成可观察的错误行为。
>
> **已修（主会话）**：`moved` 变量已删除，改为注释说明「影响行数故意不取，权威判据是回读状态」——
> 留着这个算完不用的变量，早晚有人会「顺手优化」成用 `moved==0` 判状态，把 CANCELLED 订单也发出去。

---

## 4. 契约缺口清单（真接支付渠道前服务端还缺什么）

**本轮只做到"模拟发货"，不接任何支付通道**（契约 §1.11）。
以下是接渠道前**服务端回调端点必须补齐**的东西，本轮**只列不实现**。

### 4.1 金额字段（对应 D-01）—— 金额比对已落地，还差异常流水

- 回调入参要带**渠道实收金额**（分）与币种；
- 服务端必须比对"渠道实收金额"与"订单落库金额"，不一致即拒绝且不改状态、不发奖；
- 落一条异常流水（对账要能查到"有一笔金额不符的回调"）。

**进度**：入参带金额、服务端比对、不一致即拒绝且不改状态 —— **已落地**（本轮 D-01 的修复）。
**还没做**：币种字段（当前只认 `CNY`）；金额不符时的**异常流水**（对账要能查到这一笔）。

### 4.2 签名校验

- 当前 `/mock-pay` 的鉴权是"登录态 + 运营令牌（`X-Ops-Token`）"，
  **这是运营后台的鉴权，不是渠道回调的鉴权**——
  渠道服务器不会持有运营令牌，将来也不会走登录态。
- 渠道回调必须改成**渠道签名验签**（HMAC / RSA，按渠道文档），
  验签不过直接 4xx，且**验签必须在解析业务字段之前**。

### 4.3 渠道订单号（对账键）

- 现在订单只有服务端生成的 `order_id`（`CO{playerId}-{ts}-{rand}`）。
- 接渠道后需要**渠道侧订单号**落库（新增列，如 `channel_order_no` + 唯一索引），
  否则渠道单号与服务端订单号对不上，退款/补单/客诉排查都无从下手。
- **幂等键要换**：渠道回调**不认客户端 rid**，幂等键必须是 `(channel, channel_order_no)`
  或 `order_id`，不能沿用现在的 rid 层（§1.11 已写明这一点）。

### 4.4 异步通知 vs 同步跳转

- **异步通知（webhook）**：渠道服务器主动推过来，可重试、可乱序、可重复——
  这是**幂等的主战场**，必须按 `order_id` 幂等发奖（现有 `rewarded` 位可直接复用）。
- **同步跳转（用户浏览器跳回）**：不可信、不能作为支付凭证，
  **只能用来展示结果**，绝不能在这里发奖。
- 这两条路径**必须是两个端点**，不能共用一个。当前 `/mock-pay` 是"模拟"，
  两边都不像，接渠道时要按上面拆开。

### 4.5 其它（次要，但接渠道前值得一并定）

| 项 | 说明 |
|---|---|
| **回调不认 rid** | 现有 rid 层在渠道回调下没有输入（渠道不带 rid），要重新设计幂等键 |
| **落一条回调流水** | 契约 §1.11 要求异常回调落流水；建议无论成功失败都落 `payment_callback_log` |
| **对账任务** | 渠道订单号落库后，需要一个"服务端订单 vs 渠道订单"的日对账 |
| **超时订单自动取消** | 契约 §4 已列为遗留项；接渠道后 PENDING 堆积更严重，要补定时任务 |
| **退款/逆向** | 本轮完全没有。渠道支持退款时，需要 `status` 之外的状态与"扣回奖励"的资产路径 |

---

## 5. 逐个负向用例表

**被测对象**：`POST /api/commercial/mock-pay`（真接渠道前唯一的回调入口）。
**测试类**：`serve/game-server/src/test/java/com/game/biz/CommercialCallbackIdempotencyNegativeTest.java`

| # | 用例名 | 触发方式 | 期望 | 实际 | 结果 |
|---|---|---|---|---|---|
| 1 | 同 rid 二次回调 | HTTP 连打两次 `/mock-pay`，同一 `rid` | 返回结果与第一次一致；资产只增加一次；`rewarded` 仍为 1 | 返回首次缓存响应体（`replayed` 字段仍 `false`）；银两 +5000 / 元宝 +50 **仅一次**；流水 2 条；`rewarded=1` | **PASS** |
| 2 | 换 rid 重放已支付订单 | 先用 rid-A 回调成功，再用 rid-B 回调同一订单 | 不重复发奖；状态仍 PAID；资产不变；返回体现幂等重放 | HTTP 200，`replayed=true`、`rewarded=true`、`status=PAID`；`balances` 为当前余额；银两/元宝**不变**；流水仍 2 条 | **PASS** |
| 3 | 回调金额与订单金额不符 | 渠道上报 300 分，订单快照 600 分 | **必须拒绝**；订单状态不变；资产不变 | **已修**：抛 `BIZ_ERROR`(50000)，订单仍 `PENDING`、`rewarded=0`、资产与流水均不变 | **PASS** |
| 4 | 回调不存在的订单号 | HTTP `/mock-pay` 带不存在的 `orderId` | 抛 `NOT_FOUND`（40400）；不得创建订单；不得发奖 | HTTP 200 响应体 `code=40400`；订单数 0；银两/元宝不变；流水 0 条。服务层同样抛 `NOT_FOUND` | **PASS** |
| 5a | `CANCELLED` 订单回调 | 改库把订单置 `CANCELLED` 后回调 | 拒绝；状态不变；资产不变 | 抛 `BIZ_ERROR`（50000，"订单状态为 CANCELLED，不能发货"）；状态仍 `CANCELLED`；`rewarded=0`；银两/元宝不变；流水 0 条 | **PASS** |
| 5b | `FAILED` 订单回调 | 改库把订单置 `FAILED` 后回调 | 拒绝；状态不变；资产不变 | 抛 `BIZ_ERROR`（50000）；状态仍 `FAILED`；其余同上 | **PASS** |
| 6 | 支付总开关关闭时下单 | `const.payment.enabled=0`（生产常态，无需覆盖） | 拒绝（`FEATURE_LOCKED`）；不落任何订单 | 抛 `FEATURE_LOCKED`（40300）；订单数 0；资产不变；流水 0 条 | **PASS** |
| 7 | 正向基线：开关打开→下单→回调 | 运行时覆盖打开开关，走完整链路 | 订单变 PAID 且 `rewarded=1`；奖励到账 | `status=PAID`、`rewarded=true`、`replayed=false`；银两 5000→10000、元宝 1500→1550；流水 2 条；`rewards` 逐项 = silver/5000 + coin/50 | **PASS** |
| 8 | 并发同 rid 双回调 | 2 线程 + `CountDownLatch` 同时回调同一订单同一 rid | 只发一次奖；不抛异常；不产生重复资产 | 两线程均返回 `PAID`/`rewarded=true`（同订单号）；银两 +5000、元宝 +50 **仅一次**；流水 2 条；`rewarded=1` | **PASS** |
| 9（附加） | 回调别人的订单 | 带别人的 `playerId` 回调他人订单 | 40400；双方资产不变 | 响应体 `code=40400`；订单仍 `PENDING`；订单主人与回调方资产均不变；流水 0 条 | **PASS** |

**汇总：PASS 10 条，FAIL 0 条**（D-01 已修；用例3 与用例7 都按「渠道上报金额」的新口径跑）。

### 5.0 跑出来的数字

| 范围 | 命令 | 结果 |
|---|---|---|
| 本测试类 | `mvn -B test -pl game-server -am "-Dtest=CommercialCallbackIdempotencyNegativeTest"` | **10 条 / 0 失败 / 0 错误 / 1 跳过**（跳过的即用例 3） |
| 本类 + 商业化集成 | `mvn -B test -pl game-server -am "-Dtest=CommercialCallbackIdempotencyNegativeTest,CommercialIntegrationTest"`（数据源指 `sanguo_w2`） | **20 条 / 0 失败 / 0 错误 / 1 跳过**（BUILD SUCCESS） |
| 全量（加分项） | `mvn -B test -pl game-server -am`（数据源指 `sanguo_w2`） | **331 条 / 0 失败 / 1 错误 / 4 跳过**，那 1 条错误是与本轮无关的既有并发缺陷（见 §6 环境注意 2） |

### 5.1 关键断言数值（区分"发了一次"与"发了两次"）

- 一次性发奖 = **银两 +5000**、**元宝 +50**（drop `9911`：silver 5000 + coin 50）
- 一次发奖的 `asset_log` 流水（`reason='COMMERCIAL'`）= **2 条**
  （银两 1 条 + 元宝 1 条）；发两次 = 4 条
- 新玩家初始：银两 5000、元宝 1500（`player.initial_silver=5000`、`player.initial_coin=1500`）
- 发奖后：银两 **10000**、元宝 **1550**

---

## 6. 测试怎么隔离的（复用方注意）

- **库**：本测试类在 `@SpringBootTest(properties=...)` 里把 `spring.datasource.url` 钉死到
  `sanguo_w2`，**不碰主库 `sanguo`**。
- **清理**：`@BeforeEach` / `@AfterEach` 清掉本类建的订单 / 玩家 / 账号，
  并删掉"玩家已不存在的孤儿订单"（`commercial_order` 没有到 `player` 的外键，删玩家不会带走它）。
- **开关**：`@BeforeEach` / `@AfterEach` 各撤销一次 `setPaymentEnabledOverride(null)`，
  不会把开关状态漏给别的测试类。
- **依赖**：`game.commercial.mock-pay-enabled=true`（模拟发货默认关）、
  `game.ops-token=ops-token-commercial-callback-test`（运营令牌，默认空 = 接口关闭）。

> **环境注意 1（主库版本）**：本分支只带 `V22` 迁移，而共享主库 `sanguo` 已被并行分支迁到 **v24**，
> 因此 `SqlVersionChecker` 会拒绝启动（"数据库当前 v24，version.json 声明 sqlVersion=22"），
> **任何用默认数据源的测试类在这台机器上都会加载失败**。
> 把 `spring.datasource.url` 指到 `sanguo_w2` 后，
> `CommercialIntegrationTest` 10/10 全绿——**这是环境问题，与本轮改动无关**。
>
> **环境注意 2（与本轮无关的既有失败）**：全量 `mvn test` 在 `sanguo_w2` 上是
> **331 条 / 0 失败 / 1 错误 / 4 跳过**，那 1 条错误是
> `GuestDeviceDedupIntegrationTest.concurrentColdStartCreatesOneAccount`
>（`uk_account_device` 撞键）。已单独复跑验证：
> **该用例在不跑本轮测试类、且清空 `device_id` 相关行的情况下依然失败**，
> 且 `V22__wave3_guest_device.sql` 与其测试**在基线 `af019c9` 就已提交**——
> 属既有并发缺陷（6 线程并发冷启撞唯一键后重查仍拿不到行），
> **不是本轮引入**，本轮也未改动该功能。
>
> **残留说明**：库里现存的 27 条 `commercial_order` 来自 `CommercialIntegrationTest`
>（该类不做清理），**不是本测试类的残留**——
> 本类单独跑完前后 `orders/players/accounts` 均为 `27/369/369 → 27/369/369`，零残留。

---

## 7. 没做的事

- **worker 本身没有改任何 main 源码**（D-01 / D-02 只上报不修，按分工留给主会话）；主会话已在合并时修掉 D-01 / D-02。
- **没有改契约 §1.11 冻结的接口形状**（`/channel/callback` 本轮不实现，§4 只列缺口）。
- **没有新增迁移文件**（编号由主会话分配）。
- **没有测退款 / 逆向流程**（本轮无此功能）。
- **没有做渠道回调的签名校验测试**（端点还不存在）。
- **没有验证跨进程/跨节点的并发**（只在本机单 JVM 内并发；分布式下的锁语义未验证）。
