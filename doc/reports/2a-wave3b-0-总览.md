# 波 3b 收口报告（MiniMax 服务端线）

- 日期：2026-11-29
- 分支：`2a-wave3b`（基线 main `af019c9`）
- 本轮来源：计划 v1.6 §7「给 MiniMax」的波 3 提示词 + 用户当轮追加的五项清单
- 分工：MiniMax = `serve/**` 业务实现 + 资产线；本轮**未改** `app/**`、`lab/**`、`shared-config/**` 的任何内容数值

---

## 0. 本轮结论

用户当轮的五项清单**全部落地并验证**：

| # | 任务 | 状态 | 关键证据 |
|---|---|---|---|
| 1 | 商业化领取模板（首充 / 月卡每日领 / 成长基金按等级 / VIP 权益 / 限时礼包） | **完成** | 5 模板全链路 + 权益配置表 + V23 迁移 + 16 条集成测试全绿 |
| 2 | 订单回调幂等负向测试 | **完成** | 10 条负向用例全绿（**含原本被 @Disabled 的「金额不符」，本轮修好后启用**） |
| 3 | 活动 3 模板落地（签到 / 累充 / 兑换） | **完成** | 三模板领奖 + enabled 语义 + V24 迁移 + 13 条集成测试全绿 |
| 4 | 主线 5~10 章 BattleMode | **服务端侧完成** | 墙位改配置声明 + 验收推导修正 + 契约回写（内容线进表即可生效） |
| 5 | DropDef 加权重 schema | **提单完成 + 第 1 期落地** | 1090 行提单 + schema 解析与校验已进代码（抽取器是第 2 期） |

回归：**668 条测试全绿**（sim-core 221 / config-loader 85 / protocol 2 / game-server 360，0 失败 0 错误，3 跳过为真 Redis 用例需隧道）。

顺带修掉**三个既有缺陷**（都是本轮回归暴露的，不是本轮引入）：回调不校验金额、游客并发冷启漏异常、游客测试设备号写死导致回归不能反复跑。

---

## 1. 五项任务的交付明细

### 1.1 商业化领取模板

代码：`wave2/commercial/` 新增 `CommercialBenefitConfig`（权益表读取）、`CommercialBenefitDef`、`CommercialClaimService`（领取业务层）；
改 `CommercialController`（+2 个端点）、`CommercialService`（发货链路接首充自动发放）。
迁移 `V23__wave3b_commercial_claim.sql`：**一张** `commercial_claim` 表，用 `(scope_type, scope_id, claim_key)` 表达角色级/账号级两种判重主体。

| 模板 | 可领条件 | 次数 | 判重主体 | claim_key |
|---|---|---|---|---|
| `FIRST_RECHARGE` 首充 | 账号有 ≥1 笔 PAID 订单 | 终身 1 次 | A（account_id） | `FIRST_RECHARGE` |
| `MONTH_CARD_DAILY` 月卡每日领 | 持有有效月卡（`monthly_card.expire_at > now`） | 每自然日 1 次 | P | `MONTH_CARD_DAILY:<refId>:<yyyy-MM-dd>` |
| `FUND_TIER` 成长基金按等级 | 角色等级 ≥ `needLevel` | 每档 1 次 | P | `FUND_TIER:<tier>` |
| `VIP_BENEFIT` VIP 权益 | `vip_level ≥ needVipLevel` 且未过期 | 每档 1 次 | P | `VIP_BENEFIT:<needVipLevel>` |
| `GIFT_CLAIM` 限时礼包 | 当前时刻 ∈ `[startAt, endAt]` | 每期 1 次 | P | `GIFT_CLAIM:<refId>` |

接口：`GET /api/commercial/benefits`（清单 + 状态 + 中文拒绝原因）、`POST /api/commercial/claim`（rid 幂等，失败必 release）。
权益表 `commercial-benefit.json`：jar 内 provisional **全行 dropId=0**（奖励数值归内容线，服务端不发明内容；dropId=0 时领取明确拒绝，不静默发空包）。

### 1.2 订单回调幂等负向测试

`CommercialCallbackIdempotencyNegativeTest`：10 条用例——同 rid 二次回调、换 rid 重放已支付订单、**回调金额与订单金额不符**、回调不存在的订单号、
CANCELLED / FAILED 订单回调、支付开关关闭时下单、正向基线、并发同 rid 双回调、回调别人的订单。
契约：`doc/contracts/wave3b-callback-idempotency.md`（含三层幂等口径、逐例证据、接渠道前的缺口清单）。

### 1.3 活动 3 模板

代码：`wave2/activity/` 新增 `ActivityTemplateConfig`（读 `activity-template.json`）、`ActivityTemplateBootstrap`（`enabled=1` 才注册实例）、
`SigninTemplate` / `AccumulateTemplate` / `ExchangeTemplate` + `AbstractActivityTemplate`；改 `ActivityService`（`claimLocked` 按 type 路由）。
迁移 `V24__wave3b_activity_templates.sql`：`activity_signin_record`（位图装不下「按天」，另建一张模板专用表）。

- **签到**：活动窗口内 7 个自然日 + 补签扣 coin，按天落表；
- **累充**：进度 = 该角色 PAID 订单金额之和（分），与库里进度**取大值**保证单调不回退，4 档位图；
- **兑换**：扣 coin 换 drop，扣与发同一事务，3 档位图；
- **三类模板的 `progress()` 累加一律拒绝**（累充进度来自订单，允许外部累加等于白送档位）。

### 1.4 主线 5~10 章 BattleMode

- `StageDef` 新增可选字段 `boolean wall`（`stage.json` 行内 `"wall": true`）；
- 验收推导改为**显式声明优先**（表里有任意一行声明就完全以声明为准，不是与公式取并集），一行都没声明时回退旧公式「偶数章末关」；
- 新增结构断言 `wallsAreChapterGates()`（墙必须章末关、每章至多一道）；
- 新增 `-Dgame.acceptance.wall-index=N`：内容线把 18 关进表后，不用改代码就能把验收推到 703 / 1003；
- 契约回写 `doc/contracts/wave3b-mainline-battlemode.md`：**703 / 1003 走 BattleMode PVE = modeId 1**（与 203/403 同口径），
  **不新增「必须带法术」判据**（失败归因已由引擎既有码 `POWER` / `NEED_MAGIC` / `NEED_PHYSICAL` / `LINEUP` 覆盖）。

### 1.5 DropDef 权重 schema

- 提单 `doc/contracts/wave3b-drop-weight-schema.md`（1090 行）：18 个掉落消费点逐条带 `file:line`、JSON 形状、Java 模型、抽取语义（组间独立 / 组内互斥 / Σodds ≤ 10000 / 剩余未命中）、
  随机口径（必须用 `DeterministicRandom` 且种子含 rid）、校验规则 C1~C13、接入点清单、兼容与回退、风险、验收判据、分期；
- **第 1 期已落地**：`DropDef` 加 `groups` 权重组与 `odds` / `min` / `max`，`SharedConfig` 加 `drop(int)`，校验器加 12 条规则。
  老行解析结果**逐字节不变**（Jackson 对缺失的集合字段给 `null`，已在紧凑构造器里归一成空列表）。

---

## 2. 本轮的关键决策（为什么这么定）

1. **墙位由配置显式声明，不用公式推**。内容线的第 3 道墙在 703（第 7 章 = 奇数章），旧公式会推出 603/803——错的关卡，而且错得静悄悄：墙照样推得出来，只是推出来的不是那一关，验收照样能跑完、能变绿。
2. **显式声明完全覆盖公式，不是并集**。所以内容线必须把 203/403/703/1003 **四行全标**，漏标会让那道墙静默退出验收基线——这点已写进契约并让内容线重点标红。
3. **主线不加 `modeId` 列**。主线墙永远走 PVE=1，加一个「永远等于 1」的字段只会多一个能被配错的开关。
4. **领取不受支付总开关限制**。开关管的是「买」，不是「领已买的」——收了钱不给货是客诉级别的事故。
5. **判重用 `INSERT IGNORE` 的影响行数，不做「先查再插」**。后者在并发下会双发；`ON DUPLICATE KEY UPDATE` 的影响行数还取决于驱动带不带 `CLIENT_FOUND_ROWS`，判重会时灵时不灵。
6. **五张模板一张表**。五个模板记的是同一件事（「这个主体，这个键，领过了」），差异只在键怎么拼与条件是什么；每模板一张表 = 把判重抄五遍。
7. **权益表读不到不报错（空表+warn），商品表读不到启动即失败**。商品表缺了 = 没商城；权益表缺了 = 没有领取入口，而这几类权益默认本来就没配，为可选功能把服务拖挂收益为零。
8. **回调金额比的是订单快照，不是商品现价**。拿现价比会让「下单之后内容线改了价格」的老订单永远发不出货。
9. **登录事务用 READ COMMITTED**。并发冷启时后到的请求必须看到先到的请求**刚提交**的账号与角色；REPEATABLE READ 把读视图定死在第一次普通读上，那样后到的永远看不见对方的提交。
   副作用是好的：READ COMMITTED 下普通 SELECT 不加间隙锁，上轮那个「并发冷启互等成死锁」的根因一并消失。

---

## 3. 顺手修掉的三个既有缺陷（都是回归暴露的，不是本轮引入）

| # | 缺陷 | 位置 | 症状 | 修法 |
|---|---|---|---|---|
| D-01 | 回调不校验金额 | `CommercialService.mockPayLocked` / `/mock-pay` 入参 | 订单金额改成 1 分照样发货，客户端 200 拿到奖励 | 入参加可选 `amount`（分）；与**订单快照**比对，不一致在**状态迁移之前**拒（50000）；用例3 去掉 `@Disabled` 重新启用 |
| D-02 | `moved` 变量算了不用 | `CommercialService.mockPayLocked` | 误导：有人「顺手优化」成用 `moved==0` 判状态，会把 CANCELLED 订单也发出去 | 删掉变量，改成注释说明「影响行数故意不取，权威判据是回读状态」 |
| D-03 | 游客并发冷启漏异常 | `AuthService.findOrCreateGuestAccount` + 登录事务隔离级别 | 6 线程同设备冷启 → `DuplicateKeyException` 漏到客户端（500） | 登录事务改 `READ_COMMITTED`；撞唯一键后重查复用同一个账号；角色创建撞 `uk_account_server` 时回收已建好的角色 |
| D-04 | 游客测试设备号写死 | `GuestDeviceDedupIntegrationTest` | 同一库跑第二遍 → 设备号复用 → 当日在线时长超限 → 假红 | 设备号加运行唯一后缀，回归可反复跑 |

### 3.1 验收基线自身的抖动（**未改，等拍板**）

合并后跑验收基线，第一次失败、第二次通过，**同一份代码、同一张表**——差别只在数据库的自增起点：

- 失败那次：`403：6 个号里 2 个首战就赢了，墙卡不住`（墙位推导是对的，203/403 都推出来了）；
- 通过那次：2/2 全绿。

**根因**：`AcceptanceTest` 的判据是「6 个号里首战过墙的不能超过 1 个」，但抽卡是真随机
（测试自己的注释写着「抽卡是真随机：运气好的号首战过墙是正常的，但不能是多数」）。
抽卡运气 + 战力接近时，2/6 完全在概率范围内——按 p=0.2 估算，翻面概率约 1/3。
战斗种子又由自增 playerId 派生，所以**重置数据库就等于换一批种子**。

**为什么本轮没改**：这是项目最严的一道门（墙要卡住新号），阈值语义该由拍板的人定，不是实现顺手放宽的事。
本轮只做到「如实记录 + 给出可选方案」：

| 方案 | 做法 | 代价 |
|---|---|---|
| A 放宽阈值 | `MAX_FIRST_TRY_WINS` 1 → 2 | 最省事，但与注释里「不能是多数」的本意差得更远 |
| B 加大样本 | `RUNS` 6 → 12，阈值改成比例（如 ≤ 25%） | 统计上稳，单次耗时约翻倍（23s → ~45s） |
| C 固定种子 | 验收内的抽卡种子改成每次运行固定 | 失去「随机抽样」的意义，但可复现 |

**推荐 B**：它既保住了「墙要卡住大多数新号」的原意，又把翻面概率压到可接受。

---

## 4. 并行与工程约束（这一轮怎么跑的）

- 四个子任务**各自分支 + 各 worktree + 各自独立 MySQL 库**（`sanguo_w1`~`w4`）：避免并发编译踩同一个 `target/`、避免迁移互相污染、避免文件互撞；
- 迁移编号由主会话统一编排（W1→V23、W3→V24），worker 不许自行加迁移；
- worker 不做 git 写操作，由主会话统一提交与合并；
- `shared-config/version.json` 的 `sqlVersion` 由两个 worker 各改一次 → 合并冲突 → 主会话裁决为 **24**（= 最大迁移号）。

---

## 5. 未做的事 / 风险

### 5.1 本轮没做

- **主线 5~10 章的 18 关数值/词条/drop 未进表**（内容线的表与数值）；服务端侧已全部就绪，进表即可生效；
- **DropDef 抽取器 `DropRoller`（第 2 期）**：本期只有 schema 与校验，权重**不被消费**——老行行为逐字节不变；
- **真支付通道**：签名校验、渠道订单号、异步通知与同步跳转分离、退款逆向，全部未做（缺口已列在 `wave3b-callback-idempotency.md` §4）；
- **WS 通道**：波 3 的 cmd 1234~1239 仍空，本轮全走 REST；
- **权益奖励内容**：`commercial-benefit.json` 的 dropId 全 0，等内容线出表；
- **运营后台**：没有编辑模板参数 / 权益的后台接口；
- **签到 streak（连续签到）**：波 1 `SigninService` 自有一套口径，两套并存，本轮不合。

### 5.2 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 内容线进表时漏标 `wall:true` | 该墙静默退出验收基线（不报错） | 契约 §1.3 标红；服务端有结构断言兜一部分 |
| 内容线先填 `groups`、服务端 schema 未上线 | 启动即 `UnrecognizedPropertyException` | schema 已在本轮上线（Jackson 保持严格模式是有意的） |
| `equip-rollout.json` 的 status 仍是 `PENDING_SERVER_REGISTRY`，而 drop.json 已含 `equip.*` | 装备掉落的门禁判据可能打架 | 已点名请内容线核对（提单 §8 风险 3） |
| 权益表 dropId 未填 | 领取会被明确拒绝（不静默发空包） | 上线清单已列为发布前必查项 |
| 真接渠道时沿用现 rid 幂等层 | 渠道不带 rid，幂等键必须换成 `(channel, channel_order_no)` | 已列在回调契约 §4.3 |

---

## 6. 待办（按人）

**内容线（WorkBuddy）**

1. 主线 5~10 章 18 关进 `stage.json`，**203/403/703/1003 四行全部标 `"wall": true`**；章节名/关卡名/剧情词条与 drop 按 `wave25-mainline-5-10-plan.md` 的号段出表；
2. `activity-template.json` 的 `enabled` 翻 1（确认参数与内容一致后再翻，服务端不需改代码）；
3. `commercial-benefit.json` 出表并填实 5 类权益的 dropId；
4. `equip-rollout.json` 的 status 与 drop.json 的 `equip.*` 口径对齐；
5. `check-wave1-content.cjs` 的 stage / chapter 行数断言随进表同步调整。

**客户端（Claude）**

1. 接 `GET /api/commercial/benefits` 与 `POST /api/commercial/claim`（商业化权益面板）；
2. 接活动列表/领奖的新增档位展示；
3. 回调端 `mock-pay` 若要模拟「渠道上报金额」，带 `amount` 字段（不带则跳过比对，仅兼容旧调用方）。

**运维**

1. `const.payment.enabled` 保持 **0**（上线清单 §3.5 已补）；
2. 发布前确认 `shared-config/version.json` 的 `sqlVersion` = **24**（= 最大迁移号，不一致服务起不来）；
3. 发布后跑 `POST /api/rank/rebuild`。
