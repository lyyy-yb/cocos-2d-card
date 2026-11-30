# 2c-wave5-1 · Spine 四肢分层量产（5 将先行 → 30 将全量）

- 分支：`2c-wave5`（基线 main `9ea5245`）
- 日期：2026-11-30
- 上游：`doc/reports/2c-wave4b-2-Spine肢体分层预研.md` 路线 B（整图抠件）
- 边界：不改 `app/**`、`serve/**`；未装 Spine 编辑器；新资产落在 `doc/assets/spine-limb/`，不进现有 `spine-demo` bundle。

## 1. 结论

先行 5 将与 30 将全量均通过：每将 12 槽、7 动作、官方 Spine 3.8 解析器全命中。切件自动化良品率 100%（先行 5 将 60/60，30 将 360/360），可以推全量；按任务书已完成 30 量产，分 3 批出报告。

真正接入挥臂/摆腿动画仍需服务端/客户端另行接入 12 槽骨架；本轮只完成资产层与骨架层，现有 30 将 bundle 不变。

## 2. 路线与产物

沿用 PoC 推荐的**整图抠件**路线，原因不变：确定性、画风同源、无额外出图开销。提示词直出仅作为新姿态补件备用，本轮未用于量产。

每将输出 12 张透明件：

- 基础 4 槽：`lower`、`torso`、`head`、`weapon`（武器复用既有切件）。
- 四肢 8 槽：`upper_arm_l/r`、`forearm_l/r`、`thigh_l/r`、`shin_l/r`。
- 骨架：`skeleton.json` + `skeleton.atlas`（3.8.75 位置式 atlas 格式）。
- 元数据：`build-meta.json`；姿态预览：`preview-{idle,attack,skill,hit,die,cast_win,enter}.png` + `preview-sheet.png`。

动作由 4 个扩到 7 个：`idle`、`attack`、`skill`、`hit` 之外新增 `die`、`cast-win`、`enter`。

## 3. 先行 5 将

| 角色 | 姓名 | 职业 | 骨骼 | 槽位 | 动作 | 切件 |
| --- | --- | --- | --- | --- | --- | --- |
| 10001 | 关羽 | GUARD | 15 | 12 | 7 | 12/12 |
| 10002 | 张飞 | WARRIOR | 15 | 12 | 7 | 12/12 |
| 10004 | 诸葛亮 | STRATEGIST | 16 | 12 | 7 | 12/12 |
| 10007 | 司马懿 | STRATEGIST | 16 | 12 | 7 | 12/12 |
| 10011 | （新将） | SUPPORT | 16 | 12 | 7 | 12/12 |

- 批次报告：`doc/assets/spine-limb/batch-5-lead.json`
- 耗时：13.2 秒（切件 + 建骨 + 验证，5 将）
- 良品率：60/60 = 100%
- 官方解析器：5/5 通过

## 4. 30 将全量（分 3 批）

| 批次 | 角色 | 切件 | 耗时 | 官方解析器 |
| --- | --- | --- | --- | --- |
| batch1 | 10011~10020 | 120/120 | 25.5s | 10/10 |
| batch2 | 10021~10030 | 120/120 | 25.6s | 10/10 |
| batch3 | 10031~10040 | 120/120 | 25.2s | 10/10 |

批次报告：`doc/assets/spine-limb/batch-batch1.json` / `batch-batch2.json` / `batch-batch3.json`。

全量验证日志：`doc/reports/spine-limb-verify-all.txt`（34 将逐行 `[verify-limb]`，结论 12 槽 / 7 动作 / 全命中）。

## 5. 单将增量耗时与良品率

| 阶段 | 先行 5 将 | 30 将量产 |
| --- | --- | --- |
| 切件 + 预览 | 约 1.3~3.0 秒/将 | 约 1.4~3.0 秒/将 |
| 建骨 + atlas + 元数据 | < 0.1 秒/将 | < 0.1 秒/将 |
| 官方 3.8 解析验证 | 约 1 秒/将 | 约 1 秒/将 |
| **全链路** | **2.6 秒/将** | **2.5 秒/将** |

- 自动良品率：先行 60/60，全量 360/360，合计 420/420 次件检通过。
- 唯一角色数：34（10001、10002、10004、10007 + 10011~10040）；10011 同时参与先行批与 batch1，因此两次批次件检合计 420 而非 408。
- 良品判据：每件 alpha 非空、覆盖率 0.4%~92%、alpha bbox 有效。

## 6. 质量说明

1. **体型自适应**：按 `role.json.profession` 选 general / strategist 切件框；对长兵、羽扇等把 bbox 撑宽的整图，用上半身 x 范围代表身体宽度。
2. **自适应分段**：上臂/前臂、大腿/小腿按实际 alpha 内容中点切分并留 6% 重叠，避免斜臂角色切出空件。
3. **已知限制**：静态姿态预览是脚本旋转贴图，不等同于真实骨骼形变；接入运行时仍需逐将微调 pivot / 旋转中心。手部高光处可能有少量白洞，不影响骨骼装配。
4. **编辑器**：本轮未装 Spine 编辑器。触发条件仍按样品报告 §6——只有网格形变 / 精细蒙皮 / 立绘级动画成为硬需求时再考虑。

## 7. 证据索引

- 切件脚本：`tools/asset-pipeline/spine/cut-limbs-full.py`
- 建骨脚本：`tools/asset-pipeline/spine/build-spine-limb.cjs`
- 批量编排：`tools/asset-pipeline/spine/batch-spine-limb.cjs`
- 验证脚本：`tools/asset-pipeline/spine/verify/verify-limb-spine.cjs`
- 总览图：`doc/assets/spine-limb/preview-all-34.png`
- 验证日志：`doc/reports/spine-limb-verify-all.txt`
