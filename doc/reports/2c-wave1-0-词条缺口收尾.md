# 2c-wave1-0 词条缺口收尾报告

日期：2026-11-29
分支：`2c-wave1`（基于 `origin/main@28162a1`）
边界：不改 `app/**`、`serve/**` 业务实现；不改数值（def_const / HEAL coef / 502 / 506 保持 main 终态）。

## 1. 问题定位

计划 §7 描述「真实服务端与公网 E2E 中主线任务显示 `[词条100]`」。实测核对结论：

| 来源 | 任务词条 id | 是否可解析 |
|---|---|---|
| 真实服务端录制 `lab/fixtures/real/rest/1020-task-main.json` | 16001 | ✅ term.json 已有 |
| 旧手写 mock `lab/fixtures/contract-fixtures.json` cmd 1020/1030/1070/1090 | 100/101/200/300/301/302/1/2/3/4 | ❌ 全部缺 |

即 `[词条100]` 出自**旧 mock 占位 id**，真实链路自 1c 真实录制后已无此问题。计划描述与实测有偏差，按实测修正。

## 2. 处置

1. **修 mock 占位 id**：`lab/fixtures/contract-fixtures.json` 中 10 类缺失 id 全部换为 `term.json` 中语义匹配的真实 id：
   - 任务 100→16001、101→16002
   - 卡池 200→14001（GACHA_NAME）
   - 关卡 300/301/302→13001/13002/13003（STAGE_NAME）
   - 引导 1/2/3/4→17002/17102/17004/17104（FEATURE_NAME/GUIDE_DESC）
2. **新增常驻校验** `lab/runners/check-term-coverage.cjs`：扫描 `shared-config/**` 与 `lab/fixtures/**` 全部 `descTerm/nameTerm/titleTerm/termId/iconTerm` 引用，未解析即 FAIL。
3. **未改 term.json**：曾尝试补 100~115 词条，但 `ConfigValidator.orphanTerms` 要求每个词条都被现有配置表引用，而日常/成就/签到表属波 1-2 新增内容、由 MiniMax 服务端加载。故词条段随波 1-2 工作包落地，避免留孤儿词条破坏门禁。

## 3. 验收

```
node lab/runners/check-term-coverage.cjs
→ [词条覆盖][OK] term.json 212 条，配置/fixtures 全部 termId 可解析

node lab/runners/run-all.cjs
→ 6/6 全部通过（checksum/negative/parity/replay/performance/release）

mvn -q test -pl config-loader -am
→ exit=0
```

## 4. 分支归属

本回合提交 sha 由 `git branch --contains <sha>` 验证落在 `2c-wave1`，且不含 `2c-lab-v2` 旧数值方案 `b6ae902`。
