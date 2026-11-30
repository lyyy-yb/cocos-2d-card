# 波 3b 契约：商业化领取模板（commercial claim templates）

- 日期：2026-11-29
- 起草：MiniMax（2a 线）｜分支 `2a-wave3b-w1`（基线 `2a-wave3b` = main `af019c9`）
- 状态：**实现完成，契约待评审**
- 上游：`doc/contracts/wave3-commercialization.md`（商业化下单 / 发货）、`doc/contracts/wave3-commerce-content-review.md`（内容线评审）
- 落地：`V23__wave3b_commercial_claim.sql`、`wave3/commercial-benefit.json`、`com.game.wave2.commercial.CommercialClaimService`

> 这一份是**波 3 商业化的「买完之后能领什么」**：波 3 已经把「买」做完了（下单 / 模拟发货 / 订单 / 月卡 / VIP），
> 但**「领」没有归口**——首充赠、月卡每日礼包、成长基金分档、VIP 权益、限时礼包五种权益散在商品表里，
> 没有任何一处统一回答「谁能领、领几次、领过没有」。
> 这一份把五种领取统一到**一张判重表 + 一套 claim_key 规则 + 五个模板**上。

---

## 1. 五个领取模板

| 模板（type） | 可领条件 | 次数 | 判重主体 | claim_key |
| --- | --- | --- | --- | --- |
| `FIRST_RECHARGE` 首充 | 该账号**至少有一笔 status=PAID 的订单** | 终身 1 次 | **A**（account_id） | `FIRST_RECHARGE` |
| `MONTH_CARD_DAILY` 月卡每日 | `monthly_card` 里存在 `expire_at > now` 的记录 | 每自然日 1 次 | P（player_id） | `MONTH_CARD_DAILY:<refId>:<yyyy-MM-dd>` |
| `FUND_TIER` 成长基金分档 | `player.level >= needLevel` | 每档 1 次 | P | `FUND_TIER:<tier>` |
| `VIP_BENEFIT` VIP 权益 | `player_vip.vip_level >= needVipLevel` 且（`expire_at` 为 NULL 或 > now） | 每档 1 次 | P | `VIP_BENEFIT:<needVipLevel>` |
| `GIFT_CLAIM` 限时礼包 | 当前时刻落在 `[startAt, endAt]` 内 | 每期 1 次 | P | `GIFT_CLAIM:<refId>` |

**自然日口径**：Asia/Shanghai，00:00 切日（与订单限额、月卡 period 同一时区，`CommercialDef.ZONE`）。

**claim_key 为什么带参数**：判重要能区分「同一件事的不同次」。月卡每天一次，键里就得带自然日；
成长基金三档各一次，键里就得带档位号。键不含参数就只剩「每模板一次」，月卡第二天就领不到。

**claim_key 为什么拼在代码里而不是配置里**：键是**判重契约**的一部分，
配错了会变成「同一份权益按两套键各判一次」→ 双发。放代码常量里，改它要改代码、要过评审。

**判重主体 A vs P**：首充是**账号级**福利——一个账号在每个服各有一个角色，
按角色算等于「每开一服白拿一次首充」（内容线评审 §5 第 4 条）。其余四项是角色级。

### 1.1 条件不满足时的中文原因

| 模板 | reason |
| --- | --- |
| `FIRST_RECHARGE` | 账号还没有已支付订单（先完成一笔充值才有首充资格） |
| `MONTH_CARD_DAILY` | 未持有有效月卡 |
| `FUND_TIER` | 角色等级不足（需 N 级，当前 M 级） |
| `VIP_BENEFIT` | VIP 等级不足（需 N 级，当前 M 级）／VIP 已到期 |
| `GIFT_CLAIM` | 不在领取时间内 |
| 任意（dropId=0） | 奖励未配置 |

**顺序：先条件、后奖励配置**。条件是玩家自己的状态（能不能领），奖励配置是内容线的事（发了什么），
两件事原因不同、该找的人不同。奖励没配时**明确拒绝**，不发空包——
发了玩家会以为「领到了但没东西」，比报错更难解释。

---

## 2. 权益配置表（服务端扩展表）

**形状与商品表同款**（行在 `rows` 里），文件 `commercial-benefit.json`：

```json
{"table":"commercialBenefit",
 "note":"商业化领取权益表（服务端扩展表）。",
 "rows":[
   {"type":"FIRST_RECHARGE","refId":1,"tier":0,"dropId":0,"needLevel":0,"needVipLevel":0,"scope":"A","startAt":"","endAt":""}
 ]}
```

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `type` | string | 模板类型，5 个固定值之一 |
| `refId` | int | 关联商品 id；`FUND_TIER` 为 0 |
| `tier` | int | 档位序号（`FUND_TIER` 用，其余 0） |
| `dropId` | int | 奖励 drop id；**0 = 未配置奖励**（领取时明确拒绝） |
| `needLevel` | int | 需要的角色等级（`FUND_TIER` 用） |
| `needVipLevel` | int | 需要的 VIP 等级（`VIP_BENEFIT` 用） |
| `scope` | string | 判重主体：`P` 按角色 / `A` 按账号 |
| `startAt` / `endAt` | string | 领取窗口（ISO-8601 带时区）；空串 = 不限 |

### 2.1 读取三层（与 `CommercialConfig` 同款范式，只是多一层「显式指定」）

```
game.commercial.benefit-file（显式指定，最高优先级；仅测试 / 运维临时用）
  ↓ 没配
<config-dir>/commercial-benefit.json      ← 内容线的权威表
  ↓ 没有
classpath:wave3/commercial-benefit.json   ← jar 内 provisional 兜底
  ↓ 没有
空表（warn 日志，不报错）
```

**为什么读不到不报错**：商品表是「没有它就没有商城」，缺了必须起不来；
权益表是「没有它就没有领取入口」，而这几种权益**默认本来就没配置**（奖励内容归内容线）。
为了一个可选功能把服务拖挂，收益是零。所以这里是「空表 + warn」，起得来、领不到（领的时候明确报「奖励未配置」）。
表里有行但行坏了（类型不认识、判重主体不认识）→ **启动即报错**：静默跳过等于「这份权益永远不会发出去」。

**当前状态**：jar 内 provisional 7 行，**`dropId` 全是 0**（内容线还没出奖励内容）→ 默认状态下全部领不到。
内容线出 `shared-config/commercial-benefit.json` 后它就是唯一真相，provisional 自动让位。

---

## 3. 接口契约

### 3.1 `GET /api/commercial/benefits` — 我的权益清单

请求：无（`X-Auth-Token` 登录态）

响应 `data`：

```json
{"items":[{"template":"MONTH_CARD_DAILY","refId":5,"tier":0,"dropId":9941,"scope":"P",
           "claimKey":"MONTH_CARD_DAILY:5:2026-11-29","status":"CLAIMABLE","reason":""}],
 "total":1,"configSource":"jar-provisional"}
```

| 字段 | 说明 |
| --- | --- |
| `status` | `CLAIMABLE` 可领 / `CLAIMED` 已领过 / `LOCKED` 条件不满足 |
| `reason` | `LOCKED` 时**必须**是中文原因；`CLAIMED` 给「已领取」 |

**一行权益一行状态**（不是一个模板一个状态）：成长基金三档、VIP 多档，
每档的达成条件与判重键都不一样，合成一行就没法告诉客户端「哪一档能领」。

### 3.2 `POST /api/commercial/claim` — 领取

请求体：`{template, tier?, refId?, rid}`

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `template` | 是 | 五个模板类型之一 |
| `tier` | `FUND_TIER` 必填 | 成长基金要领哪一档；`VIP_BENEFIT` 多档时用它指定该档的 needVipLevel |
| `refId` | 否 | 同一模板多行时指定哪一行（例如限时礼包的哪一期） |
| `rid` | 是 | 客户端请求 id（幂等键） |

响应 `data`：

```json
{"template":"MONTH_CARD_DAILY","refId":5,"tier":0,"claimKey":"MONTH_CARD_DAILY:5:2026-11-29",
 "scope":"P","status":"CLAIMED","reason":"","rewards":[{"key":"silver","count":5000}],
 "balances":{"coin":0,"silver":65000,"stamina":0,"diamond":0},"replayed":false}
```

| 字段 | 说明 |
| --- | --- |
| `claimKey` | 本次领取落库的判重键 |
| `rewards` | 本次发放的奖励项 |
| `balances` | 变动后的余额（**回放时是当前值**，不是当时的快照） |
| `replayed` | `false` = 本次真发了；`true` = 回放（资产没再发） |
| `status` | 领取成功 = `CLAIMED`；已领过 = `CLAIMED` + `replayed=true` + `reason=已领取` |

### 3.3 错误码与提示

| 码 | 何时 | 提示（示例） |
| --- | --- | --- |
| `40001 PARAM_INVALID` | 缺 rid / 缺 template / 模板不认识 / `FUND_TIER` 没给 tier | 「FUND_TIER 必须指定 tier（要领哪一档）」 |
| `40400 NOT_FOUND` | 没有配置该模板 / 没有这一档 | 「没有第 2 档成长基金」 |
| `50000 BIZ_ERROR` | 条件不满足 / 已领过 / 奖励未配置 | 「未持有有效月卡」「角色等级不足（需 10 级，当前 3 级）」 |
| `40100 UNAUTHORIZED` | 登录失效 | — |

**「已领过」返回成功而不是报错**（`replayed=true`），与订单发货的口径一致（`wave3-commercialization.md` §1.5）：
客户端换 rid 重试是常态，报错会让玩家以为出了故障。

---

## 4. 支付开关口径

**领取接口不受付通总开关 `const.payment.enabled` 限制。**

- 开关管的是「**买**」，不是「领已买的」。关掉之后已经付过钱的玩家必须还能领月卡每日礼包，
  否则就是「收了钱不给货」，比开关本身严重得多。
- 购买路径（`createOrder`）继续受开关约束，既有行为不变（`FEATURE_LOCKED`）。
- 与 `mock-pay` 的口径一致：支付总开关关的是「卖」，已存在的订单仍然要能发货。

---

## 5. 幂等口径（两层）

| 层 | 键 | 挡的是 | 落点 |
| --- | --- | --- | --- |
| 请求层 | `(player_id, rid)`，endpoint 标签 `commercial.claim` | 客户端弱网重发同一个请求 | `idem_record`（`IdempotentService`） |
| 业务层 | `(scope_type, scope_id, claim_key)` | **换 rid 再领一次** | `commercial_claim` 表 |

- 同一个 rid 重放 → 原样回放上次的响应（`replayed` 字段保持首次的值）。
- 换 rid 领同一份权益 → 业务层挡住，**回放但不发奖**（`replayed=true`，`rewards` 为空）。
- **业务失败必须 `release(rid)`**：否则这个请求号被占死，客户端再也重试不了。
- **业务判重靠 `INSERT IGNORE` 的影响行数**（1 = 我领到的，0 = 已经有人领过），
  **不做「先查再插」**：那两步之间会被并发插进来，双发奖励。
  不用 `ON DUPLICATE KEY UPDATE`：它的影响行数在「驱动带不带 `CLIENT_FOUND_ROWS`」两种模式下含义不同（1 或 2），判重会时灵时不灵。

### 5.1 首充自动发放与手动领取共用同一份判重

发货链路（`CommercialService.applyEffects`）里，**当本次是该账号的首笔 PAID 订单**时，
若权益配置里存在 `FIRST_RECHARGE` 行且 `dropId > 0`，额外发放该 drop 一次。

- 判重：claim 表的 **A 主体 + `FIRST_RECHARGE` 键**，与手动领取**同一行**。
- 自动发过的，手动领取只会拿到「已领取」；手动领过的，自动发放会跳过。
- 首充判定保持**账号级**（`account_id`），见内容线评审 §5 第 4 条。
- 自动发放与订单发奖在**同一个事务**里：发奖失败 → 整个事务回滚 → 领取记录一起撤销，玩家还能再领。

---

## 6. 新增迁移：一张表

`V23__wave3b_commercial_claim.sql` 只建一张 `commercial_claim`：

```sql
CREATE TABLE IF NOT EXISTS `commercial_claim` (
    `scope_type` VARCHAR(2)      NOT NULL COMMENT '判重主体：P=按角色 / A=按账号',
    `scope_id`   BIGINT UNSIGNED NOT NULL COMMENT 'player_id 或 account_id',
    `claim_key`  VARCHAR(96)     NOT NULL COMMENT '模板+参数的稳定键',
    `template`   VARCHAR(32)     NOT NULL,
    `server_id`  INT UNSIGNED    NOT NULL,
    `claimed_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`scope_type`, `scope_id`, `claim_key`),
    KEY `idx_claim_scope` (`scope_type`, `scope_id`, `template`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '商业化领取记录';
```

**为什么只有一张表**：五个模板要记的是同一件事——「这个主体，这个键，已经领过了」。
差别只在「键怎么拼」和「条件是什么」，而那两件事都在代码里（claim_key 规则 + 条件校验），不在表结构里。
为每个模板建一张表 = 把同一套判重抄五遍，以后加第六个模板就要第六张表 + 第六份 DDL + 第六个迁移脚本。
判重主体用 `(scope_type, scope_id)` 两列表达，而不是分成两张表——两种主体结构完全相同。

---

## 7. 与内容线评审 §5 五条遗留项的对应关系

| # | 内容线遗留项 | 本轮处理 | 理由 |
| --- | --- | --- | --- |
| 1 | 周卡 / 成长基金真状态：若要 `WEEK_CARD` 按 7 天生效、`FUND` 分日解锁，请扩 `CommercialDef.TYPES` 与相应记录表 | **部分处理** | 成长基金按等级分档领取**已落地**（`FUND_TIER` 模板 + `commercial_claim` 记录表），但**没有扩 `CommercialDef.TYPES`**：本轮把成长基金表达成「服务端扩展表里的一种领取模板」，而不是第六种商品类型——商品表是「能买什么」，成长基金分档是「达到等级能领什么」，两者不是一回事，混进商品表要改 `CommercialDef`、改迁移、改内容线校验器。**周卡未做**（本轮 5 个模板不含周卡）。 |
| 2 | 活动 3 模板领奖实现（`ACCUMULATE`/`EXCHANGE`/`SIGNIN` 的 `claimLocked` 仍抛「模板尚未落地」） | **不处理** | 那是**活动框架**（`activity_registry` / `activity_record` / `activity-template.json`）的事，与商业化领取是两条线、两个记录表。本轮只做商业化的 5 个模板；活动 3 模板的领奖实现应由活动线在自己的表上落地（它的判重位图口径在 `wave3-commercialization.md` §2.2 已定）。 |
| 3 | 商品表读取口径：`configSource` 应回 `shared-config` 而不是 provisional；内容表落地后不允许 jar 兜底继续生效 | **已核实，无需改动** | `CommercialConfig` 的读取顺序就是「`<config-dir>/commercial.json` 优先 → classpath 兜底」，内容表的 `shared-config/commercial.json` 已落地，**商品表来源已是 `shared-config`**。
> ⚠️ **2026-11-30 波 4b 变更**：商品列表响应按「客户端要长期解析的结构」收窄为**恰好 `{items, paymentEnabled}`**（客户端只读 `items`，并把 40300 映射成锁定态），
> `configSource` 已**移出商品列表响应**，改由服务端日志（`[商品表] 来源=…`）与权益接口的同名字段承载——它是排查信号，不是协议字段。**但有一个例外**：新增的 `commercial-benefit.json` **目前只有 jar 内 provisional**（内容线还没出这张表），所以本轮的 `configSource` 暂时是 `jar-provisional`——等内容线出 `shared-config/commercial-benefit.json` 后自动变成 `shared-config`。 |
| 4 | 首充账号级 vs 角色级：保持 `checkFirstRecharge` 按 `account_id` | **已处理** | 首充的判重主体固定为 **A（account_id）**：手动领取与发货链路的自动发放都写同一条 A 主体记录。一个账号在另一个服的角色领首充会拿到「已领取」（有集成测试覆盖）。 |
| 5 | 累充进度口径：本包按 player 累计；若运营要求账号级，需服务端改 `commercial_order` 查询维度 | **不处理（本轮范围内无累充模板）** | 累充属活动框架的 `ACCUMULATE` 模板（见第 2 条），不在本轮 5 个模板里。但**本轮的表结构已经为此留好口子**：`commercial_claim.scope_type` 一列就够——将来累充要改成账号级，把判重主体从 P 换成 A 即可，不需要改表结构、不需要新迁移。 |

---

## 8. 未做的事（明确不做）

1. **奖励内容（dropId）**：jar 内 provisional 全是 `dropId=0`——奖励数值归内容线，本轮**不发明任何数值**。
   后果：默认配置下 5 个模板全部「奖励未配置」，领不到（这是有意的，不是 bug）。
2. **周卡模板**：本轮 5 个模板不含周卡（内容线评审 §5 第 1 条）。
3. **活动 3 模板领奖**（`ACCUMULATE`/`EXCHANGE`/`SIGNIN`）：属活动线，见 §7 第 2 条。
4. **真实支付通道**：本轮仍不接渠道（沿用波 3 口径：`mock-pay` 是它的替身）。
5. **WS 通道**：两个接口只走 REST（cmd 号段 1234~1239 仍空着；契约 §1.10 里的渠道预付 / 回调才是那段的归属）。
6. **权益表的运营后台**：没有管理界面，改表 = 改 `shared-config/commercial-benefit.json`。
7. **领取记录清理**：`commercial_claim` 只增不减（月卡每日一条）。当前量级（每天一行/玩家）可接受，
   但**没有 TTL / 归档任务**——将来要做要单开一个迁移 + 定时任务。
8. **领取上限 / 频率限制**：没有除「每天一次」之外的风控（防脚本刷月卡礼包靠的是 claim 表判重，不是限频）。

---

## 9. 测试

`serve/game-server/src/test/java/com/game/biz/CommercialBenefitClaimIntegrationTest.java`（16 个用例）：

- 5 个模板各自的「条件不满足被拒 + 中文原因」
- 满足条件后领取成功、资产增加正确（用 `SettleService.walletOf` 断言）
- 同 rid 二次领取 → 结果相同、资产不重复增加
- 换 rid 二次领取同一权益 → 拿到「已领取」、资产不重复增加
- 月卡每日领：同一天第二次被拒；**「第二天可领」用「直接构造昨天 claim_key」验证**
  （往 claim 表插一条昨天的键，今天照领成功——证明切日靠的是键里的自然日，不是一个开关）
- 成长基金按等级：等级不足被拒、够级可领、每档独立
- 支付开关关闭时领取仍可用、下单仍被拒
- 首充自动发放 + 手动领取互斥 + 首充判重是账号级（同账号跨服角色领不到）

**夹具**：`game.commercial.benefit-file=classpath:commercial-benefit-test.json`
（测试专用的权益表，dropId > 0 指向 `drop.json` 里真实存在的掉落）。
这是**读文件级别**的入口（不是测试专用注入口），运维线上临时换一份权益表也能用。
