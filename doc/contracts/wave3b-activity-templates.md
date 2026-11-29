# 波 3b 契约：活动 3 模板（签到 / 累充 / 兑换）的领奖实现

- 日期：2026-11-29
- 起草：MiniMax（2a 线）｜分支 `2a-wave3b-w3`
- 状态：**已实现，待评审**
- 依据：
  - `shared-config/activity-template.json`（内容线参数权威表，3 行 SIGNIN / ACCUMULATE / EXCHANGE，`enabled=0`）
  - `doc/contracts/wave3-commerce-content-review.md` §3（活动 3 模板冻结口径）、§5 第 2/5 条（遗留项）
  - `doc/contracts/wave3-commercialization.md` §2（活动框架：两层幂等、位图口径）
  - 服务端既有实现：`ActivityService` / `ActivityRegistry` / `SevenDayActivity` / `wave1/signin/SigninService`

> 这份把内容线给的参数表**变成能跑的领奖逻辑**，并把每个口径写死到「以后不许另立一套」的程度。
> 三类模板现在都是 `enabled=0`，所以**线上一个实例都没有**——这是预期状态，不是没做完。

---

## 0. 本轮交付的定位

| # | 交付物 | 状态 |
| --- | --- | --- |
| 1 | 模板参数表读取器（`ActivityTemplateConfig`） | 已落地 |
| 2 | 活动实例注册（`ActivityTemplateBootstrap`，含 `ensureRegistered`） | 已落地 |
| 3 | 签到 / 累充 / 兑换 三个模板的领奖实现 | 已落地 |
| 4 | `ActivityService` 按类型路由（领奖 + 列表 + 「当前该领哪一档」） | 已落地 |
| 5 | `V24__wave3b_activity_templates.sql`（`activity_signin_record`） | 已落地 |
| 6 | `ActivityTemplateIntegrationTest`（13 个用例） | 已落地，全绿 |

**不做**：支付通道、账号级累充、签到的跨活动复用、运营后台的模板编辑界面（见 §8）。

---

## 1. 参数表与注册语义

### 1.1 读取顺序与失败姿态

| 情况 | 行为 | 为什么 |
| --- | --- | --- |
| `<game.config-dir>/activity-template.json` 存在 | 读它 | 内容线的权威表 |
| 上面没有，classpath `wave3/activity-template.json` 有 | 读它 + warn | jar 内兜底（本表当前**没有**兜底副本） |
| 两个都没有 | **空表 + warn，不抛异常** | 三类模板默认 `enabled=0`，没有参数表是合法状态 |
| 表在，但**某一行**的时间窗读不出来 / `start >= end` | **跳过这一行** + warn | 一行脏数据不该连累另外两个模板 |
| 表在，但**整个文件**不是合法 JSON | 抛 `IllegalStateException`，拒绝启动 | 表被改坏了，带着半张表开服比起不来更糟 |
| 表里出现 `SEVEN_DAY` 行 | 跳过 + warn | 七日的权威表是 `seven-day.json`，这里出现就是两份真相 |

时间窗写的是带时区的 ISO-8601（`2026-12-01T00:00:00+08:00`），归一到 **Asia/Shanghai 的墙上时间**
再落 `activity_registry.start_at`（该列是不带时区的 DATETIME）。直接截字符串会把非 +08:00 的配置读错一天。

### 1.2 `enabled` 的语义（内容线冻结口径）

- `enabled = 1` → 用模板行的时间窗与参数**注册一个活动实例**（每个区服一行）。
- `enabled = 0` → **只登记参数、不注册实例**。

三类模板现在都是 0，所以 `activity_registry` 里**没有**这三个类型的实例。
服务端领奖逻辑先落地、运营再择日开活动——这两件事的节奏不一样，用一个开关分开，
才不会「服务端刚上线活动就自动开了」。

### 1.3 区服从哪来 + `ensureRegistered`

**不发明区服表。** 区服取 `player` 表里出现过的 `server_id`：

| 时机 | 动作 |
| --- | --- |
| 启动（`ApplicationReadyEvent`） | `SELECT DISTINCT server_id FROM player` → 逐个服预注册 |
| 玩家调 `/api/activity/list` | `ActivityService.list` 在返回前调一次 `ensureRegistered(playerServerId)` |

`ensureRegistered` 是**幂等 upsert**（`ActivityRegistry.register` 的 `ON DUPLICATE KEY UPDATE`），
所以「启动时还没有玩家的服」后来有了玩家，活动会自己补上；重复调也只是更新一遍。

用 `ApplicationReadyEvent` 而不是 `@PostConstruct`：Flyway 的迁移在 bean 初始化阶段跑，
`@PostConstruct` 时表还没建好，注册会撞「表不存在」。

---

## 2. 三个模板的口径表

| | SIGNIN（签到） | ACCUMULATE（累充） | EXCHANGE（兑换） |
| --- | --- | --- | --- |
| 进度来源 | 活动窗口内的**自然日序号**（不是签到次数） | `commercial_order` 里 `status='PAID'` 的 `amount` 之和 | 无进度（只有「兑没兑过」） |
| 进度单位 | 天 | **分**（600 = 6 元） | `currencyKey` 的单位（默认 coin） |
| 档位 | `params.days[]` 7 档（第 d 档 = 窗口开始日 + (d-1) 天） | `params.tiers[]` 4 档：600/3000/9800/19800 分 | `params.tiers[]` 3 档：cost 100/300/800 |
| 奖励 | 9901~9907 | 9931~9934 | 9941~9943 |
| 次数 | 每档一次（补签也要占一次） | 每档一次 | 每档一次 |
| 判重键 | `activity_signin_record(player_id, activity_id, day)` 的 **INSERT 影响行数** | `activity_record.claimed` 位图第 n-1 位，**条件 UPDATE 的影响行数** | 同左 |
| 补签/消耗 | 补「今天之前还没领过的天」→ 扣 `makeupCost` 个 `makeupCostKey`（默认 coin） | 无 | 扣 `cost` 个 `currencyKey` |
| 幂等层 | rid 层（`IdempotentService`）+ 业务层（按天表） | rid 层 + 业务层（位图） | rid 层 + 业务层（位图） |
| 不受付通开关约束 | 是 | 是（进度来自历史订单） | 是（用游戏内货币） |

### 2.1 SIGNIN 的档位与补签

- 时区 Asia/Shanghai、`resetHour=0` → **自然日 00:00 切天**。
- 「今天」= 活动窗口内的第 N 个自然日（N = 窗口开始日到今天的天数差 + 1）。
- 目标档位的日期 **== 今天** → 免费领；**< 今天** → 补签（扣 `makeupCost`）；**> 今天** → 拒绝（「还没开始」）。
- 窗口比 7 档长时（比如窗口一个月、只有 7 档），第 8 天起「今天」没有新档位，
  前面漏掉的仍可补领，但要付补签费。列表里 `currentDay` 夹在最后一档。

### 2.2 ACCUMULATE 的进度为什么取 max

`progress = max(订单实付合计, activity_record.progress)`。

订单是唯一真相，但订单可能因补录 / 对账修正比库里存的进度少。直接用订单值会让进度**倒退**：
已经领过的档位会重新变成「未达」，客户端红点乱跳、客诉说「我明明充过了」。
取较大值保证进度**单调不减**：宁可多算不可少算，少算会让玩家白充一次。

落库用 `GREATEST(progress, VALUES(progress))`，进度只会往前。

### 2.3 EXCHANGE 的扣币与发奖边界

扣币与发奖是**同一事务**里的两笔（`ActivityService.claim` 开的事务，两次 `settle` 都并进它）：

1. 先用**条件 UPDATE** 置位图（`(claimed & bit) = 0`）判重——赢了才继续；
2. 再扣币（`SettleService` 内部是 `UPDATE ... WHERE balance >= x`，余额不够直接抛）；
3. 再发奖励。

任一步失败，整笔回滚：不会出现「扣了币没拿到东西」，也不会出现「位图置上了但没发奖」。
两笔方向相反的流水用**不同的 reason**（`ACTIVITY_EXCHANGE_COST` / `ACTIVITY_EXCHANGE`），
日报按来源聚合时看得出兑换净花了多少。

---

## 3. 幂等两层

| 层 | 位置 | 保证什么 |
| --- | --- | --- |
| rid 层 | `IdempotentService.claim/complete/release` | 同一个 `rid` 第二次调用**原样回放**第一次的响应；业务失败 `release` 掉 rid，客户端能重试 |
| 业务层 | 签到按天表 / 累充与兑换的位图 | 换了 `rid` 再领**已领过的档位** → 不二次发奖、不二次扣费，返回 `replayed=true` |

回放语义两处一致：

- 同 rid → 返回同一份响应（测试断言与 `idem_record.response` 逐字节相同）；
- 换 rid 重领已领档位 → **返回**「已领取」语义（`claimed=true, replayed=true`），**不报错也不二次发奖**。
  这一条与七日模板（`SevenDayActivity.claim`）的行为保持一致：
  客户端重发请求是常态，为它抛错会让玩家看到「明明领过了却报错」。

> **口径说明**：任务书写「同一天再领 → 拒绝」，实现取的是「**拒绝二次发放**」——
> 返回明确的「已领取」语义且资产不变，而不是抛异常。理由见上：与七日模板同款、且客户端重发是常态。
> 两种做法都能保证「不多发」，但回放对客户端更友好。

---

## 4. 签到与波 1 `signin.json` 独立实现的关系：**自实现**（不委托）

### 4.1 结论

自实现（`SigninTemplate`），奖励内容仍走同一份 drop（9901~9907，与 `signin.json` 完全一致）。

### 4.2 为什么不能委托 `wave1/signin/SigninService`

| 维度 | 波 1 `SigninService` | 本模板要求 | 能否共用 |
| --- | --- | --- | --- |
| 「第几天」怎么来 | 本月**签到次数**决定：`day = ((N-1) % 周期长度) + 1` | 活动窗口内的**固定自然日**（第 d 档 = 开始日 + d-1 天） | 否 |
| 补签范围 | **只能补昨天** | 补「今天之前还没领过的天」（窗口内任意未领的天） | 否 |
| 记录维度 | 按**自然月** `period=yyyy-MM` 落 `signin_record` | 按**活动实例** `activity_id` 落 `activity_signin_record` | 否 |
| 连续签到 streak | 有（跨月续连、重置规则） | 本模板不涉及 | — |

委托过去的后果不是「多写一点适配」，而是**语义错位**：档位会从「第几天」变成「第几次」，
补签范围从「任意未领的天」缩成「昨天」，而且活动领奖会写进波 1 的月度签到记录，
两个活动互相污染（玩家领一次活动签到，月度签到天数也涨了）。

### 4.3 那「口径一致」体现在哪

奖励**内容**一致：dropId 9901~9907、`nameTerm` 18471~18477、`makeupCost` 50，
与 `shared-config/signin.json` 逐字段相同（模板表的 `params.source` 也写着 `"source": "signin.json"`）。
**切日口径**也一致：都是 Asia/Shanghai 自然日 00:00 切（波 1 的 `Wave1Time`；本模板的 `resetHour=0`）。

**但有一处刻意的错开**（内容线评审 §3.2 已写明）：每日任务的周期按 **05:00** 切
（`com.game.wave1.daily.DailyPeriod`），签到按 **00:00** 切，两头错开 5 小时。
本模板**不给每日任务加 `SIGNIN` 条件**（见 `doc/contracts/wave25-signin-period.md`），
所以这 5 小时错开不会造成重复计数。

---

## 5. 与内容线评审 §3 / §5 的逐条对应

### 5.1 §3.1 表与边界

| 评审原文 | 本包处理 |
| --- | --- |
| 新表 `shared-config/activity-template.json`，3 行 | 读它（§1.1） |
| `SEVEN_DAY` 不重复入表 | 模板表里出现 `SEVEN_DAY` 行会被**跳过并 warn**（§1.1） |
| `enabled=0`：只登记参数，**不写 `activity_registry`** | 一致（§1.2），并有测试断言 |
| `configId` 写入 `activity_registry.config_id` | 一致（`register` 的第 4 个参数） |
| `params` 可直接序列化进 `params_json` | 一致（`params` 原样序列化，不改字段） |

### 5.2 §3.2 三模板参数

| 评审原文 | 本包处理 |
| --- | --- |
| SIGNIN：复用 `signin.json` 独立实现 | **奖励内容复用**（同一份 drop）；**领奖逻辑自实现**（口径对不上，理由见 §4） |
| SIGNIN：7 天，`claimedBits=[0]`（单档），补签 coin 50 | 一致；位图第 0 位当「当日已领」的兜底镜像，判重以按天表为准 |
| ACCUMULATE：`commercial_order` 的 PAID 金额（`amountUnit=FEN`） | 一致，单位分，展示时换算成元 |
| ACCUMULATE：4 档 600/3000/9800/19800，`claimedBits=[0,1,2,3]` | 一致；第 n 档用第 n-1 号槽位（与七日模板的 `1 << (day-1)` 同一套约定） |
| ACCUMULATE：累充按**角色**累计 | 一致（按 `player_id` 查订单） |
| EXCHANGE：消耗 coin，3 档 100/300/800，`claimedBits=[0,1,2]` | 一致 |
| EXCHANGE：不发明新代币 key | 一致（`currencyKey` 默认 `coin`，不新增 key） |

### 5.3 §3.3 位图与幂等

| 评审原文 | 本包处理 |
| --- | --- |
| 单档活动只用第 0 位 | 一致（签到第 0 位 = 当日已领；累充/兑换按 `claimedBits` 声明的槽位） |
| 领奖靠 `UPDATE ... WHERE (claimed & bit) = 0` 的影响行数判重 | 一致（累充 / 兑换）；签到是按天表，用 INSERT 影响行数（位图装不下「按天」） |
| 换 `rid` 重领已领档位 → `replayed=true`，不二次发奖 | 一致（三类模板统一） |

### 5.4 §5 遗留项

| # | 评审原文 | 状态 |
| --- | --- | --- |
| 2 | 活动 3 模板领奖实现（`claimLocked` 仍抛「模板尚未落地」） | **本包落地**：三类模板都有领奖实现，`claimLocked` 按类型路由 |
| 5 | 累充按 player 累计；账号级需改查询维度 | **本包按 player 累计**（评审口径）；要改账号级时只动 `AccumulateTemplate` 的查询，**内容表无需改** |
| 1 | 周卡 / 成长基金真状态 | **未做**（本包不碰） |
| 3 | 商品表 `configSource` 回 `shared-config` | **未做**（属商业化 worker 的范围） |
| 4 | 首充按 `account_id` | **未做**（属商业化 worker 的范围） |

---

## 6. 落库结构

### 6.1 `V24__wave3b_activity_templates.sql`

只建一张表：`activity_signin_record`。

`activity_record.claimed` 是**槽位位图**，表达不了「按天」：签到是 7 天各一档、
同一天只能领一次，位图只有一个槽位，塞进 7 天就得给位图发明「天」的编码。
所以签到的判重落在本表，主键 `(player_id, activity_id, day)`。

`activity_record` 与本表的关系：`activity_record` 是**活动级**的进度与档位位图
（累充 / 兑换用它；签到只放一个兜底位），本表是**签到的按天明细**，是签到判重的**权威**。

### 6.2 位号约定（三类模板统一）

第 n 档的位号取自 `params.claimedBits[n-1]`（表里现在是 `[0,1,2,3]` → 第 1 档用第 0 位）。
表里没声明时退回 `1 << (n-1)`。**位图从头到尾只有一个解释**，不会「同一张表两套位号」。

---

## 7. 测试

`serve/game-server/src/test/java/com/game/biz/ActivityTemplateIntegrationTest.java`（13 个用例，连真库 `sanguo_w3`）：

| # | 用例 | 断言 |
| --- | --- | --- |
| 1 | enabled=0 不注册实例 | 模板表 3 行且都 `enabled=false`；三个 `activityId` 在 `activity_registry` 里查无此实例；参数能读出 7/4/3 档 |
| 2 | 签到第 1 天可领 | 银两 +2000、元宝 +10（drop 9901）；按天记录落库；兜底位图第 0 位 = 1 |
| 3 | 同一天再领 | `replayed=true`；资产不变；按天记录仍 1 条 |
| 4 | 补签扣费 | `makeup=true`、`makeupCost=50`；元宝净变化 = 奖励 +10 − 扣费 50；银两照发；钻石、体力不变；扣费与奖励**两个来源的流水** |
| 5 | 非法天号 | `>7` 与 `<=0` 都是 `PARAM_INVALID`；不留记录 |
| 6 | 没到的那天 | `BIZ_ERROR`「还没开始」 |
| 7 | 累充 | 进度 = PAID 订单之和（分）；未达 30 元档被拒；达标可领；换 rid 重领不二次发奖；充到 30 元后第 2 档可领；位图 = 0b11（两档互不影响） |
| 8 | 未付款订单 | `PENDING` 订单不计入进度，也领不到奖 |
| 9 | 兑换 | 扣 100 coin、发 drop 9941（银两 +5000）；换 rid 重领不二次扣币不二次发奖；扣费有独立来源流水 |
| 10 | 兑换余额不足 | `BIZ_ERROR`「余额不足」；失败不扣币；**rid 被释放**（可重试） |
| 11 | 同 rid 幂等 | 资产不变；与 `idem_record.response` 逐字节相同 |
| 12 | 活动未在进行中 | 时间窗已过（state=2）→ `BIZ_ERROR` 拒绝领奖 |
| 13 | 活动列表 | 三类模板各自的进度 / 可领档位都出现在 `items` 里 |

命令：

```powershell
cd E:\youxiworkspace\game-2a-w3\serve
mvn -B test -pl game-server -am "-Dtest=ActivityTemplateIntegrationTest,ActivityFrameworkIntegrationTest" "-Dsurefire.failIfNoSpecifiedTests=false"
```

---

## 8. 未做的事 / 已知边界

| # | 事项 | 说明 |
| --- | --- | --- |
| 1 | **不注册实例** | 三类模板 `enabled=0`，库里没有实例。要上线需要内容线把 `enabled` 改成 1（**不需要**改服务端代码） |
| 2 | 账号级累充 | 现在按 `player_id` 累计（评审 §5 第 5 条）。改账号级只动 `AccumulateTemplate` 的查询，内容表不用动 |
| 3 | 签到的 streak / 连续签到 | 本模板不做（波 1 的 `SigninService` 有自己的 streak 口径，两套并存） |
| 4 | 运营后台 | 没有「编辑模板参数」的后台接口；参数只能改内容线的表 |
| 5 | 活动实例的 `state` 手动开关 | 框架层已有 `ActivityRegistry.setState`，本包不接运营接口 |
| 6 | 签到的「今天」跨时区 | 固定 Asia/Shanghai（`resetHour=0`），不跟服务器时区走 |
| 7 | `version.json` 的 `sqlVersion` | 新增迁移必须同步 `sqlVersion`（否则服务拒绝启动）。本包在**自己的工作树**里把它从 22 调到了 24；合并时与并行 worker 的 23 冲突，最终值应为 **24** |
| 8 | 签到位图的跨天清理 | 第 0 位只是「当日已领」的**镜像**，跨天后不会自动清。判断「今天领没领」一律以 `activity_signin_record` 为准 |
