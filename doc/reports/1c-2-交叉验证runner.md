# 1c-2 交叉验证 Runner MVP 完成报告

- 分支：`1c-quality-lab` ｜ 日期：2026-11-28
- 结论：**M2 完成。** checksum / negative / parity / replay 四类 Runner 均可一键复跑，
  全套 `node lab/runners/run-all.cjs` 6/6 通过，所有失败均带复现命令。

## 一、改动清单（仅 lab 与本报告）

```text
lab/runners/lib/runner-utils.cjs                报告落盘 / 稳定序列化 / 子进程
lab/runners/lib/ws-client.cjs                   实验室 WS 探针
lab/runners/checksum/checksum-runner.cjs        checksum + 现有跨语言对拍链
lab/runners/negative/negative-runner.cjs        篡改样本与内存篡改
lab/runners/parity/parity-runner.cjs             REST/WS 双通道对照
lab/runners/replay/replay-runner.cjs             战报按序播放与 checksum 判定
lab/runners/run-all.cjs                          全套入口
lab/reports/latest/{checksum,negative,parity,replay,all}.json
lab/reports/history/<timestamp>/                 历次归档
doc/reports/1c-2-交叉验证runner.md
```

## 二、验收结果

| 项 | 结果 | 证据 |
|---|---|---|
| 正向 checksum 全部通过 | ✅ | 4 个正向 fixture 全通过；现有 `verify-checksum.mjs` 9/9 场一致 |
| 篡改样本全部失败 | ✅ | 3 个 tampered fixture + 4 类内存篡改，全部检出；对照组仍通过 |
| REST/WS parity 差异报告 | ✅ | 25 个 WS cmd + 5 个 REST-only + 1 个 50100 负向，31/31 |
| replay 判定 checksum | ✅ | 6 个战报 fixture（含 2 个篡改）判定与预期一致 |
| 失败带复现命令 | ✅ | 每份报告含 `reproduce` 字段 |

### 关键输出摘要

```text
[checksum] 4/4 fixtures OK；跨语言对拍 status=0（9 场一致）
[negative] 7/7 通过（3 fixture + 4 内存篡改 + 1 对照）
[parity]   31/31 通过
[replay]   6/6 通过（checksumOk 与 mustPass 一致）
[run-all]  6/6 通过
```

## 三、负向测试

1. `tampered-value-v1` / `tampered-order-v1` / `tampered-checksum-v1` 必须 checksum 失败——已验证；
2. 内存篡改：伤害 +1 / 删事件 / 交换顺序 / 字段顺序反转——全部检出；
3. 对照组 `win-v1` 仍通过——证明 Runner 不是"永远红"；
4. `not-migrated` 场景下 REST-only cmd 走 WS 必须回 50100——已验证；
5. 顶号、票据复用在 M1 冒烟中已验证。

## 四、已知问题 / 边界

1. **replay 未直接加载 Cocos `BattleReportPlayer`**：该类使用 TS 参数属性，
   Node 22 的 strip-only 模式不支持；且源码用扩展名省略 import。
   当前 Runner 直接调用同一份 `BattleChecksum.ts` 的 `checksumHex`
   （即 `BattleReportPlayer.verifyChecksum()` 的实现），并按事件顺序推进状态轨迹。
   M4 接入 TS transform + loader 后改为直接驱动播放器 `skip()`。
2. **parity 是闭环一致性检查**：REST 与 WS 两侧都消费同一份 lab fixtures，
   并都经 `toRestShape()` 换算；它验证的是 Fake Gateway 的编码/路由/形状一致性，
   **不声称覆盖真实服务端与真实客户端的差异**。真实差异由 `WS_E2E=1` 的 E2E 与 A/B 线报告负责。
3. 战报 v2 尚未出现；`replay-runner` 预留 `version` 字段，v2 到位后追加 adapter。
4. 并发事实：报告撰写期间，同一工作树出现 A 线未提交产物（`scripts/ci.sh` 改动、
   `doc/contracts/`、`doc/fixtures/`、`BattleFixtureMain.java`）。这些不是本任务产物，
   本分支 HEAD 仍为 `74f3396`，提交时只暂存 `lab/**` 与 `doc/reports/1c-*`。

## 五、是否阻塞联调

**否。** A/B 线可直接使用 `node lab/runners/run-all.cjs` 作为合并前回归门禁。

## 六、需要对方配合的点

1. MiniMax：v2 战报样例产出后放入 `lab/fixtures/battle/`，Runner 自动纳入；
2. Claude：客户端接入 Fake Gateway 后，如发现形状差异，提供复现请求，实验室补 parity case；
3. 双方：合并前跑 `run-all`，失败时以 `lab/reports/latest/*.json` 的 `reproduce` 命令复现。
