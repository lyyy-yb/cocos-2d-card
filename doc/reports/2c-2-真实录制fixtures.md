# 2c-2 真实服务端 fixtures 录制（E1-3）

> 日期：2026-11-28　分支：`2c-lab-v2`（基线 `main` = aed78b3 + W4 四提交）
> 范围：`lab/fixtures/real/**`、`lab/fixtures/record-real-fixtures.cjs`、`lab/fake-gateway/lib/router.cjs`、`lab/runners/checksum/checksum-runner.cjs`
> 状态：已完成 —— 真实服务端全流程录制，手写 mock 停止作为唯一数据源

## 一、结论

| 项 | 结果 |
| --- | --- |
| 真实服务端可达 | ✅ `/health` = `configVersion 0.20.0` / `clientVersion 0.16.0` / `sqlVersion 14` / `terms 212` |
| 全流程录制 | ✅ REST 全流程 + WS 27 个 cmd；54 次调用中 42 成功、12 为真实业务门槛错误 |
| 真实战报 | ✅ `BR_rec-1795847806514-challenge-3`，26 事件，`checksum=45346c9a5a23d4ef`，本地复算一致 |
| 词条对齐 | ✅ 响应引用的 26 个词条 id 全部能在 `term.json` 解析到中文，`missing=0`；`[词条3]` 占位消失 |
| Fake Gateway 数据源 | ✅ 支持 `LAB_FIXTURE_SOURCE=real` 切真实录制；默认仍为 mock（离线 runner 保持确定性） |
| 回归门禁 | ✅ checksum 10/10 + 跨语言对拍、parity 双数据源各 33/33、run-all 6/6 |

## 二、为什么必须改：手写 mock 掩盖的真实行为

录制过程中暴露了 4 类手写 mock 完全没有的真实行为：

1. **关卡 id 不同**：mock 用 `stageId=1`，真实服务端从 `101` 起（`101 涿郡誓师` / `103 青州解围` / `203 三英战吕布`）。mock 的 `stageId=1` 在真实服务端报 `40001 关卡不存在`。
2. **新账号前置流程**：真实账号必须先 `POST /api/player/init` 创建君主卡、再 `POST /api/formation/save` 编队，否则 `1105` 报 `40400 尚未初始化君主卡`、战斗报 `40001`。
3. **业务门槛**：扫荡需通关「汜水关」、抽卡/快速挂机需通关「三英战吕布」、挂机领取需足够时长——mock 里这些接口无条件 `code=0`。
4. **`balances` / `rewards` 双形状**：真实 REST 的 `balances` 有时是数组（`1060`）、有时是对象（`1021`），`rewards` 同时存在 `itemKey/amount` 与 `key/count` 两套字段名；mock 只有一种。fake-gateway 的 `toRestShape` 已统一兼容。

另外发现一个**真实服务端 bug**：编队 slots 空位传空串 `""` 时，`LineupService.playerSide` 的 `Long.parseLong("")` 抛 `NumberFormatException`，返回 `99999`。正确写法是 `null`。此 bug 未在本线修改（服务端归属 MiniMax），已在录制脚本中规避并记录。

## 三、改了什么

### 3.1 录制器 `lab/fixtures/record-real-fixtures.cjs`

- 用法：`node lab/fixtures/record-real-fixtures.cjs [--base URL] [--out DIR]`
- 流程：`/health` → `/api/version` → 服务器列表 → 游客登录 → 读接口 → `player/init` → `formation/save` → 真实战斗 → 副作用接口 → WS 一次性 ticket 握手 + 27 个 cmd。
- 失败接口不中断整轮，原始错误落 `record-meta.json`；成功响应剔除 `traceId/token/rid` 后汇总为 `contract-fixtures.json`。

产出目录 `lab/fixtures/real/`：

| 文件 | 内容 |
| --- | --- |
| `record-meta.json` | 录制时间、服务端版本、账号、54 次调用逐条状态与 12 个错误原因 |
| `rest/*.json` | 每个 REST 接口的原始响应（含 code/msg/data/traceId） |
| `ws/*.json` | 每个 WS cmd 解码后的 body（成功）或 errorText（失败） |
| `contract-fixtures.json` | 24 个 cmd 的真实 data 基线（新基线候选） |
| `battle/<battleId>.json` | 真实战报扁平结构，checksum 计算源 |
| `term-alignment.json` | 26 个词条 id → 中文，含 `missing=0` 结论 |

### 3.2 Fake Gateway 数据源切换 `lab/fake-gateway/lib/router.cjs`

- `LAB_FIXTURE_SOURCE=real` 时从 `lab/fixtures/real/contract-fixtures.json` 加载 data，战斗报告改读真实战报。
- 兼容真实响应的 `balances` 双形状、`rewards` 双字段名、`slots` 空位（`0`/`null`/`''`）与 proto string slots 的互转。
- 默认仍为 mock：离线确定性 runner（parity/negative/release）不受影响。

### 3.3 checksum runner

`lab/runners/checksum/checksum-runner.cjs` 新增扫描 `lab/fixtures/real/battle/*.json`，真实战报与 synthetic fixtures 分列，标注 `source: real-server`。

## 四、验证

```bash
# 真实录制（会创建新游客账号）
node lab/fixtures/record-real-fixtures.cjs

# 数据源校验
LAB_FIXTURE_SOURCE=real node lab/runners/parity/parity-runner.cjs   # 33/33
node lab/runners/parity/parity-runner.cjs                           # mock 33/33
node lab/runners/checksum/checksum-runner.cjs                       # 10/10 + 跨语言对拍
node lab/runners/run-all.cjs                                       # 6/6
```

## 五、限制与后续

1. 副作用接口（抽卡/升级/领奖/挑战）录制的是**单次真实执行结果**，不是可重放的固定种子；`rid` 已唯一化，重录会创建新游客账号。
2. 12 个失败调用主要是业务门槛，不是缺陷；原始错误保留在 `rest/*.json` 与 `ws/*.json`，可作为负向用例来源。
3. WS 侧 `1021/1031/1041/1042/1051/1061/1080/1103` 因前置门槛未满足返回错误码，未进入基线；待账号通关后可补录。
4. 真实服务端 `LineupService` 的 `Long.parseLong("")` 空位 bug 未修（服务端归属），需 MiniMax 处理。
