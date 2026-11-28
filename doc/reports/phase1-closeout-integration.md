# 阶段 1 收尾两线集成报告（W3+W4）

- 结论：**通过**。MiniMax `1f-battle-close`（W3 战斗收尾）与 WorkBuddy `2c-lab-v2`（W4 实验室扩容）已合入 `integration/phase1-closeout`，全部门禁绿，AI 试产图 10 武将入包。
- 日期：2026-11-28
- 基线：`main` = `7addf06`（含 1b-4）；两线共同基线 `aed78b3`
- 集成提交：`208007e`（1f）→ `85a890e`（2c）→ manifest 同步 + 基线刷新（本次）

## 1. 合入内容

| 线 | 执行者 | 交付 |
|---|---|---|
| `1f-battle-close` | MiniMax | ① 助战位节奏配置化进 BattleMode（`Assist` 3/4/4，非法值构造期拒绝，确定性测试 +10）② v2 真实战报样例 5 场（护盾/能量/行动条/换位/叠层，机制断言 5/5）③ R19+防御常数 BalanceSweep 复验（扫描器改读 const tuning；三基线逐位不变；减伤 3.36~5.80% 坐实）④ AI 生图通道（提示词批次入库；实测 matrix 402 需额度，109 张 ≈475 credits、起步 575）+ 修管线干净检出断链 |
| `2c-lab-v2` | WorkBuddy | ① 契约快照刷新 0.20.0（generate-manifest 改读 baseline 不再硬编码）② v2 合成样例 5 场（synthetic=true）+ replay/performance runner 扩容（字段白名单+负向 5/5）③ CDN 热更 E2E 6/6 实测归档（8.145.55.171:8090）④ **10 武将 AI 正式图试产**（10001~10010 ×3 槽位套统一画框，来源逐文件登记 ai 30/procedural 225）⑤ 修管线 4 处真实缺陷（逐文件来源口径等） |

两线各自报告：`doc/reports/1f-1~1f-4`、`doc/reports/2c-1`。

## 2. 冲突与取舍

| 冲突 | 处置 |
|---|---|
| `tools/asset-pipeline/run-all.cjs`、`build-art-prompts.cjs` 两线都改 | **git 自动合并成功**（1f 加名字表步骤+修断链；2c 加解释器探测+读冻结契约，不同 hunk） |
| `doc/assets/asset-manifest.json` | 取 2c 全量登记版（含 AI 逐文件来源），contractStatus=frozen 已含 |
| `lab/contracts/manifest.json` + `lab/reports/latest/*` | 取 2c 后统一重跑覆盖 |
| `contract-fixtures.json` | 无冲突自动取 main（1b-4 已含 0.20.0/roleId 对齐/guide 完成态，为两版并集） |
| v2 样例两套并存 | MiniMax 真实引擎样例（`v2-*.json`）+ WorkBuddy 合成样例（`*-v2.json`, synthetic=true）共存，runner 校验全绿；合成样例待真实样例同名覆盖机制不适用（命名不同），保留作对照 |

## 3. 集成门禁（合并后统一复跑）

| 门禁 | 结果 |
|---|---|
| 服务端全量 `mvn -q test` | **466/466，0 失败**（456 + 助战位 10） |
| 客户端 `vitest` | 58 passed / 6 skipped |
| lab `run-all` | **6/6**（checksum 含两套 v2 样例共存） |
| 契约快照 | 21/21 一致（基线按 2c 设计刷新至 `dcf38a1`，修复行尾敏感抖动） |
| proto 门禁 | 14/14 |
| `validate-assets` | 7/7（role 2.76MB 含 AI 图 / skill 2.42MB，缺失 0） |
| web-mobile 构建 | exit 36 |
| asset-manifest 同步 | `sync-asset-manifest.cjs` 重跑，config bundle 副本更新 |

## 4. 已知问题与移交

1. **AI 生图额度**：MiniMax 实测 matrix 402；WorkBuddy 试产 10 张已消耗少量额度。剩余 22 武将 + 77 技能的批量出图需用户确认积分预算（1f-4 报告有价目换算）。
2. **`run-all` 会用 procedural 全量重建覆盖 AI 图**（资产线原有语义）——恢复命令见 2c-1 报告 §7.3；已并入本报告提醒。
3. 契约快照指纹对**文件行尾敏感**（autocrlf=true 环境两 worktree 物理行尾可不同）；基线刷新机制（2c 设计）已消化，后续刷新按 `generate-manifest.cjs` 流程走。
4. 客户端 60FPS 真机数据仍待用户设备（B4 模拟器基线已入 lab）。
5. `0a-5-cmd-分配表.md` 被列入契约指纹监控，后续改动需走基线刷新流程。

## 5. 是否阻塞

不阻塞。合并后 `main` 即为阶段 1 demo（D5）验收基线。
