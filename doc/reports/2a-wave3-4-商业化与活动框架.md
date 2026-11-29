# 波 3 前置：商业化（commercialization）+ 活动框架（activity）

- 日期：2026-11-29
- 执行：MiniMax（2a 线）｜分支 `2a-wave3`｜基线 main `d84f0ac`
- 状态：**实现完成 + 契约待三方评审**
- 契约：[`doc/contracts/wave3-commercialization.md`](../contracts/wave3-commercialization.md)
- 依据：`docs/阶段1收尾与阶段2整体计划.md` v1.5 §4 波 3

> 本轮做波 3 的**两件前置**：① 商业化 schema 先行（充值/首充/月卡/VIP/礼包，**支付开关默认关**）；
> ② 活动框架骨架。**不接任何支付通道**（SDK 等企业主体）。
> 波 3 的「内容扩容（主线章节 / 卡 / 技能）」由内容线与其它 worker 负责，不在本报告范围。

---

## 1. 契约摘要

### 1.1 商品模型

一个商品 = `commercial.json` 的一行，字段与口径：

| 字段 | 类型 | 口径 |
| --- | --- | --- |
| `id` | int | 商品 id，订单里落这个值 |
| `type` | string | `RECHARGE` / `FIRST_RECHARGE` / `MONTH_CARD` / `GIFT_PACK` / `VIP` |
| `nameTerm` | int | 名字条 id（**表里不许出现字面文案**，铁律 8） |
| `price` | long | 支付金额，**单位：分**（600 = 6 元） |
| `currency` | string | 币种（本轮只有 `CNY`） |
| `dropId` | int | 奖励，**走 dropId**（见下） |
| `limit` | int | 该商品对**同一玩家**的终身限购次数；`0` = 不限 |
| `vipLevel` | int | VIP 等级（仅 `VIP` 类） |
| `days` | int | 有效天数（月卡 / VIP；`0` = 按自然月 / 永久） |

**`rewards` 选型：走 `dropId`，不内联 items。** 三条理由：与副本/塔/邮件附件同一套掉落表（数值只有一份真相）；
`drop.json` 已有校验器（掉落 id 必须存在、道具 key 必须合法）；内容线已经在维护 `drop.json`，再开一种格式就多一种要同步的格式。
代价：商品暂时不能单独配概率/多档——将来给 `DropDef` 加权重即可，不动商品表。

**配置表两层读取**（内容线还没出表）：

```
shared-config/commercial.json   ← 内容线权威表（优先）
  ↓ 读不到
classpath:wave3/commercial.json  ← jar 内 provisional（本轮新建，占位数值）
```

两份都读不到 → **启动即报错**（构造器里加载，不懒加载）。宁可起不来，也不能带着空商品表开打。
provisional 表的 `nameTerm` 全是 `0`：**词条归内容线，服务端不编词条 id**（编出来的 id 在 `term.json` 里不存在，客户端查不到就是一片空白）。

### 1.2 订单状态机

```
                 ┌──────────────► CANCELLED（终态）
                 │
PENDING ─────────┼──────────────► FAILED（终态）
  │              │
  └──────────────┴──────────────► PAID ──(rewarded 0→1)──► PAID + rewarded=1
```

| 状态 | 合法迁出 | 可否重试 |
| --- | --- | --- |
| `PENDING` | → `PAID` / `CANCELLED` / `FAILED` | **可**：同一 `order_id` 可再次发起支付 |
| `PAID` | 无（`rewarded` 是标志位，不是状态） | **可**：`rewarded=0` 时允许补发奖 |
| `CANCELLED` / `FAILED` | 无 | 玩家**重新下单**（新 `order_id`） |

**失败可重试的三种情形**：① 支付失败 → 下新单；② **支付成功但发奖失败（`rewarded=0`）→ 同一个 `order_id` 重试发货**
（本轮 `mockPay` 就是这条路径，下一轮渠道回调的补偿也是它）；③ 订单挂 `PENDING` 超时 → `CANCELLED` 后重新下单。

### 1.3 幂等（三层，缺一不可）

| 层 | 键 | 挡的是 | 落点 |
| --- | --- | --- | --- |
| 请求层 | `(player_id, rid)` | 客户端弱网重发 | `IdempotentService`（标签 `commercial.order` / `commercial.mock-pay` / `activity.claim`） |
| 业务层：下单 | `order_id`（主键） | 同一笔订单被重复创建 | `commercial_order` 主键 |
| 业务层：发奖 | `order_id + rewarded` | 同一笔订单重复发货 | `UPDATE ... WHERE rewarded=0` 的**影响行数** |

**回调幂等（下一轮）**：同一 `order_id` 重复回调只发一次奖——靠 `rewarded` 标志位。
本轮 `mockPay` 与渠道回调走**同一条代码路径**，下一轮接上时幂等不用重写。
**换 rid 再来一次**：业务层挡住第二份发奖，**回放同一份业务结果**（`replayed=true`），余额给当前值（订单表没存当时的余额快照，别在别处假设它是原值）。

### 1.4 支付开关（默认关）

| 项 | 口径 |
| --- | --- |
| 开关值 | `const.json` 的 `payment.enabled`（**当前 = 0**） |
| 关闭时的行为 | **「卖」的一侧一律拒绝**：`products` / `order` → `FEATURE_LOCKED(40300)` |
| `orders`（只读） | **不拒绝**——客诉与对账都要能查「我买过什么」 |
| `mock-pay`（发货） | **不受支付总开关管**，只受自己的开关（`game.commercial.mock-pay-enabled`，默认关）+ 运营令牌 |
| 游戏可玩性 | 关闭期间**游戏完整可玩**：通关/养成/日常/活动都不依赖任何充值内容 |
| 读取口径（三级） | 运行时覆盖 > 启动属性 `game.commercial.enabled` > `const.payment.enabled`（**生产常态走最后一条**） |

> **为什么 mock-pay 不受支付总开关管**：支付总开关关的是**卖**，不是**履约**。
> 开关关掉时已经存在的订单仍然要能发货，否则玩家付了钱拿不到货。

### 1.5 限购 / 首充 / 月卡 / VIP 口径

- **限购**：`limit` = 终身限购次数（按**玩家**计，已支付 + 待支付一起占额度，防止并发下单一口气下很多单）。
  下单时校验、发货时再校验一次。**每日限购本轮不做**（订单表没有 period 列）。
- **首充**：**每账号一次**（按 `account_id`，不是按角色）——一个账号在每个服各有一个角色，
  按角色算等于每开一服白拿一次首充。判定在**下单时**就拒，不是发奖时才拒。
- **月卡**：**按自然月开、按自然月到期；续费 = 下个月再买，不叠加**。`period` = 购买当月 `yyyy-MM`（主键），
  `expire_at` = 当月最后一秒（`days=0`）或 `start_at + days`（滚动）。同一月只能持有一张。
  选「不叠加」是因为叠加会让 `(player_id, period)` 主键失去意义，而「每期一行」天然支持连买三个月。
- **VIP**：**等级只升不降，到期只延长不缩短**。新等级 = `max(当前, 商品 vipLevel)`；
  到期取较晚者；商品 `days=0` → 永久（`expire_at = NULL`）。
- **未成年人限额**：`minor.daily_recharge_limit`（元）当前 = **0 = 按国家规定动态下发**，**本轮不写死任何限额**，
  只在 `createOrder` 里留钩子（限购之后、落单之前）。限额 > 0 时按**账号**当天（PENDING+PAID）金额合计拦截。

---

## 2. 接口与 cmd 号段

### 2.1 商业化（1230~1239）

| cmd | REST | 请求 | 响应（data）要点 | 幂等 | 错误码 |
| --- | --- | --- | --- | --- | --- |
| 1230 | GET `/api/commercial/products` | — | `items[]`（商品 + `limitUsed`/`limitRemaining`/`soldOut` + 奖励预览）、`paymentEnabled`、`configSource` | — | 40300 / 40400 |
| 1231 | POST `/api/commercial/order` | `{rid, productId}` | `orderId, productType, amount, currency, status=PENDING, createdAt` | **rid 必填** | 40001 / 40300 / 40400 / 50000 |
| 1232 | POST `/api/commercial/mock-pay` | `{rid, orderId, playerId?}` | `orderId, status=PAID, rewarded, rewards[], balances, replayed` | **rid 必填** + `rewarded` | 40001 / 40300 / 40302 / 40400 / 50000 |
| 1233 | GET `/api/commercial/orders` | — | `items[]`（订单 + 商品信息，倒序） | — | 40100 |

1234~1239 预留（下一轮：渠道下单 / 渠道回调 / 退款 / 对账）。
常量在 `com.game.wave2.commercial.CommercialDef`（与 `WsCmd.COMMERCIAL_BASE` 同源）。

**模拟发货的权限**：登录态 + `X-Ops-Token`（与 `mail/send` 同一套过渡鉴权，阶段 3 GM 落地后换角色鉴权）。
令牌没配 = 接口完全关闭。

### 2.2 活动框架（1240~1249）

| cmd | REST | 请求 | 响应（data）要点 | 幂等 | 错误码 |
| --- | --- | --- | --- | --- | --- |
| 1240 | GET `/api/activity/list` | — | `items[]`：进行中的活动 + 我的进度（七日含 `currentDay` 与 7 档状态） | — | 40100 |
| 1241 | POST `/api/activity/claim` | `{rid, activityId, target?}` | `activityId, target, rewards[], balances, claimed, replayed` | **rid 必填** + `claimed` 位图 | 40001 / 40400 / 50000 |

1242~1249 预留（下一轮：活动后台注册 / 结算 / 排行 / 兑换）。
常量在 `com.game.wave2.activity.ActivityRegistry`（与 `WsCmd.ACTIVITY_BASE` 同源）。
两个号段都已同步进 `doc/reports/0a-5-cmd-分配表.md`（波 3 段）。

---

## 3. 活动框架骨架说明

### 3.1 两张表撑起所有活动

- `activity_registry` —— **活动实例**（开哪个活动、开多久、参数是什么）；
- `activity_record` —— 玩家在某活动里的进度与领奖状态。

**进度不按活动类型分表**：签到 / 累充 / 兑换 / 七日 的进度形态不同，但「进度 + 是否领过 + 领奖幂等」是共性的；
差异放在 `activity_type + params_json` 里，模板层再按类型解释。

**`claimed` 是「已领奖槽位位图」**（不是单纯 0/1）：单档活动只用第 0 位（值 = 1，与列注释一致）；
七日活动用第 0~6 位（bit N-1 = 第 N 档已领）。位图更新写法是
`UPDATE ... SET claimed = claimed | ? WHERE ... AND (claimed & ?) = 0`——**判重放在 WHERE 里**，靠影响行数判断「是不是我领的」。

### 3.2 活动类型与模板落地情况

| 类型 | 模板 | 本轮状态 |
| --- | --- | --- |
| `SEVEN_DAY` | 七日目标 | **已落地**（吃 `shared-config/seven-day.json`） |
| `ACCUMULATE` | 累充 | 骨架：注册 + 进度可写 + 领奖模板未落地 |
| `EXCHANGE` | 兑换 | 骨架 |
| `SIGNIN` | 签到 | 骨架（波 1 的 `signin.json` 已有独立实现，不复用本框架） |

未落地的模板调用领奖会明确报「活动类型 X 的领奖模板尚未落地」，**不静默成功**。

### 3.3 七日模板口径

| 项 | 口径 |
| --- | --- |
| 开启 | **建号后第 1 天**（`player.created_at` 的自然日，Asia/Shanghai） |
| 解锁 | 第 N 天解锁第 N 档（7 档） |
| **过期不补** | 第 N 档**只在第 N 天可领**；过了那天没领 → **永久不再补发** |
| 进度 | **现查，不落库**：`cond` 复用 `TaskDef.CONDS`，走 `TaskService.progress`（与主线任务 / 每日任务同一套查询） |
| 条件不认识 | **炸出来**（`CONFIG_VERSION_MISMATCH`），不静默当 0 |
| 领奖 | 位图置位 + `settle` 发 `dropId`（reason `ACTIVITY`） |

**「过期不补」怎么落地**：领奖请求带 `target`（第几档）——
`target > 当前第几天` → 尚未解锁；`target < 当前第几天` → 已过期不再补发；`target == 当前第几天` → 正常领。

**列表要能回答客户端的三件事**：当前第几天、每档还差多少（`progress`/`goal`）、哪一档现在能领（`claimable`）。
另外每档还带 `unlocked` / `claimed` / `expired` / `completed`——客户端红点按 `claimable` 算，
过期未领的档位置灰。

### 3.4 活动实例的开关

`state`：0=未开始 1=进行中 2=已结束。注册时按时间窗**自动**算 state；运营可用 `setState` 手动开 / 关。
列表只回 state=1 的活动。

---

## 4. 实测结果

```
cd E:\youxiworkspace\game-2a-wave3\serve
mvn -B test -pl game-server -am '-Dtest=CommercialIntegrationTest,ActivityFrameworkIntegrationTest' '-Dsurefire.failIfNoSpecifiedTests=false'

[INFO] Tests run: 9,  Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.ActivityFrameworkIntegrationTest
[INFO] Tests run: 10, Failures: 0, Errors: 0, Skipped: 0 -- in com.game.biz.CommercialIntegrationTest
[INFO] Tests run: 19, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

真库（本机 MySQL `sanguo`），不是 mock。

### 4.1 商业化用例（10 条）

| # | 用例 | 断言要点 |
| --- | --- | --- |
| 1 | **支付开关关闭时下单被拒**（负向） | `FEATURE_LOCKED`；**订单表一行没落**；商品列表同样被拒 |
| 2 | 支付总开关关掉后已存在的订单仍能发货 | 订单变 PAID（关的是「卖」，不是「履约」） |
| 3 | 开关打开后下单成功 | 订单落库 PENDING、`rewarded=0`、金额单位是分 |
| 4 | 同 rid 重放下单 | 同一个 `orderId`、只落一个订单 |
| 5 | 模拟发货 | 订单 PAID、**银两 +5000 / 元宝 +50 到账**（drop 9911）、`rewarded=1` |
| 6 | **重复发货不重复发奖**（负向） | `replayed=true`、余额不变 |
| 7 | 同 rid 重放发货 | 同一份结果、余额只涨一次 |
| 8 | **首充限购**（负向） | 第二次下单被拒（BIZ_ERROR，提示含「首充」）、没落单 |
| 9 | 月卡 | 发货后落 `monthly_card`；本月再买被拒 |
| 10 | VIP | 发货后落 `player_vip`，等级与到期都在 |

### 4.2 活动框架用例（9 条）

| # | 用例 | 断言要点 |
| --- | --- | --- |
| 1 | 注册一个七日活动 | 列表里能看到、`currentDay=1`、7 档都在 |
| 2 | 进度是现查的 | 条件达成后 `progress=3`、`claimable=true`（不是落库的旧值） |
| 3 | 七日不接受累加（负向） | BIZ_ERROR，提示含「现查」 |
| 4 | 第 1 天目标可领 | 奖励到账（银两 +5000 / 元宝 +50）、位图 = 1 |
| 5 | **同 rid 领两次只发一份** | 余额只涨一次 |
| 6 | **换 rid 再领一次也不发第二份** | `replayed=true`、余额不变 |
| 7 | **过期不补**（第 3 天领第 1 档） | BIZ_ERROR，提示含「过期」；列表标 `expired=true` |
| 8 | **第 8 天不能再领** | BIZ_ERROR（已结束/过期）；`currentDay=8` |
| 9 | 未解锁的档位不能领（第 1 天领第 3 档） | BIZ_ERROR，提示含「尚未解锁」 |

> **测试怎么造时间**：直接改 `player.created_at`（测试专用手段，不碰业务表）。
> **测试怎么开支付开关**：默认态就是关的（`const.payment.enabled=0`，**不需要任何覆盖**）；
> 「开关打开」的用例用 `CommercialService#setPaymentEnabledOverride(true)` 运行时翻开关，`@AfterEach` 撤销。
> 模拟发货开关用 `@SpringBootTest(properties=...)` 打开（默认关，生产另需 `X-Ops-Token`）。

> **环境提示（不是本轮的问题）**：并行 worker 同时跑 maven 会互相踩共享 `target/` 目录，
> 表现为「别的包的 class 找不到 / `WsProperties` 注入失败」这类瞬时错误——重跑一次即可（本轮实测遇到 2 次，重跑后全绿）。

---

## 5. 给内容线的诉求

### 5.1 出 `shared-config/commercial.json`（最急）

服务端现在用的是 **jar 内 provisional 兜底**（`serve/game-server/src/main/resources/wave3/commercial.json`），
**数值全是占位**（`nameTerm` 全 0，dropId 指向已有掉落）。请出一份权威表，形状照契约 §1.2：

```json
{"table":"commercial",
 "rows":[
   {"id":1,"type":"FIRST_RECHARGE","nameTerm":0,"price":600,"currency":"CNY","dropId":9911,"limit":1,"vipLevel":0,"days":0},
   {"id":2,"type":"RECHARGE","nameTerm":0,"price":3000,"currency":"CNY","dropId":9913,"limit":0,"vipLevel":0,"days":0}
 ]}
```

需要的决定与数值：

| # | 诉求 | 说明 |
| --- | --- | --- |
| 1 | **充值档位** | 档位、价格（分）、每档的 `dropId`。至少要有「充值得钻石（元宝）」这一条 |
| 2 | **首充规则** | 首充商品的 `price` / `dropId` / `limit`；以及**「首充是否按账号一次」**（当前实现按账号一次，待拍板） |
| 3 | **月卡** | `price`、`days`（0 = 按自然月）、奖励 `dropId`；以及**是否要支持「购买下个月」「叠加天数」**（当前是每自然月一张、不叠加） |
| 4 | **VIP** | 等级档位、每档 `price` / `days` / `vipLevel`、每档权益 `dropId` |
| 5 | **礼包** | 限时礼包的 `price` / `dropId` / `limit`；礼包是否需要「限购次数」 |
| 6 | **词条** | 所有 `nameTerm` 都要有真实词条（当前是 0 = 无文案，客户端会显示空白） |
| 7 | **限购** | 每个商品的 `limit`（终身限购次数）；要不要「每日限购」（本轮不支持，需要加列） |

### 5.2 其它

- **drop.json** 需要新增商业化专用掉落（充值得钻石、首充双倍、月卡每日领取等）——现在的 provisional 借用了签到/七日的掉落（9901~9907、9911~9917），**不是商业化数值**。
- **VIP 权益表**：VIP 权益（每日钻石、经验加成、体力上限……）本轮**没有**落表——`player_vip` 只有等级与到期。
  权益要落到玩法侧（背包上限 / 经验加成）需要单独一张表或 `params_json`，下轮再定。
- **未成年人限额**：`minor.daily_recharge_limit` 现在是 0（按国家规定动态下发）。**实际限额请不要由开发写死**，
  等国家防沉迷系统按账号下发；钩子已经留在 `createOrder` 里。

---

## 6. 给 Claude 的诉求（客户端要什么接口）

### 6.1 商业化入口

| 需要显示的 | 现有接口能不能给 | 备注 |
| --- | --- | --- |
| 充值入口是否可点 | **能**：1230 `products` 返回 `40300` 时把入口藏掉 | 关闭期间不要显示入口（不是显示一个「未开放」按钮） |
| 商品列表 / 价格 / 奖励预览 | **能**：1230 的 `items[]`（含 `price`/`currency`/`rewards[]`/`limitRemaining`/`soldOut`） | `price` 单位是**分**，展示时自己除 100 |
| 「已买满」 | **能**：`soldOut=true` / `limitRemaining=0` | |
| 剩余充值额度（未成年人） | **不能**：本轮没有这个接口 | 限额实际值要等国家下发；现在服务端也拿不到 |
| 我的订单 / 充值记录 | **能**：1233 `orders` | 支付关闭时也能查 |

### 6.2 VIP 权益

| 需要显示的 | 现有接口能不能给 | 备注 |
| --- | --- | --- |
| 「我是什么 VIP / 还差多少 / 到期时间」 | **不能**：本轮**没有 VIP 查询接口** | 需要新增一个 `GET /api/commercial/vip`（回等级、到期、权益列表、下一档还差多少）——**下轮补** |
| 「VIP 权益有哪些」 | **不能**：权益表没落 | 需要内容线先出 VIP 权益表 |

### 6.3 活动红点

| 需要显示的 | 现有接口能不能给 | 备注 |
| --- | --- | --- |
| 「有哪些活动在开」 | **能**：1240 `items[]` | 只回 `state=1` 的 |
| 「七日今天第几天 / 每档还差多少」 | **能**：1240 里 `currentDay` + `targets[].progress/goal` | 进度是**现查**的，条件达成后刷新接口就是新值 |
| **活动红点**（有能领的） | **能**：1240 里 `targets[].claimable` | 红点 = **存在 claimable=true 的档位**；已经领过的（`claimed=true`）不算 |
| 「过期未领的档位」 | **能**：1240 里 `targets[].expired` | 置灰 / 显示「已过期，不再补发」 |
| 「还差多少经验」 | **能（间接）**：七日第 3 档 `LORD_LEVEL` / 第 6 档 `POWER` 的 `progress` 与 `goal` 已经在回包里 | 直接用 `progress/goal`，不必客户端自己算 |
| 领奖 | **能**：1241 `{rid, activityId, target}` | `target` = 第几档；不传 = 领当前那一档 |

### 6.4 客户端注意

- **rid 必须带**：1231 / 1232 / 1241 都要 `rid`（客户端生成 UUID v4），否则 40001。
- **mock-pay 不要做进客户端**：它是管理端接口（要 `X-Ops-Token`），客户端只该出现 1230/1231/1233。
- **七日每天只能领当天那一档**：客户端不要做「一键全领」。

---

## 7. 边界与遗留

**本轮明确不做**：

- 支付通道接入（SDK 等企业主体）；渠道回调的接口形状已冻结在契约 §1.11（1234 / 1235），下一轮直接照着实现。
- 商城 / 商店 UI、充值页面（客户端）。
- 成长基金、周卡、限时礼包的具体数值（表结构上都能用 `product_type` 表达）。
- 活动后台（注册 / 配置 / 结算的页面与鉴权）；本轮只有服务端 `ActivityRegistry.register/setState`。
- 累充 / 兑换 / 签到三个模板的领奖逻辑（骨架已就位，调用会明确报「模板未落地」）。
- **每日限购**（订单表没有 period 列）。

**已知遗留 / 需要下一轮处理**：

| # | 遗留 | 影响 | 建议 |
| --- | --- | --- | --- |
| 1 | **VIP 权益没落表**，也没有 VIP 查询接口 | 客户端显示不了「VIP 权益 / 还差多少」 | 下一轮加 `GET /api/commercial/vip` + 权益表 |
| 2 | **VIP 到期不自动降级**（没有定时任务把过期的 `player_vip` 降回 0） | 读侧**必须**自己看 `expire_at` 判断 VIP 是否有效 | 下一轮加定时任务，或统一在读接口里判定 |
| 3 | `PENDING` 订单**没有自动取消**任务 | 超时未支付的订单一直挂着 | 下一轮加定时任务（合同到期即 `CANCELLED`） |
| 4 | 商品表仍是 **jar 内 provisional** | 数值是占位的 | 内容线出表后自动切换（见 §5.1） |
| 5 | 活动实例**没有后台** | 活动只能靠服务端代码注册 | 下一轮出后台接口 + 鉴权 |
| 6 | 未成年人限额**只留钩子**，实际值靠国家下发 | 现在不拦截未成年人充值 | 等防沉迷系统下发 |
| 7 | `commercial_order` 无外键约束到 `player`（V20 原样） | 删号会留孤儿订单 | 与迁移作者确认是否要补（**我没改迁移文件**） |
| 8 | 模拟发货用 `game.ops-token` 过渡鉴权 | **只认令牌、不认角色**：拿到令牌的登录用户就能发货 | 阶段 3 GM 落地后换角色鉴权 |
| 9 | `claimed` 位图口径对客户端不透明 | 客户端只需要 `claimed`（bool），不需要知道位图 | 无需处理，但改协议前要记得 §2.2 的口径 |

---

## 8. 文件清单

**新建**

| 文件 | 内容 |
| --- | --- |
| `doc/contracts/wave3-commercialization.md` | 契约（商品模型 / 状态机 / 幂等 / 开关 / 限购 / 接口 / 活动框架） |
| `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialDef.java` | 商品配置 record + 类型/状态/cmd 常量 |
| `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialConfig.java` | 商品表两层读取（shared-config → jar 内 provisional） |
| `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialService.java` | 商品列表 / 下单 / 模拟发货 / 我的订单 + 开关 + 限购 + 限额钩子 |
| `serve/game-server/src/main/java/com/game/wave2/commercial/CommercialController.java` | 1230~1233 的 REST 入口 |
| `serve/game-server/src/main/java/com/game/wave2/activity/ActivityRegistry.java` | 活动实例注册与查询 + 类型/状态/cmd 常量 |
| `serve/game-server/src/main/java/com/game/wave2/activity/ActivityService.java` | 列表 / 进度 / 领奖（rid 幂等 + 位图幂等） |
| `serve/game-server/src/main/java/com/game/wave2/activity/SevenDayActivity.java` | 七日模板（现查进度 / 过期不补 / 位图领奖） |
| `serve/game-server/src/main/java/com/game/wave2/activity/ActivityController.java` | 1240 / 1241 的 REST 入口 |
| `serve/game-server/src/main/resources/wave3/commercial.json` | jar 内 provisional 商品表（内容线出表后让位） |
| `serve/game-server/src/test/java/com/game/biz/CommercialIntegrationTest.java` | 商业化集成测试（10 条，含 4 条负向） |
| `serve/game-server/src/test/java/com/game/biz/ActivityFrameworkIntegrationTest.java` | 活动框架集成测试（9 条，含 3 条负向） |
| `doc/reports/2a-wave3-4-商业化与活动框架.md` | 本报告 |

**修改**

| 文件 | 改动 |
| --- | --- |
| `serve/game-server/src/main/java/com/game/ws/WsCmd.java` | **+7 行**：`COMMERCIAL_BASE = 1230`、`ACTIVITY_BASE = 1240`（只加号段，不改既有常量） |
| `doc/reports/0a-5-cmd-分配表.md` | **+39 行**：波 3 号段（1230~1239 / 1240~1249 + 预留说明） |

**没有动**（别的 worker 的地盘 / 内容线的表）：`app/**`、`lab/**`、`shared-config/**`、`serve/config-loader/**`、
`serve/sim-core/**`、`wave1/**`、`wave2/rank/**`、`wave2/mail/**`、`db/migration/**`（V20~V22 原样）、`protocol/**`。
没有 `git add` / `commit` / `push`。
