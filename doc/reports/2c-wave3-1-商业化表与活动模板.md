# 2c-wave3-1：商业化表 + 活动 3 模板内容交付

- 分支：`2c-wave3`
- 基线：main `34d2115c51d406e133a9ad558aaaea48ec8e649d`
- 边界：**未改 `app/**`、`serve/**`**。新增/修改只在 `shared-config/**`、`config-excel/**`、`lab/**`、`doc/contracts/**`、本报告与 `.gitignore`。
- 顺序：先评审 schema，再出表；词条/drop 走 `config-excel/*.xlsx` → `ExportMain` → `shared-config/*.json`。

---

## 1. schema 评审结论

评审对象：MiniMax `2a-wave3` 工作树未提交的 `doc/contracts/wave3-commercialization.md`、`CommercialDef.java`、provisional `commercial.json`、`V20/V21` SQL 与 `CommercialService` / `ActivityService`。

结论：**有条件通过**。完整评审见 `doc/contracts/wave3-commerce-content-review.md`。

关键约束：

1. 商品字段严格按 `CommercialDef` 9 字段，不新增列、不写死文案；
2. `price` 单位分，`currency=CNY`，奖励走 `dropId`；
3. 保留 provisional 商品 1/2/5/7 的价格、类型、dropId、VIP/月卡字段，避免 MiniMax 集成测试写死锚点漂移；
4. 冻结 schema 只有 5 类，周卡/成长基金用 `GIFT_PACK` 承载，`days=7` 仅作元数据，**不代表服务端已实现 7 天有效期**；
5. 活动 3 模板参数表 `enabled=0`，只登记不注册；服务端 `ACCUMULATE` / `EXCHANGE` / `SIGNIN` 领奖模板尚未落地；
6. `const.payment.enabled=0` 与 `minor.daily_recharge_limit=0` main 已有，本包不动 const。

---

## 2. 商业化商品表

新增权威表 `shared-config/commercial.json`，17 行。服务端读表优先级为：本表 → jar 内 `wave3/commercial.json` provisional；本表落地后 provisional 自动让位。

| id | type | price（分） | dropId | nameTerm | 说明 |
| --- | --- | ---: | ---: | ---: | --- |
| 1 | FIRST_RECHARGE | 600 | 9911 | 18701 | 首充特惠（账号一次） |
| 2 | RECHARGE | 600 | 9911 | 18702 | 6 元档 |
| 3 | RECHARGE | 3000 | 9913 | 18703 | 30 元档 |
| 4 | RECHARGE | 9800 | 9916 | 18704 | 98 元档 |
| 5 | MONTH_CARD | 3000 | 9913 | 18705 | 月卡，`days=0` 自然月 |
| 6 | GIFT_PACK | 1000 | 9912 | 18706 | 10 元超值礼包 |
| 7 | VIP | 9800 | 9916 | 18707 | VIP1 / 30 天 |
| 8 | RECHARGE | 19800 | 9920 | 18708 | 198 元档 |
| 9 | RECHARGE | 32800 | 9921 | 18709 | 328 元档 |
| 10 | RECHARGE | 64800 | 9922 | 18710 | 648 元档 |
| 11 | GIFT_PACK | 1200 | 9923 | 18711 | 七日补给包（周卡占位） |
| 12 | GIFT_PACK | 3000 | 9924 | 18712 | 成长基金·入门 |
| 13 | GIFT_PACK | 6800 | 9925 | 18713 | 成长基金·进阶 |
| 14 | GIFT_PACK | 1800 | 9926 | 18714 | 限时礼包·初阶 |
| 15 | GIFT_PACK | 4800 | 9927 | 18715 | 限时礼包·高阶 |
| 16 | VIP | 19800 | 9928 | 18716 | VIP2 / 30 天 |
| 17 | VIP | 32800 | 9929 | 18717 | VIP3 / 30 天 |

兼容锚点：1/2/5/7 与 provisional 逐字段一致，仅把 `nameTerm=0` 换成真实词条。新增 drop 全部只含 `coin` / `silver` / `diamond`。

---

## 3. 活动 3 模板参数表

新增 `shared-config/activity-template.json`，3 行：`SIGNIN` / `ACCUMULATE` / `EXCHANGE`。`SEVEN_DAY` 不重复入表，仍以 `seven-day.json` 为权威表。

| 模板 | configId | 进度/消耗来源 | 档位 | claimedBits | 奖励 drop |
| --- | ---: | --- | --- | --- | --- |
| SIGNIN | 301 | `signin.json`，自然日 00:00 | 7 天，补签 coin 50 | `[0]` | 9901~9907（复用） |
| ACCUMULATE | 302 | `commercial_order` 的 `PAID` 金额，单位分 | 600 / 3000 / 9800 / 19800 | `[0,1,2,3]` | 9931~9934 |
| EXCHANGE | 303 | 消耗 `coin`（元宝） | 100 / 300 / 800 | `[0,1,2]` | 9941~9943 |

- 三行 `enabled=0`：只登记后台参数，不写 `activity_registry` 实例。
- `params` 可直接序列化进 `activity_registry.params_json`；时间窗为 2026-12 自然月，Asia/Shanghai。
- 累充按 player 累计；账户级首充仍由 `FIRST_RECHARGE` 按 `account_id` 判定，两者不混用。
- 签到不接每日任务 `SIGNIN` 条件（内容侧裁决见 `wave25-signin-period.md`）。

---

## 4. 词条、drop 与导表链

| 资源 | 号段 | 行数 | 说明 |
| --- | --- | ---: | --- |
| term | 18701~18717 | 17 | 商品名，`FEATURE_NAME` |
| term | 18721~18733 | 13 | 活动名/描述/档位名，`FEATURE_NAME` / `TASK_DESC` |
| drop | 9920~9929 | 10 | 商品 8~17 奖励 |
| drop | 9931~9934 | 4 | 累充 4 档 |
| drop | 9941~9943 | 3 | 兑换 3 档 |

- `term.json`：432 → 462 行；`drop.json`：237 → 254 行。
- `version.json`：同步行数与 note；`configVersion` 仍为 0.20.0（与波 2b 口径一致，不在开发中途推进定稿版本）。
- 源表：`config-excel/term.xlsx`、`config-excel/drop.xlsx` 经 `GenExcelMain` 生成，再经 `ExportMain` 全量校验后回写 JSON；全量校验只报既有 skill 旧名 WARN，无新增 ERROR。
- 签到 7 档沿用 `signin.json` 历史词条类型 `GACHA_NAME`，不回改现网表；本次新增档位统一 `FEATURE_NAME`。

---

## 5. lab 门禁与测试

### 5.1 全门禁

`node lab/runners/run-all.cjs`：**11/11 通过**，`lab/reports/latest/all.json` 的 `ok=true`。

新增 `lab/runners/check-wave3-content.cjs` 并接入 `run-all`，覆盖：

- 商品字段顺序、类型集合、价格正整数、币种、dropId 非空、限购/VIP/月卡口径；
- provisional 1/2/5/7 锚点未漂移；`nameTerm` 可解析且类型正确；
- 活动 3 模板行数/类型/configId/时间窗/`claimedBits`/`enabled=0`；
- SIGNIN 与 `signin.json` 逐行一致；ACCUMULATE/EXCHANGE 档位锚点与 drop 号段；
- 所有嵌套 `nameTerm` / `dropId` 可解析，新增 drop 只含货币 key；
- `const.payment.enabled=0` 与 `minor.daily_recharge_limit=0`；
- `lab/fixtures/wave3-negative/cases.json` 的 6 条并发/幂等负向用例契约。

`node lab/runners/check-term-coverage.cjs`：**通过**，`term.json` 462 条，配置/fixtures 全部 termId 可解析。

`lab/reports/latest/check-wave3-content.json`：`ok=true`，366 项检查全绿。

### 5.2 配置加载器测试（已知边界）

`mvn -pl config-loader test`：**81 项运行，80 通过，1 失败**。

失败项：

```text
SharedConfigTest.noOrphanTerms
term.json 有 30 条没有任何表引用的孤立词条: [18701..18717, 18721..18733]
```

原因：`SharedConfigTest.waveContentTermRefs()` 硬编码了波 1/2 的 11 张内容表，未包含本包新增的 `commercial.json` / `activity-template.json`；`ConfigLoader` 也不加载这两张表。这与波 1.5/波 2 的同类问题同源。

本包边界明确"不改 `serve/**`"，因此**未修改该测试**。交接给集成方二选一：

1. 把 `commercial.json` / `activity-template.json` 加入 `waveContentTermRefs()` 的 `files` 数组（最小改动，与波 1/2 同款）；
2. 或由 MiniMax 让 `ConfigLoader` 正式加载这两张表，再删除该兜底方法。

### 5.3 未跑项

- 全量 `mvn test` 的 DB 集成用例本机依赖 MySQL，main 基线同样失败；本包未重复跑全量，避免把环境失败误判为回归。
- MiniMax 2a-wave3 的 `CommercialIntegrationTest` / `ActivityFrameworkIntegrationTest` 不在本工作树（未合入 main），无法在 `2c-wave3` 直接执行；负向用例以 lab 契约级门禁覆盖，实连验证留待合并态。

---

## 6. 交接与遗留

1. MiniMax 合入后请确认 `/api/commercial/products` 返回 `configSource=shared-config`，jar 内 provisional 不再生效。
2. `ACCUMULATE` / `EXCHANGE` / `SIGNIN` 领奖模板尚未实现；参数表已备好，`enabled=0` 等待实现侧消费。
3. 若需要真正的周卡 7 天有效期或成长基金分日解锁，请扩 `CommercialDef.TYPES` 与状态表；本包只给 `GIFT_PACK` 元数据。
4. 集成方需处理 `SharedConfigTest.noOrphanTerms` 的 wave3 文件清单（见 §5.2）。
5. `.gitignore` 新增 `lab/reports/history/`：runner 每次写历史快照，只保留 `latest/` 进仓库。

---

## 7. 复现命令

```bash
# schema 评审
cat doc/contracts/wave3-commerce-content-review.md

# 导表链（先编译，再生成 xlsx，再正规导表）
mvn -q -f serve/pom.xml -pl config-pipeline -am -DskipTests compile
mvn -q -f serve/pom.xml -pl config-pipeline exec:java \
  -Dexec.mainClass=com.game.pipeline.GenExcelMain \
  -Dexec.args="E:/youxiworkspace/game-2c-wave3/shared-config E:/youxiworkspace/game-2c-wave3/config-excel term drop"
mvn -q -f serve/pom.xml -pl config-pipeline exec:java \
  -Dexec.mainClass=com.game.pipeline.ExportMain \
  -Dexec.args="E:/youxiworkspace/game-2c-wave3/config-excel E:/youxiworkspace/game-2c-wave3/shared-config term drop"

# 门禁
node lab/runners/check-wave3-content.cjs
node lab/runners/check-term-coverage.cjs
node lab/runners/run-all.cjs
```
