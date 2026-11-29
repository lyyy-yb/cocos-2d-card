# 波 3 契约：商业化（commercialization）+ 活动框架（activity）

- 日期：2026-11-29
- 起草：MiniMax（2a 线）｜分支 `2a-wave3`
- 状态：**待三方评审**（Claude 看协议与客户端可实现性，WorkBuddy 看配置表与数值口径）
- 依据：`docs/阶段1收尾与阶段2整体计划.md` v1.5 §4 波 3（商业化 + 内容扩容）

> 这份是**契约**：先冻结商品模型、订单状态机、幂等口径、支付开关与活动框架的表与接口，再写实现。
> 波 1 的教训是「两线并行各写一套 schema，合并才发现字段对不上」；波 3 继续先出契约。
>
> **本轮只到「下单 + 模拟发货（管理端）」**：不接任何支付通道（SDK 等企业主体，见计划书 §2.6 E6）。
> 渠道回调的接口形状在 §1.10 写清，下一轮直接照着实现。

---

## 0. 本轮交付的定位

波 3 有两件**前置**，本轮只做这两件：

| # | 前置 | 本轮做到哪 | cmd 号段 |
| --- | --- | --- | --- |
| 1 | 商业化 schema 先行 | 商品模型 + 订单流水 + 下单 + 模拟发货 + 幂等 + 支付开关（**默认关**） | 1230~1239 |
| 2 | 活动框架骨架 | 活动实例注册表 + 通用进度/领奖 + **七日模板**落地 | 1240~1249 |

**不做**：支付通道接入、渠道回调、充值页面、商城 UI、成长基金、周卡、限时礼包的具体数值。

---

## 1. 商业化（commercialization）

### 1.1 商品模型

一个商品 = `commercial.json` 的一行。**商品类型用字符串枚举**（与 `formation.type` 同款口径：将来加类型不改表）。

| `product_type` | 是什么 | 本轮是否可下单 |
| --- | --- | --- |
| `RECHARGE` | 充值档位（6/30/98 元……） | 是 |
| `FIRST_RECHARGE` | 首充（首笔充值特惠） | 是 |
| `MONTH_CARD` | 月卡（按自然月开、按自然月到期） | 是 |
| `GIFT_PACK` | 礼包（限时/特惠包） | 是 |
| `VIP` | VIP（等级 + 到期） | 是 |

每个商品的字段：

| 字段 | 类型 | 含义 | 口径 |
| --- | --- | --- | --- |
| `id` | int | 商品 id | 全表唯一，订单里落这个值 |
| `type` | string | 商品类型 | 上表五个之一 |
| `nameTerm` | int | 商品名字条 id | 只给词条 id，**表里不许出现字面文案**（铁律 8） |
| `price` | long | 支付金额 | **单位：分**（600 = 6 元）。整数分，不出现小数 |
| `currency` | string | 币种 | 本轮只 `CNY` |
| `dropId` | int | 奖励 | **走 dropId**，见 §1.2 |
| `limit` | int | 限购次数 | 该商品对**同一玩家**的终身限购次数；`0` = 不限 |
| `vipLevel` | int | VIP 等级 | 仅 `VIP` 类使用；其余填 0 |
| `days` | int | 有效期天数 | `MONTH_CARD`/`VIP` 使用；`0` = 按自然月 / 永久（见 §1.8） |

**`rewards` 选型：走 `dropId`，不直接写 items。** 理由三条：

1. 与副本 / 塔 / 邮件附件**同一套**掉落表（`drop.json`），数值只有一份真相；
2. `drop.json` 已经有配置校验器（掉落 id 必须存在、道具 key 必须合法），直接写 items 就要再写一套校验；
3. 内容线已经在维护 `drop.json`，再开一种「商品内联奖励」格式等于多一种要同步的格式。

**代价**：奖励不能按商品单独配概率/多档——MVP 不需要，将来要时给 `DropDef` 加权重即可，不动商品表。

### 1.2 配置表形状（`shared-config/commercial.json`）

**这张表归内容线，本轮还没有**。服务端因此带一层 **jar 内 provisional 兜底**：

```
shared-config/commercial.json      ← 内容线的权威表（权威口径，优先读）
  ↓ 读不到时回落
classpath:wave3/commercial.json     ← jar 内 provisional（形状逐字段一致，内容是占位数值）
```

两层读取口径与波 1 的 `Wave1Config` 一致（`wave1/**`，本轮只读不改）：

- 优先读 `game.config-dir` 目录下的 `commercial.json`；
- 读不到就读 classpath 的 `wave3/commercial.json`；
- **两份都读不到 → 启动即报错**（构造器里就加载，不懒加载）。宁可起不来，也不能带着空商品表开打。

表形状（与 `arena.json` / `daily-task.json` 同款：扁平行在 `rows` 里）：

```json
{"table":"commercial",
 "note":"商业化商品表。price 单位分；dropId 引用 drop.json；limit=0 表示不限购。",
 "rows":[
   {"id":1,"type":"FIRST_RECHARGE","nameTerm":0,"price":600,"currency":"CNY","dropId":9911,"limit":1,"vipLevel":0,"days":0},
   {"id":2,"type":"RECHARGE","nameTerm":0,"price":3000,"currency":"CNY","dropId":9913,"limit":0,"vipLevel":0,"days":0},
   {"id":3,"type":"MONTH_CARD","nameTerm":0,"price":3000,"currency":"CNY","dropId":9913,"limit":0,"vipLevel":0,"days":0},
   {"id":4,"type":"VIP","nameTerm":0,"price":9800,"currency":"CNY","dropId":9916,"limit":0,"vipLevel":1,"days":30}
 ]}
```

> provisional 表里 `nameTerm` 全是 `0`：**词条归内容线**，服务端不编词条 id（编出来的 id 在 `term.json` 里不存在，
> 客户端查不到就是一片空白，比留 0 更容易被误当成"有文案"）。内容线出表时补上真实词条 id 即可。

### 1.3 数据表（服务端新增，迁移 V20 已写好，本轮不改）

```sql
commercial_order  -- 每一笔下单/发货的流水
  order_id     VARCHAR(64)  PK    -- 幂等键，也是回调对账的键
  player_id / server_id / account_id
  product_id / product_type
  amount       BIGINT       -- 支付金额（分）
  currency     VARCHAR(8)
  status       VARCHAR(16)  -- PENDING / PAID / CANCELLED / FAILED
  rewarded     TINYINT      -- 1 = 奖励已发放（防重复发货）
  created_at / paid_at

player_vip      -- 玩家当前 VIP 等级与到期
  player_id PK, server_id, vip_level, expire_at(NULL=永久)

monthly_card    -- 月卡持有记录
  (player_id, period) PK, server_id, period(yyyy-MM), start_at, expire_at, source
```

**首充与礼包不另建表**：它们是 `product_type`（`FIRST_RECHARGE` / `GIFT_PACK`）的商品，
靠 `commercial_order` 的 `product_type + status` 就能查出来。
再单独建表就会出现「订单表说买了、记录表说没买」的分叉。

### 1.4 订单状态机

```
                 ┌──────────────► CANCELLED（终态）
                 │
PENDING ─────────┼──────────────► FAILED（终态）
  │              │
  └──────────────┴──────────────► PAID ──(rewarded 0→1)──► PAID + rewarded=1
```

| 状态 | 含义 | 合法迁出 | 可否重试 |
| --- | --- | --- | --- |
| `PENDING` | 已下单，未支付 | → `PAID` / `CANCELLED` / `FAILED` | **可**：同一 `order_id` 可再次发起支付（渠道回调重投） |
| `PAID` | 已支付 | → 无（`rewarded` 标志位推进，不是新状态） | **可**：`rewarded=0` 时允许补发奖 |
| `CANCELLED` | 已取消（超时未支付 / 运营取消） | 无 | 否（要再买就下新单） |
| `FAILED` | 支付失败（渠道失败） | 无 | **可**：失败是终态，但玩家可以**下新单** |

**失败可重试的条件**（三条，逐条对应三种失败）：

1. **支付失败（`FAILED`）**：订单本身不再动，玩家**重新下单**（新 `order_id`）。同一订单不重试——
   渠道语义上「失败」是这次支付尝试的结论，重试是新的支付尝试。
2. **支付成功但发奖失败（`PAID` 且 `rewarded=0`）**：**同一个 `order_id` 可以重试发货**。
   这是本轮 `mockPay` 存在的核心理由，也是下一轮渠道回调「已支付未发货」的补偿路径。
3. **订单挂在 `PENDING`（超时未支付）**：走 `CANCELLED`，玩家重新下单。

### 1.5 幂等（三层，缺一不可）

| 层 | 键 | 挡的是 | 落点 |
| --- | --- | --- | --- |
| **请求层** | `(player_id, rid)` | 客户端弱网重发同一个请求 | `IdempotentService`（端点标签 `commercial.order` / `commercial.mock-pay` / `activity.claim`） |
| **业务层：下单** | `order_id` | 同一笔订单被重复创建 | `commercial_order` 主键。同一 `rid` 重放返回**同一份**下单结果 |
| **业务层：发奖** | `order_id + rewarded` | 同一笔订单重复发货 | `UPDATE ... SET rewarded=1 WHERE order_id=? AND rewarded=0` 的**影响行数** |

**回调幂等（下一轮）**：同一 `order_id` 重复回调**只发一次奖**——靠的就是 `rewarded` 标志位，
不是靠「先查再改」（那两步之间会被并发插进来）。本轮 `mockPay` 与渠道回调走**同一条代码路径**，
所以回调幂等在下一轮接上时不需要另写一套。

**换 rid 再来一次**（例：客户端重试时换了 rid）：业务层挡住第二份发奖，**回放同一份业务结果**
（`replayed=true`），余额给当前值——订单表没有存当时的余额快照，还原不出原值，这里写死，别在别处假设它是原值。

### 1.6 支付开关（默认关）

| 项 | 口径 |
| --- | --- |
| 开关值 | `const.json` 的 `payment.enabled`（当前 = **0**，关闭） |
| 关闭时的行为 | **「卖」的一侧一律拒绝**：`products` / `order` → `FEATURE_LOCKED(40300)` |
| `orders`（我的订单） | **不拒绝**。它是只读的「我买过什么」，关着的时候也要能查（客诉与对账都要） |
| `mock-pay`（发货） | **不受支付总开关管**，只受自己的开关管（`game.commercial.mock-pay-enabled`，默认关）+ 运营令牌。理由：支付总开关关的是**卖**，不是**履约**——开关关掉时已经存在的订单仍然要能发货，否则玩家付了钱拿不到货 |
| **游戏可玩性** | 关闭期间**游戏必须完整可玩**：通关、养成、日常、活动**不依赖任何充值内容**。充值只提供「更快的成长」，不提供「才能过的关」 |
| 打开的时点 | 版号 + 支付资质到位后改 `const.json` 的 `payment.enabled=1`，并另接渠道 |

**读取口径（三级，运维 > 启动属性 > 配置表）**：

1. 运行时覆盖（运维热切 / 测试用，`CommercialService#setPaymentEnabledOverride`）；
2. 启动属性 `game.commercial.enabled`（留空 = 不覆盖）；
3. `const.payment.enabled`（**生产常态走这一条**，当前 0 = 关闭）。

> 之所以留覆盖口，是因为 `const.json` 是内容线的表、启动期加载后不可变——
> 「线上临时开一次」不能靠改配置文件 + 重启来表达。但**默认读 const**，覆盖口不配置就等于没有。

**模拟发货另有独立开关**（默认关）：`game.commercial.mock-pay-enabled=false`，
外加 `game.ops-token` 运营令牌（与 `mail/send` 同一套过渡鉴权，阶段 3 GM 落地后换成角色鉴权）。

### 1.7 未成年人限额（钩子位置）

| 项 | 口径 |
| --- | --- |
| 配置 | `minor.daily_recharge_limit`（单位：**元**），当前 = **0** |
| 0 的含义 | **按国家规定动态下发**——本轮**不写死任何限额** |
| 钩子位置 | `CommercialService#createOrder` 里，**校验限购之后、落订单之前** |
| 判定 | 账号 `account.birth_ym` 推年龄；未成年（< 18 岁）才受限额约束 |
| 统计口径 | 该**账号**当天（Asia/Shanghai 自然日）的订单金额合计（`PENDING` + `PAID`），单位分 |
| 限额 > 0 时 | 超限直接拒（`BIZ_ERROR`），错误信息带「当前 / 限额」 |
| 限额 = 0 时 | **不拦截**，钩子留位；等防沉迷系统按国家规定下发实际限额后启用 |

> 限额**按账号**而不是按角色：国家规定的未成年人限额是账号维度的（实名信息挂在 `account` 上）。

### 1.8 月卡 / VIP 的生效与到期

**月卡：按自然月开、按自然月到期；续费 = 下一个月再买，不叠加。**

| 项 | 口径 |
| --- | --- |
| `period` | 购买当月 `yyyy-MM`（Asia/Shanghai），主键 `(player_id, period)` |
| `start_at` | 购买时刻 |
| `expire_at` | `days=0`：**当月最后一秒**；`days>0`：`start_at + days` 天（滚动） |
| 同月重复买 | **拒绝**（主键冲突即「本月月卡已生效」） |
| 续费 | 跨月再买 → 自然产生新的一行（新的 period）。**不叠加天数**、不覆盖历史行 |
| `source` | `MONTH_CARD`（首充赠 / 活动赠由后续模板写别的值） |

> 选「不叠加」而不是「叠加」：叠加会让 `(player_id, period)` 主键失去意义（一行放不下两个月的时长），
> 而「每期一行」天然支持「连买三个月 = 三行、逐月到期」。

**VIP：等级只升不降，到期只延长不缩短。**

| 项 | 口径 |
| --- | --- |
| 等级 | 新等级 = `max(当前等级, 商品 vipLevel)`（买低等级 VIP **不降级**已有的高等级） |
| 到期 | `expire_at` = **较晚者**；商品 `days=0` → 永久（`NULL`，永久最大） |
| 生效 | 立即生效（发货即写 `player_vip`） |
| 降级 | 本轮**没有**到期降级任务（`expire_at` 过期后由读侧判定「非 VIP」，见遗留 §4） |

### 1.9 首充口径

**每账号一次（按 `account_id`，不是按 `player_id`）。**

- 理由：一个账号在每个服各有一个角色（`player.uk_account_server`）。首充是**账号级福利**，
  按角色算就等于「每开一服白拿一次首充」，福利被稀释；
- 判定：`SELECT COUNT(*) FROM commercial_order WHERE account_id=? AND product_type='FIRST_RECHARGE' AND status='PAID'`；
- 拦在哪：**下单时**就拒（不是发奖时才拒）——否则玩家会看到「下单成功、支付失败」这种更难受的反馈；
- 首充的奖励就是它自己的 `dropId`（首充特惠内容由内容线配），**不发双份**；
- 「首充赠月卡」这类组合：本轮**不支持**（月卡的 `source` 列已留好，但组合发放需要内容线把月卡也做成商品）。

### 1.10 接口与 cmd 号段（1230~1239）

| cmd | REST | 请求 | 响应（data） | 幂等 | 错误码 |
| --- | --- | --- | --- | --- | --- |
| 1230 | `GET /api/commercial/products` | — | `items[]`（商品 + 限购余量 + 奖励预览）、`paymentEnabled` | — | 40300 / 40400 |
| 1231 | `POST /api/commercial/order` | `{rid, productId}` | `orderId, productId, productType, amount, currency, status=PENDING, createdAt` | **rid 必填**；同 rid 重放同一份结果 | 40001 / 40300 / 40400 / 50000 |
| 1232 | `POST /api/commercial/mock-pay` | `{rid, orderId, playerId?}` | `orderId, status=PAID, rewarded=true, rewards[], balances, replayed` | **rid 必填**；业务层 `rewarded` 挡重复发奖 | 40001 / 40300（自己的开关关） / 40302 / 40400 / 50000 |
| 1233 | `GET /api/commercial/orders` | — | `items[]`（订单 + 商品信息，倒序） | — | 40100 |

**1234~1239 预留**（下一轮：渠道下单、渠道回调、退款、对账）。

### 1.11 不接支付通道：下一轮渠道回调的接口形状（先冻结）

下一轮接渠道时，**只加接口、不改表**（表已经够用）：

| cmd | REST | 请求 | 说明 |
| --- | --- | --- | --- |
| 1234 | `POST /api/commercial/channel/prepay` | `{rid, orderId}` | 向渠道下单，返回渠道支付参数（`prepayId` / 签名串） |
| 1235 | `POST /api/commercial/channel/callback` | 渠道原始报文 | **验签 → 按 `order_id` 幂等发货**。同一 `order_id` 重复回调只发一次奖（`rewarded` 标志位） |

约束（下一轮也要守）：

- 回调**不认客户端的 rid**，幂等键是 `order_id`（渠道不会带 rid）；
- 回调发奖走**同一条** `PAID → rewarded=1 → settle` 路径（`mockPay` 就是它的替身）；
- 回调的 `order_id` 必须存在且 `status=PENDING`，否则拒绝并落一条异常流水（不能静默丢单）。

### 1.12 错误码

复用既有 `ErrorCode`，本轮**不新增**：

| 码 | 何时用 |
| --- | --- |
| `40300 FEATURE_LOCKED` | 支付开关关闭 / 模拟发货开关关闭 |
| `40302 FORBIDDEN` | 运营令牌不对（mock-pay） |
| `40400 NOT_FOUND` | 商品不存在 / 订单不存在 |
| `40001 PARAM_INVALID` | 缺 rid、参数非法 |
| `50000 BIZ_ERROR` | 限购超限、首充已买过、月卡本月已生效、未成年人限额超限、目标未完成 |
| `50010 CONFIG_VERSION_MISMATCH` | 商品没配奖励（`dropId` 解不出东西） |

---

## 2. 活动框架（activity）

### 2.1 活动模型

**活动实例 = `activity_registry` 的一行**。同类型多期时 `activity_id` 带期号（如 `SEVEN_DAY_202611`）。

| `activity_type` | 模板 | 本轮状态 |
| --- | --- | --- |
| `SEVEN_DAY` | 七日目标（新手引导） | **已落地**（吃 `shared-config/seven-day.json`） |
| `ACCUMULATE` | 累充（累计充值/消费达档） | 骨架（注册 + 进度可写，领奖模板未落地） |
| `EXCHANGE` | 兑换（积分/代币换物品） | 骨架 |
| `SIGNIN` | 签到 | 骨架（波 1 的 `signin.json` 已有独立实现，不复用本框架） |

### 2.2 数据表（迁移 V21 已写好，本轮不改）

```sql
activity_registry  -- 活动实例
  (activity_id, server_id) PK, activity_type, config_id
  start_at, end_at, state(0未开始/1进行中/2已结束), params_json

activity_record    -- 玩家在某活动里的进度与领奖状态
  (player_id, activity_id) PK, server_id, progress, claimed
```

**为什么进度不按活动类型分表**：签到 / 累充 / 兑换 / 七日的进度形态不同，
但「进度 + 是否领过 + 领奖幂等」这三件事是共性的；差异放在 `activity_type + params_json` 里，模板层再按类型解释。

**`claimed` 是「已领奖槽位位图」**（不是单纯的 0/1）：

- 单档活动（累充 / 兑换 / 签到）只用**第 0 位**（值 = 1），与列注释「1=已领奖」一致；
- 七日活动用**第 0~6 位**（bit N-1 = 第 N 档已领），这样「换了 rid 再领一次已领过的档位」能靠位图判断并回放同一份结果；
- 位图的更新写法是 `UPDATE ... SET claimed = claimed | ? WHERE ... AND (claimed & ?) = 0`——
  **判重放在 WHERE 里**，靠影响行数判断「是不是我领的」，不做「先查再改」。

### 2.3 七日模板口径（`SEVEN_DAY`）

配置：`shared-config/seven-day.json`（内容线权威表，7 行：`day` / `nameTerm` / `descTerm` / `cond` / `target` / `goal` / `dropId`）。

| 项 | 口径 |
| --- | --- |
| 开启时机 | **建号后第 1 天**（以 `player.created_at` 的自然日为准，Asia/Shanghai） |
| 每日解锁 | 第 N 天解锁第 N 档目标（N = 1..7） |
| **过期不补** | 第 N 档**只在第 N 天可领**；过了那天没领 → **永久不再补发** |
| 进度 | **现查**，不落库：`cond` 复用 `TaskDef.CONDS` 口径，走 `TaskService.progress`（与主线任务 / 每日任务同一套查询）。**不另写一套进度计算** |
| 领奖 | `claimed` 位图置位（bit N-1）+ `settle` 发 `dropId` |
| 活动实例 | 一个活动实例覆盖 7 天（`activity_registry` 一行）；7 档是它的 7 个槽位 |

**「过期不补」的落地方式**：领奖请求带 `target`（第几档）。

- `target > 当前第几天` → 「尚未解锁」
- `target < 当前第几天` → 「已过期，不再补发」
- `target == 当前第几天` → 正常领

**进度的来源**（复用，不重写）：

| `cond` | 进度含义 | 来源 |
| --- | --- | --- |
| `LINEUP_SIZE` | 主线阵容上阵人数 | `TaskService.progress` |
| `CLEAR_STAGE` | 指定关卡通没通（target=关卡 id）/ 任意关卡通了几次（target=0） | 同上 |
| `LORD_LEVEL` | 君主等级 | 同上 |
| `GACHA_DRAWS` | 累计抽卡次数 | 同上 |
| `POWER` | 当前战力 | 同上 |
| `SWEEP` / `IDLE_CLAIM` | 扫荡 / 挂机领取次数 | 同上 |

条件不认识时**炸出来**（`CONFIG_VERSION_MISMATCH`），不静默当 0——
静默 0 的表现是「这条目标永远完不成」，上线后极难定位。

### 2.4 接口与 cmd 号段（1240~1249）

| cmd | REST | 请求 | 响应（data） | 幂等 | 错误码 |
| --- | --- | --- | --- | --- | --- |
| 1240 | `GET /api/activity/list` | — | `items[]`（进行中的活动 + 我的进度 + 七日 7 档状态） | — | 40100 |
| 1241 | `POST /api/activity/claim` | `{rid, activityId, target?}` | `activityId, target, rewards[], balances, claimed=true, replayed` | **rid 必填**；业务层 `claimed` 位图挡重复领取 | 40001 / 40400 / 50000 |

**1242~1249 预留**（下一轮：活动后台注册 / 结算 / 排行 / 兑换）。

- `target`：七日活动是第几档（1..7）；其它活动忽略（默认 1）。
- **列表接口要能回答客户端的三件事**：当前第几天、每档还差多少（`progress` / `goal`）、哪一档现在能领（`claimable`）。

### 2.5 活动进度与领奖的幂等

| 层 | 键 | 落点 |
| --- | --- | --- |
| 请求层 | `(player_id, rid)`（标签 `activity.claim`） | `IdempotentService` |
| 业务层 | `activity_record.claimed` 位图 | `UPDATE ... WHERE (claimed & ?) = 0` 的影响行数 |

**换 rid 再领一次已领过的档位**：回放同一份业务结果（`replayed=true`），**绝不二次发奖**。

### 2.6 活动实例的开关（`state`）

| state | 含义 | 何时置 |
| --- | --- | --- |
| 0 | 未开始 | `now < start_at` |
| 1 | 进行中 | `start_at <= now < end_at` |
| 2 | 已结束 | `now >= end_at`，或运营手动关闭 |

注册（`register`）时按时间窗**自动**算 state；运营可用 `setState` 手动开 / 关 / 结束。
**列表只回 state=1 的活动**（外加玩家自己的进度）。

---

## 3. 三方要评审的点

| # | 议题 | 谁定 | 为什么需要评审 |
| --- | --- | --- | --- |
| 1 | 首充按**账号**一次还是按角色一次（§1.9） | 三方 | 影响福利价值与多服策略 |
| 2 | 月卡续费**不叠加**、按自然月（§1.8） | 三方 | 影响「连买三个月」的到手权益 |
| 3 | 限购只做**终身限购**、本轮不做每日限购（§1.1） | 三方 | 每日限购需要订单表加 period 列 |
| 4 | VIP 等级只升不降、到期只延长（§1.8） | 三方 | 影响续费体验 |
| 5 | 七日「过期不补」的严格程度（§2.3） | Claude + 三方 | 影响客户端红点与补发预期 |
| 6 | `claimed` 用位图而不是 0/1（§2.2） | Claude | 客户端不需要知道位图，但它影响「已领」的判定口径 |
| 7 | 支付开关的三级读取口径（§1.6） | 三方 + 用户 | 影响「线上临时开一次」的操作方式 |
| 8 | 未成年人限额的实际数值与下发方式（§1.7） | 用户 / 合规 | 现在只留钩子，数值不能由开发写死 |

---

## 4. 边界与遗留

- **不接支付通道**：本轮只有下单 + 模拟发货（管理端）。渠道回调形状见 §1.11。
- **VIP 到期降级**：本轮没有定时任务把过期的 `player_vip` 降回 0；读侧判定「VIP 是否有效」时必须看 `expire_at`。
- **每日限购**：表里没有 period 列，本轮只做终身限购（`limit`）。
- **订单过期**：`PENDING` 订单没有自动取消任务（本轮无定时任务）；下一轮加。
- **成长基金 / 周卡**：表结构上都能用 `product_type` + `GIFT_PACK` 表达，但本轮不做。
- **活动后台**：本轮只有服务端 `ActivityRegistry.register/setState`，没有后台页面与鉴权。
