# 2c-wave4b-2 · Spine 肢体分层能力预研（关羽 1 将 PoC）

- 分支：`2c-wave4b`
- 日期：2026-11-30
- 状态：✅ 两条路线均产出可用部件；不阻塞主线，未改 `app/**` 与既有 30 将 Spine 产物。
- 背景：样品/量产报告 `2c-spine-1`、`2c-wave4-2` 的固定结论——当前只有 lower/torso/head/weapon 四槽挂贴图，15~20 骨层级保留但无肢体件，挥臂摆腿做不了。

## 1. 目标与范围

验证「整图 → AI 分层出四肢件」的可行路线，出关羽（10001）1 将 PoC，给结论与单将增量耗时。
只做资产层预研与静态预览，**不改 skeleton 模板、不改 SpineDemo、不改 30 将已装包资产**。

## 2. 路线 A：提示词直出四肢件

脚本：`tools/asset-pipeline/spine/gen-limb-prompt-poc.cjs`
输出：`doc/assets/spine-poc/10001/prompt-route/{arm-l,arm-r,leg-l,leg-r}.png`、`pieces-sheet.png`

提示词策略与样品阶段「按件出图 27 件全废」不同：

- 每次只描述**一整条肢体**（肩→手 / 大腿→靴），不再拆成护肩、护臂、手掌等碎片；
- 负向约束写死「不要躯干/头/武器/另一条肢体/背景/文字」；
- 复用关羽视觉签名（墨绿战袍、金龙护臂、绿金护膝）。

结果：

| 项 | 结果 |
| --- | --- |
| 出图 | 4/4 成功，2 并发，**1.1 分钟** |
| 单件效果 | 均为独立手臂/腿，白底干净，无明显躯干或多余肢体 |
| 问题 | 腿部上端被裁边、左右护甲细节不完全对称、白底需再做透明化 |
| 适用性 | 可作新姿态/新动作的补件来源，但需要出图后处理与风格抽检 |

结论：**提示词路线本次可用**，样品阶段的失败不是路线本身不可行，而是当时把「部件」拆得过碎、提示词约束不足。

## 3. 路线 B：整图抠件

脚本：`tools/asset-pipeline/spine/cut-limbs-poc.py`
输出：`doc/assets/spine-poc/10001/mask-route/{arm-l,arm-r,leg-l,leg-r}.png`、`pieces-sheet.png`、`preview-limb-pose.png`、`preview-limb-only.png`、`manifest.json`

做法：从 `doc/assets/spine/wholes/10001-full.png` 的 A-pose 整图中，按框选 + 多边形掩码 + 边框连通白底抠除，生成四张带 alpha 的透明 PNG；再用 PIL 将四件分别旋转 ±25°/±10° 输出预览帧。

| 项 | 结果 |
| --- | --- |
| 自动抠件 | 4/4，**235 ms**（单将脚本耗时） |
| 透明背景 | 已生成 alpha，护甲内部高光保留 |
| 画风一致性 | 与整图/现有四槽切件逐像素同源，无色差 |
| 问题 | 手部高光处有少量白洞；接入真实骨骼时仍需逐将调 pivot 与旋转中心 |

结论：**整图抠件是本波推荐的量产路线**——确定性、画风零漂移、无需额外出图开销。

## 4. 证据解读

- `prompt-route/pieces-sheet.png`：四件提示词直出图并排，可看到独立成件但风格/裁边有差异。
- `mask-route/pieces-sheet.png`：四件透明抠图并排，与原立绘完全同源。
- `mask-route/preview-limb-only.png`：四件独立旋转后的姿态，证明肢体可作为独立贴图驱动。
- `mask-route/preview-limb-pose.png`：叠在现有 A-pose 切件上的效果；原底图四肢未挖空，所以有重叠，属于预览展示方式，不代表最终骨架结构。

## 5. 单将增量耗时

| 阶段 | 提示词路线 | 整图抠件路线 |
| --- | --- | --- |
| 自动出图/抠件 | 1.1 分钟（4 图，2 并发） | 0.3 秒（已有整图） |
| 透明化 / 裁切 | 需补做（约 1 分钟自动化） | 已含 alpha |
| 人工 pivot / 旋转中心 / 质量抽检 | 2~4 分钟 | 2~4 分钟 |
| **单将增量（估）** | **约 3~5 分钟** | **约 2~4 分钟** |

30 将若接入肢体件，纯自动部分增量可忽略（抠件脚本 <10 秒总量），主要成本在逐将 pivot/遮罩人工校验，约 1~2 小时。

## 6. 结论与建议

1. **两条路线都可行**；推荐以「整图抠件」为默认，「提示词直出」作为新姿态补件与整图不可用时的备用。
2. 下一步若要真正做挥臂/摆腿动画，需要把现有模板从 4 槽扩到 8 槽（新增 arm-l/arm-r/leg-l/leg-r）并重做 skin/attachment 绑定；这部分属于骨骼模板改造，本轮未动。
3. **是否装 Spine 编辑器：仍按样品报告 §6 触发条件，暂不装**。本 PoC 已证明资产层可用脚本解决；只有当「网格形变 / 精细蒙皮 / 立绘级动画」成为硬需求时再触发。
4. 本轮预研不阻塞波 4b 出表主线，现有 30 将 Spine 资产与 bundle 保持不变。

## 7. 产物索引

- 脚本：`tools/asset-pipeline/spine/gen-limb-prompt-poc.cjs`、`tools/asset-pipeline/spine/cut-limbs-poc.py`
- 提示词路线：`doc/assets/spine-poc/10001/prompt-route/`
- 抠图路线：`doc/assets/spine-poc/10001/mask-route/`
- 关联报告：`doc/reports/2c-spine-1-骨架样品.md`、`doc/reports/2c-wave4-2-spine-30将量产.md`
