# 波 3b：商业化文案完善与活动参数填数（内容线）

- 分支：`2c-wave3b`（基于 main `af019c9`）
- 基线：`shared-config/commercial.json` 17 行、`shared-config/activity-template.json` 3 行均已合入 main
- 状态：**文案/参数定稿**

---

## 1. 商业化文案

当前 `CommercialDef` 只有 `nameTerm`，服务端商品列表无法展示权益/档位说明。本包先在 `shared-config/commercial.json` 每行追加 `descTerm`（`@JsonIgnoreProperties(ignoreUnknown=true)` 会忽略，不影响现行服务）；同时向 MiniMax 提 schema 提单：下一版 `CommercialDef` 增加 `descTerm`，客户端按 `nameTerm + descTerm` 展示。

| termId | 文案 | 类型 | 用途 |
| ---: | --- | --- | --- |
| 18801 | VIP1：经验加成5% | TASK_DESC | 商品 7 |
| 18802 | VIP2：经验加成10% | TASK_DESC | 商品 16 |
| 18803 | VIP3：经验加成15% | TASK_DESC | 商品 17 |
| 18804 | 月卡每日领100元宝 | TASK_DESC | 商品 5 |
| 18805 | 周卡每日领50元宝 | TASK_DESC | 商品 11（GIFT_PACK 元数据） |
| 18806 | 基金入门档奖励说明 | TASK_DESC | 商品 12 |
| 18807 | 基金进阶档奖励说明 | TASK_DESC | 商品 13 |
| 18808 | 首充6元得双倍元宝 | TASK_DESC | 商品 1 |
| 18809 | 限时礼包超值奖励 | TASK_DESC | 商品 6/14/15 |
| 18810 | 充值档位元宝说明 | TASK_DESC | 商品 2/3/4/8/9/10 |

所有 `TASK_DESC` ≤16 字，符合 `TermDef.TASK_DESC_MAX_CHARS`。文案只进 `term.json`，商品表只存 id。

## 2. 活动 3 模板填数（已落地，本包复核）

| 模板 | configId | 参数 | 奖励 |
| --- | ---: | --- | --- |
| SIGNIN | 301 | 7 天自然日 00:00，补签 coin 50 | 9901~9907（银两 2000~14000，元宝 10~70） |
| ACCUMULATE | 302 | 600 / 3000 / 9800 / 19800 分四档 | 9931~9934（元宝 60~600，银两 6000~60000） |
| EXCHANGE | 303 | coin 100 / 300 / 800 三档 | 9941（银两 5000）、9942（钻石 50）、9943（钻石 150 + 银两 30000） |

- 三行 `enabled=0`：只登记后台参数，不注册活动实例，符合 MiniMax「签到/累充/兑换领奖模板未落地」的现状。
- `claimedBits` 位图：单档活动只用第 0 位；累充/兑换多档显式列出槽位。
- 签到周期奖励与 `signin.json` 7 行逐字段一致，不另立第二份真相。

## 3. 与支付开关的关系

`const.payment.enabled=0` 与 `minor.daily_recharge_limit=0` 保持不变。文案、档位、奖励只是内容预备；版号与支付资质到位前，游戏必须完整可玩，不依赖任何充值内容。
