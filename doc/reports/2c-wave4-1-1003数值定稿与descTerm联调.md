# 2c-wave4-1 · 1003 数值定稿与 descTerm 联调

- 分支：`2c-wave4`（基线 main `2c661fc`）
- 日期：2026-11-30
- 授权：用户本轮拍板三项——`card.max_level` 提到 106 并落表；descTerm 允许突破「不改 serve/**」边界做一行修复；Spine 启动 30 将量产（另见报告 2）。

## 1. 1003 尖峰数值定稿

### 1.1 落表结果

| 项 | 波 3c 旧值 | 波 4 定稿 |
| --- | --- | --- |
| `const.card.max_level` | 100 | **106** |
| `const.player.max_level` | 100 | 100（不变；卡牌上限与玩家等级在此解耦） |
| 1003 怪物 | 6 只 × 100 级 | **5 只 × 106 级** |
| 1003 构成 | 80009×3 + 80008 + 80010×2 | **80009×2 + 80008 + 80010 + 80017** |
| 关卡推荐战力（StagePowerProbe 现算） | 8,225,374（6×100） | **6,859,448** |

`config-excel/const.xlsx` / `stage.xlsx` 先改，`ExportMain` 正规导表回 `shared-config/*.json`；契约 `doc/contracts/wave3b-mainline-walls.md` §3 已回写偏差消解过程。

### 1.2 为什么要从 6 怪收到 5 怪

第一版严格按任务书把原 6 只怪全部提到 106（推荐战力 **8,697,546**），
`AcceptanceTest`（12 号 + 比例判据，`wall-index=3`）结果 **2/12 卡死**：

- 号 1：到 1003 时 5,431,698 战力，30 天（MAX_DAYS）输 150 次未过；
- 号 12：到 1003 时 5,210,000 战力，同样 30 天未过；
- 其余 10 号在 5.79M~6.12M 战力时过关。

这没有达成任务书的目标「下限运气号（~540 万战力封顶）也能磨过」。
保 106 级、保留「2 盾墙 + 物攻 + 法术 + 辅助」的考阵容口径，
把第三只 80009 盾墙替换为辅助 80017（五怪满编），推荐战力降到 6,859,448 后复跑：

**12/12 全部过关**，8.4~12.8 天 / 88~122 场；1003 首战赢 1/12（判据上限 1/3，墙仍卡住大多数新号）；四墙结构门禁同步绿。
证据：`doc/reports/acceptance-1003-106.txt`（完整 12 号汇总表）。

### 1.3 验收命令与证据

```bash
# 0 起 wall-index=3；独立库避免与并行的服务端线 v25 迁移互相污染
mysql -uroot -e "CREATE DATABASE IF NOT EXISTS sanguo_w4 DEFAULT CHARACTER SET utf8mb4"
cd serve && mvn -pl game-server test -Dsurefire.excludedGroups= \
  -Dtest=AcceptanceTest -Dgame.acceptance.wall-index=3 \
  -Dspring.datasource.url='jdbc:mysql://127.0.0.1:3306/sanguo_w4?...'
```

> 排障记录：本机 `sanguo` 库被并行线迁到 Flyway v25（`wave4 equip`），而本分支 `version.json` 声明 v24，`SqlVersionChecker` 按设计拒绝启动。未改 `version.json`，改用独立库 `sanguo_w4` 跑全部验证。

## 2. descTerm 联调

### 2.1 发现的问题

任务书假设 `CommercialDef.descTerm`（波 3c 已合入）会自动出现在 `GET /api/commercial/products` 中。
实测（临时实例 `--game.commercial.enabled=true`，生产 `const.payment.enabled=0` 保持不变）：

- 支付关闭：17 个商品接口返回 `40300` + 支付未开启文案（符合预期）；
- 支付开启：`code=0`、`items=17`，但每行字段为
  `id/type/nameTerm/price/currency/limit/limitUsed/limitRemaining/soldOut/vipLevel/days/rewards`——
  **17 行全部没有 `descTerm`**。根因：`CommercialService.products()` 手工组装 Map 时没有 `put("descTerm", …)`，record 里的字段被静默丢掉。

### 2.2 修复与复验

用户授权后做最小修复：

- `CommercialService.products()`：`nameTerm` 后补 `m.put("descTerm", p.descTerm())`；
- `CommercialIntegrationTest.productsExposeDescTerm()`：断言商品 1 回 18808（首充文案）、商品 7 回 18801（VIP1 权益）；
- 新增 `lab/runners/check-descterm.cjs`：静态校验 17 行 descTerm 指向 term.json 中非空词条；带 `LAB_WAVE4_BASE_URL` 时追加 live 逐行比对，已接入 `run-all`（15→16）。

复验结果：

| 门禁 | 结果 |
| --- | --- |
| `CommercialIntegrationTest` | **11/11** 绿（含新增 descTerm 用例） |
| `check-descterm`（静态 + 8082 live） | **6/6** 绿，17 行 descTerm 与配置逐行一致 |
| 支付开关 | 临时 8081/8082 实例已关闭；权威 `const.payment.enabled` 全程未改，仍为 0 |

样例响应：`id=1 nameTerm=18701 descTerm=18808`；`id=17 nameTerm=18717 descTerm=18803`。

### 2.3 附带发现（未改，交接客户端线）

`CommerceApi.list()` 仍按 `{rows, locked}` 解包，而服务端实返 `{items, paymentEnabled}`：
支付关闭时靠 catch 得到「未开放」态所以看不出问题，**临时开支付后会显示「商城暂未开放」空态**。
本轮边界只授权 descTerm 修复，未动 `app/**`；建议客户端线把 `rows ← items`、`locked ← !paymentEnabled` 一并对齐。

## 3. 本轮其他门禁

- lab `run-all` **16/16**（新增 `check-descterm`）。`check-wave3b-mainline` 里三处写死的「等级 ≤100」改为读权威 `card.max_level`，避免定稿后假红；`check-walls` 补 inlineStr 解析兼容（`openpyxl` 回写 xlsx 会把表头从 sharedStrings 改为 inlineStr）。
- 全量服务端测试：**363 项，0 失败 0 错误 3 跳过**。首次直跑有 39 个 `BeanCreationException`，根因全部相同——并行线把本机 `sanguo` / `sanguo_w1~w3` 迁到 Flyway v25（`wave4 equip`），而这些测试类把库名写死在 `@SpringBootTest(properties=…)` 里，系统属性覆盖不到。验证时仅**临时**把这三个测试类的库名改到本轮独立库 `sanguo_w4`（v24），跑通后已 `git checkout --` 还原，提交里不含该改动。
- 未改 `version.json` 与任何 Flyway 迁移；`sanguo_w4` 是为本轮验证新建的隔离库。
