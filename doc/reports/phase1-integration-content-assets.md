# 阶段 1 内容/资产/客户端三线集成报告

- 结论：**通过**。内容线 `1a-content-v1`（WorkBuddy）、资产线 `1d-art-pipeline`（MiniMax）、客户端线 `1b-client-shell`（Claude）已合入 `integration/phase1-content-assets`，全部门禁绿，可进 `main`。
- 日期：2026-11-28
- 集成基线：`main` = `fdb8d2b`（已含 A 线战斗内核、C 线实验室、模拟器验证）
- 集成提交：`42d9468`（内容）→ `9df37cd`（资产）→ `7a56d48`（客户端）+ 本次清理提交

## 1. 合入内容

| 线 | 分支 | 实际执行者 | 内容 |
|---|---|---|---|
| 内容线 | `1a-content-v1` | **WorkBuddy**（用户互换后） | 32 武将 / 79 技能 ID 冻结、13 张 Excel 源表、`ContentV1Main` 导表工具、`configVersion 0.20.0`、冻结契约 `content-asset-contract.json` |
| 资产线 | `1d-art-pipeline` | **MiniMax**（用户互换后） | 255 张 PNG（32 武将 × 3 + 77 技能 × 2 + 5 fallback）、零依赖管线、manifest、八项校验、AI 美术接入（就绪未产出，见已知问题） |
| 客户端线 | `1b-client-shell` | Claude | 1b-1 WS 状态机 + 网络状态条；1b-2 真实战报回放（1071/1072）；1b-3 战斗表现层 v2 事件（护盾/能量/行动条/换位/叠层） |

三线相对 `fdb8d2b` 无文件交集，git 合并零冲突。

> 归属说明：`docs/阶段1内容与资产并行任务.md` 原文为 MiniMax=内容 / WorkBuddy=资产，用户下发时互换，本报告与提交信息均按实际执行者记录。

## 2. 集成门禁

| 门禁 | 命令 | 结果 |
|---|---|---|
| 服务端全量 | `cd serve && mvn -q test` | **456 / 456，0 失败 0 错误**（较上次集成 436 增加，含 `ContentV1Test` 7 项） |
| 资产校验 | `node tools/asset-pipeline/validate-assets.cjs` | **7/7 通过**；读取冻结契约（正式）；唯一 WARN=全部为程序化占位图（预期） |
| 客户端 | `cd app && npm ci && npx vitest run` | **52 passed / 6 skipped** |
| 质量实验室 | `node lab/runners/run-all.cjs` | **6/6**（checksum 341ms / negative / parity / replay / performance / release） |
| Web 构建 | CocosCreator 3.8.8 `--build web-mobile` | **exit 36（成功）**，产物 12MB，`assets/role`、`assets/skill` 两个 bundle 均在 |

## 3. 集成时的清理

1. 移除资产线误提交的 `tools/asset-pipeline/__pycache__/*.pyc`（构建产物不入库）。
2. 内容线的冻结契约自动接管资产线此前的 `provisional` 契约：资产校验器已按「非 provisional 即跳过」规则读取正式契约且全绿，两线 ID 口径一致（32 roleId / 79 skillId，其中 77 个技能已装配资产）。

## 4. 已知问题与遗留

1. **AI 正式美术未产出**：MiniMax 已接入 `gen-ai-art.cjs` 全链路，但 matrix `generate_image` 因账号无付费额度整批 `err 402`。额度到位后按 1d-1 报告 §1.2 一条命令切换，客户端零改动。
2. **客户端尚未消费 `asset-manifest.json`**：武将/技能页仍无图标展示，属下一工作包（联调验收 #7/#8）。
3. **实验室 fixtures 仍是 v1 快照**：v2 扩展事件（护盾/能量/行动条/换位）fixture 样例待补，`1b-3` 已支持播放但实验室无归档证据。
4. **性能数据**：客户端 12 单位 60FPS 仍是 NO_DATA（B4 收尾项）。
5. 模拟器真机验证针对 A/C 线集成时状态；本次三线合入后未重跑模拟器端到端（web 构建已验证，Android 重出包列入阶段 1 收尾）。

## 5. 是否阻塞下一步

不阻塞。`main` 可直接作为阶段 1 收尾与阶段 2 开发基线。
