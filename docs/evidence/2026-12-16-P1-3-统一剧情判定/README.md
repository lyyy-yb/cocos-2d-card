# P1-3 统一剧情判定 · 证据与验收

> 日期 2026-12-16 · 分支 `feature/sgcity-all` · 实现提交 `3a316a9f` · 依据 `docs/三国模拟城池-后续开发计划-2026-12-16.md` P1-3

## 本次结论

把 60 篇剧情的条件、事件进度、目标文案、胜利凭证与两件装备关系集中到一份登记表，关羽、赵云两篇实战判定改为查表；旧档已解锁凭证不回收、行为不变；未实装 58 篇标过渡态，手动确认入口按用户决定前原样保留，列传阅读保持独立。

## 完成标准对照

| 完成标准 | 结果 | 证据 |
|---|---|---|
| 条件/事件进度/目标文案/胜利凭证/装备关系集中登记，关羽赵云查表 | 通过 | `app/assets/scripts/standalone/domain/personalStories.ts` 的 `STORY_REGISTRY`；`sg-p13-story-registry.test.ts` 登记表/判例两例 |
| 已完成旧档不回收、行为不变；列传阅读独立 | 通过 | `sg-p13-story-registry.test.ts` 旧档不回收、列传独立两例 |
| 未实装 58 篇标过渡态；手动确认入口保持原样 | 通过 | 登记表 58 篇 `status: transition`；`sg-p13-story-registry.test.ts` 手动确认入口一例 |
| P1-1、P1-2 等既有测试继续通过 | 通过 | `sg-p1-1-zhaoyun.test.ts`、`sg-p12-equipment-feedback.test.ts` 在整轮全绿 |
| npm run check 通过 | 通过 | 见下方门禁记录 |
| 本地提交并附提交号 | 通过 | 实现提交 `3a316a9f` |

## 门禁与测试记录

```text
cd app && npm run check
check:parse      96 文件，0 解析诊断
check:deps       96 文件，0 违规
check:types      contract|domain|save|data tsc --noEmit 0 错
check:ui-types   客户端 UI 层 0 错
check:ui-copy    UI 层无内部键直出
check:ui-layout  触控目标/字号/固定位置 0 处豁免
test             87 文件 / 614 用例全绿（上一基线 86/607，本项 +1 文件 +7 用例）
```

新测试文件 `app/tests/sg-p13-story-registry.test.ts` 共 7 例，全部通过。

## 产物与证据文件

- 登记表：`app/assets/scripts/standalone/domain/personalStories.ts`（`STORY_REGISTRY`，60 项，2 live / 58 transition）
- 会话接线：`app/assets/scripts/standalone/domain/session.ts`（6 处写死分支改查表）
- 领域出口：`app/assets/scripts/standalone/domain/index.ts`（导出登记表与判定函数）
- 测试：`app/tests/sg-p13-story-registry.test.ts`
- 证据 JSON（本目录）：
  - `p1-3-registry-summary.json`：60 篇登记表汇总与两篇实战详情
  - `p1-3-guan-yu-verdict.json`：关羽查表判定的五种情况
  - `p1-3-old-save.json`：旧档凭证不回收、幂等、读档不变
  - `p1-3-manual-confirm.json`：手动确认入口现状钉住

## 未实测设备（保留空框，待真机回归时补）

| 设备 / 场景 | 短屏 Android | 长屏 Android | iPhone 安全区 | 备注 |
|---|---|---|---|---|
| 城门追踪目标文案（救援后提示） |  |  |  | 未实测 |
| 专属蓝图解锁提示与打造入口 |  |  |  | 未实测 |

## 未做 / 待用户决定

- 未实装 58 篇的“临时领取方式”：按任务约定本轮不定方案，仅标过渡态；待用户决定后另派。
- 收回手动完成入口：用户定临时领取方式前不动，避免装备突然无法取得；本轮用测试钉住现状。
- P1-4 两个新样板、P1-5 逐批接入 56 篇、美术项 A1-A3：均不在本轮范围，未改动。

## 复现命令

```text
cd E:/youxiworkspace/game-sg/app
npx vitest run tests/sg-p13-story-registry.test.ts
npm run check
```
