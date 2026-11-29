# 波 3 商业化 / 活动 schema 评审（内容线）

- 分支：`2c-wave3`（基于 main `34d2115`）
- 评审对象：MiniMax `2a-wave3` 工作树未提交契约 `doc/contracts/wave3-commercialization.md`
  - `CommercialDef.java`
  - `serve/game-server/src/main/resources/wave3/commercial.json`（jar 内 provisional 兜底）
  - `V20__wave3_commercial.sql` / `V21__wave3_activity.sql`
  - `CommercialService` / `ActivityService` / `SevenDayActivity` / 集成测试
- 评审人：WorkBuddy（内容数据线）
- 状态：**有条件通过**。商品字段、订单幂等、支付开关、活动位图口径可出表；下表 4 项按本评审的约束落地，不回改服务端实现。

> 计划里写的文件名是 `wave3-commerce.md`，实际落地名为 `wave3-commercialization.md`。本评审以实际文件为准，并把它视为波 3 商业化 schema 的唯一评审对象。

---

## 1. 评审结论

| 项 | 结论 | 内容线处理 |
| --- | --- | --- |
| 商品模型 `CommercialDef` 9 字段 | 通过 | `shared-config/commercial.json` 逐字段对齐，**不改字段顺序、不发明新字段** |
| `price` 单位分、`currency=CNY` | 通过 | 表里只写整数分；`600` = 6 元 |
| 奖励走 `dropId` | 通过 | 新增 drop 只使用已注册货币 key：`coin` / `silver` / `diamond` |
| 商品类型字符串枚举（5 类） | 通过但有边界 | 只出 `RECHARGE` / `FIRST_RECHARGE` / `MONTH_CARD` / `GIFT_PACK` / `VIP`；**不写 `WEEK_CARD` / `FUND` 字面量** |
| 订单状态机 / 三层幂等 | 通过 | 内容表不承载状态；lab 门禁对齐"同 rid / 换 rid 都不二次发奖"的证据 |
| `payment.enabled` 默认关 | 通过 | main `const.json` 已有 `payment.enabled=0` 与 `minor.daily_recharge_limit=0`，本包**不动 const** |
| 活动 `claimed` 位图 | 通过 | 活动模板表显式声明 `claimedBits`；七日仍用 `seven-day.json` 的 7 槽位，不重复建表 |
| 活动 3 模板（签到/累充/兑换） | 通过但有边界 | 出参数表 `activity-template.json`，`enabled=0` 只登记不注册；服务端尚未实现这三套领奖模板 |

---

## 2. 商品表冻结口径

### 2.1 字段（与 `CommercialDef` 一字不差）

| 字段 | 类型 | 内容线约束 |
| --- | --- | --- |
| `id` | int | 全表唯一；**保留 provisional 1~7 的 id / 价格 / dropId**，否则 MiniMax 集成测试写死的 1/2/5/7 会挂 |
| `type` | string | 只允许 `RECHARGE` / `FIRST_RECHARGE` / `MONTH_CARD` / `GIFT_PACK` / `VIP` |
| `nameTerm` | int | 必须能在主 `term.json` 解析，且类型为 `FEATURE_NAME`；表里禁止字面文案 |
| `price` | long | 整数分，>0 |
| `currency` | string | 本轮仅 `CNY` |
| `dropId` | int | 必须能在 `drop.json` 解析，且 items 非空 |
| `limit` | int | 终身限购；`0` = 不限；`FIRST_RECHARGE` 由服务端按账号另行判定，表里仍写 `1` |
| `vipLevel` | int | 仅 `VIP` 非 0；其余 0 |
| `days` | int | `MONTH_CARD` 用 `0`（自然月）；`VIP` 用 `30`；其它 0 |

### 2.2 计划项与冻结 schema 的对齐

计划 §7 要"充值档位/首充/周卡月卡/成长基金/VIP/限时礼包"，但冻结 schema 只有 5 类。处理方式：

- **周卡** → 用 `GIFT_PACK` + `days=7` 表达"七日补给包"。注意：`CommercialService.applyEffects` 目前只对 `MONTH_CARD` / `VIP` 处理 `days`，所以 `days=7` **仅是内容元数据**，不会真的产生"7 天有效期"状态。
- **成长基金** → 用 `GIFT_PACK` 的两档一次性奖励表达，不写 `FUND` 类型。
- **限时礼包** → `GIFT_PACK`，靠商品名词条区分初阶/高阶。
- 若将来要真正的周卡/基金（分日领取、进度档位），需 MiniMax 扩 `CommercialDef.TYPES` 与状态表；本包不替他写。

### 2.3 商品号段与兼容锚点

- `id` 1~7 与 provisional 逐字段一致（仅把 `nameTerm=0` 换成真实词条 id）。
- `id` 8~17 为本次扩容；`price` 档位 198 / 328 / 648 元 + 周包 / 基金 / 礼包 / VIP2 / VIP3。
- 新增 drop `9920~9929`；复用 `9911` / `9912` / `9913` / `9916` 保持既有测试锚点不漂移。

---

## 3. 活动 3 模板冻结口径

### 3.1 表与边界

- 新表：`shared-config/activity-template.json`，3 行：`SIGNIN` / `ACCUMULATE` / `EXCHANGE`。
- `SEVEN_DAY` 不重复入表：它的权威表仍是 `seven-day.json`（7 行、过期不补、进度现查），服务端已落地。
- 本表 `enabled=0`：只登记参数，**不写 `activity_registry`**；服务端 `ActivityService.claimLocked` 对这三类仍返回"模板尚未落地"，这是已知边界，不是配置缺失。
- `configId` 写入 `activity_registry.config_id`；`params` 对象可直接序列化进 `activity_registry.params_json`（合法 JSON）。

### 3.2 三模板参数

| 模板 | 进度来源 | 档位 / 槽位 | 奖励 | 口径 |
| --- | --- | --- | --- | --- |
| `SIGNIN` | 复用 `signin.json` 独立实现 | 7 天，`claimedBits=[0]`（单档） | 9901~9907，补签 coin 50 | 签到自然日 00:00；**不**给每日任务加 `SIGNIN` 条件（见 `wave25-signin-period.md`） |
| `ACCUMULATE` | `commercial_order` 的 `PAID` 金额（`amountUnit=FEN`） | 4 档 600/3000/9800/19800 分，`claimedBits=[0,1,2,3]` | 9931~9934 | 累充按**角色**累计（服务端订单按 player_id 查）；账号级首充仍走 `FIRST_RECHARGE` |
| `EXCHANGE` | 消耗 `coin`（元宝） | 3 档 cost 100/300/800，`claimedBits=[0,1,2]` | 9941~9943 | 不发明新代币 key；兑换消耗走现网 `coin` |

### 3.3 位图与幂等

- 单档活动（本表 3 个）只用第 0 位，值 = 1；多档模板用 `claimedBits` 声明槽位。
- 领奖仍靠 `UPDATE ... WHERE (claimed & bit) = 0` 的影响行数判重，不做"先查再改"。
- 换 `rid` 重领已领取档位 → `replayed=true`，只回放结果，不二次发奖。

---

## 4. 词条 / drop 号段

| 资源 | 号段 | 数量 | 用途 |
| --- | --- | --- | --- |
| term | 18701~18717 | 17 | 商品名（`FEATURE_NAME`） |
| term | 18721~18733 | 13 | 活动名/描述/档位名（`FEATURE_NAME` / `TASK_DESC`） |
| drop | 9920~9929 | 10 | 商品 8~17 奖励 |
| drop | 9931~9934 | 4 | 累充 4 档奖励 |
| drop | 9941~9943 | 3 | 兑换 3 档奖励 |

- 词条描述 `TASK_DESC` 严格 ≤16 字（`TermDef.TASK_DESC_MAX_CHARS`）。
- 所有 drop items 只含 `coin` / `silver` / `diamond`，不触碰 `item-proposal.json` 的装备草案 key。
- 词条与 drop 的源表变更走 `config-excel/*.xlsx` → `ExportMain` → `shared-config/*.json`，不手改 JSON 作为最终态。

---

## 5. 需回给 MiniMax 的遗留项

1. **周卡 / 成长基金真状态**：若要 `WEEK_CARD` 按 7 天生效、`FUND` 分日解锁，请扩 `CommercialDef.TYPES` 与相应记录表；本包只给 `GIFT_PACK` 参数。
2. **活动 3 模板领奖实现**：`ACCUMULATE` / `EXCHANGE` / `SIGNIN` 的 `claimLocked` 目前仍抛"模板尚未落地"。内容参数已备好，等实现侧消费 `activity-template.json`。
3. **商品表读取口径**：`/api/commercial/products` 的 `configSource` 应回 `shared-config` 而不是 provisional；内容表已落地后不允许 jar 兜底继续生效。
4. **首充账号级 vs 角色级**：契约写"按账号"，内容表 `limit=1` 只是商品级兜底；请保持 `checkFirstRecharge` 按 `account_id`，不要改成按 `player_id`。
5. **累充进度口径**：本包按 player 累计；若运营要求账号级，需服务端改 `commercial_order` 查询维度，内容表无需改。

---

## 6. 出表准入判据（lab）

新增 `check-wave3-content.cjs`，至少校验：

- `commercial.json` 字段集合/顺序、类型集合、价格正整数、币种、`dropId` 非空、id 唯一。
- provisional 1/2/5/7 的价格与 dropId 锚点不漂移；`nameTerm` 全部 ≠ 0 且可解析。
- `activity-template.json` 恰好 3 行；`enabled=0`；`params` 是合法 JSON 结构；`configId` 唯一；所有 `nameTerm` / `descTerm` / `tier.nameTerm` 可解析。
- 所有商业化/活动 dropId 在 `drop.json` 中存在且 items 非空，且只含货币 key。
- `const.payment.enabled=0` 与 `minor.daily_recharge_limit=0` 仍为默认关。
- 负向用例证据存在：同 rid / 换 rid 的下单与发货、活动领奖均只发一次（引用 MiniMax 集成测试文件与 lab 报告，不改 serve）。
