# 2c-spine-1 · Spine 骨架样品

- 分支：`2c-spine-spike`（基于 `2f5f2e0`）
- 日期：2026-11-29
- 状态：✅ 全部完成（运行时结论 / 两套样品 / 4 动作 / 演示页上屏截图 / validate-assets spine 校验 / 量产方案）
- 拍板依据：阶段 2 计划 v1.7 §7「Spine 骨架样品」——AI 立绘 + AI 骨骼，不外包、不买外部服务、不装 Spine 编辑器

---

## 1. 运行时结论

| 项 | 结论 |
| --- | --- |
| Creator 版本 | 3.8.8（app/package.json） |
| 内置 spine 版本 | **3.8**（`engine/cocos/spine/lib/spine-version-3.8.ts` `SPINE_VERSION='3.8'`），同一运行时另有 4.2 支持 |
| 3.8 实现形态 | **emscripten 编译的 spine-c 3.8**（wasm 优先、asm.js 回退，二者同一套 C++ 逻辑；`nativeCodeBundleMode` 只影响编译目标，不影响解析行为） |
| 最小资产组合 | `skeleton.json` + `skeleton.atlas` + 切片 png，同一目录、同名配对 → 自动导入 SkeletonData，**无需 Spine 编辑器** |
| 演示页 | `?demo=spine` 直进（`Boot.ts` 路由 + `SpineDemo.ts`），sp.Skeleton 播 idle，按钮切 attack/skill/hit |

### 1.1 踩坑与规避（重要，量产必须遵守）

1. **atlas 必须用 Spine 3.8 位置式格式**：region 属性按固定顺序 `rotate → xy → size → orig → offset → index`（值带空格）。Creator 的 C++ 运行时**按位置解析**，不按键名匹配；spine 4.x 风格的 `bounds/offsets` 会被误读并中止解析（本包初版即栽在这里：region 全 miss、附件只剩 2/4、屏上不渲染）。加 `pma` 行、删 `format/repeat` 行、页属性后加空行都会直接解析失败。
2. **json 与 atlas 同名导入后路径双 uuid，带 type 的加载静默挂死**：`10001/skeleton` 下同时挂 atlas 的 `cc.Asset` 与 json 的 `sp.SkeletonData` 两个 uuid；`bundle.load(path, sp.SkeletonData)` / `loadDir` / `loadAny({type})` 全部复现静默挂死（wasm 与 asm.js 均复现），只有**不带 type 的 uuid 加载**正常。`SpineDemo.ts` 的规避：从 `bundle.config.paths._map[path]` 按 ctor 挑出 SkeletonData 的 uuid，走 `assetManager.loadAny({uuid, bundle})`。
3. 诊断期间用 `@pixi-spine/runtime-3.8`（官方 spine-ts 3.8 规范）在 Node 里做了同源解析验证（`tools/asset-pipeline/spine/verify/verify-spine.cjs`）：骨架/槽位/皮肤/region/动画全命中，证明 JSON+atlas 本身合规、问题在运行时格式代际——修复后同样通过。

## 2. 样品与截图

### 2.1 样品清单

| 体型 | 将领 | 骨骼 | 槽位 | 动作 | 资产位置 |
| --- | --- | --- | --- | --- | --- |
| 神将 | 10001 关羽 | 15 根 | lower/torso/head/weapon | idle/attack/skill/hit | `doc/assets/spine/10001/`，bundle `app/assets/bundles/spine-demo/10001/` |
| 谋士 | 10004 诸葛亮 | 16 根 | 同上 + robe 骨 | 同上 | `doc/assets/spine/10004/`，bundle 同口径 |

- 切片件：`doc/assets/spine/pieces/<roleId>/`（整图横切 4 件 + `slices-manifest.json` 尺寸/锚点）
- 原图：`doc/assets/spine/wholes/`（AI 全身 A-pose 白底立绘 + 武器商品图，H3 通道产出）
- 生成脚本：`tools/asset-pipeline/spine/`（`gen-pieces.cjs` 失败路线留证 / `cut-pieces.py` 整图切件 / `build-spine.cjs` 建骨+atlas / `preview-render.py` 脚本预览 / `verify/` 校验）
- 两套体型模板：`template-general.json`（15 骨）/ `template-strategist.json`（16 骨，多 robe），含 anim 参数；骨骼层级保留双臂双腿全骨架，当前只有 4 个切片槽位挂贴图（见 §4 局限）

### 2.2 上屏截图（Creator 真机引擎，web-mobile 构建 + Chromium）

原尺寸 300px 展示（`doc/assets/spine/`）：

| 动作 | 截图 |
| --- | --- |
| idle（呼吸循环） | `screen-spine-10001-idle.png` |
| attack（0.3s 突刺帧） | `screen-spine-attack.png` |
| skill（0.4s 举刀帧） | `screen-spine-skill.png` |
| hit（0.1s 后仰帧） | `screen-spine-hit.png` |

- 截图方法：`py -m http.server` 服务 `app/build/web-mobile`，Chromium 打开 `?demo=spine`，按钮 click 事件切动作；为消除截图时机抖动，用 `setAnimation + trackTime=N + timeScale=0` 冻结在指定帧（与真实播放路径同一套动画数据，仅暂停时钟）。
- **战斗单位实际尺寸**：`screen-spine-battle-size.png`——同页 `setScale(0.5)` 得到 150px（BattleView `UNIT=150px` 槽位口径），两体型在槽位尺寸下轮廓/武器/配色可辨。
- 脚本预览帧（不依赖引擎，管线内自检用）：`doc/assets/spine/<roleId>/preview-{action}.png` 六帧拼图、`preview-battle-size.png`。

### 2.3 validate-assets spine 校验

`tools/asset-pipeline/validate-assets.cjs` 新增第 9 项（进入 run-all 门禁）：skeleton.json 可解析且 `spine` 版本 3.8.x、必需骨骼/切片槽位齐全、皮肤 attachment 齐全、四动作齐全且时间线包 `bones` 层、atlas 页与 png 尺寸一致；spine 文件 sha256 已登记 `art-registry.json`（来源 ai，第 8 项完整性覆盖）。**当前 7+spine 全绿，run-all 15/15 通过。**

## 3. 单将耗时（实测）

| 阶段 | 耗时 | 说明 |
| --- | --- | --- |
| 按件出图（失败路线） | ~7.6 分钟 | H3 对「只画其中一件」不服从，27 件 100% 全废，已弃用留证 |
| **整图出图（现行路线）** | **~1.5 分钟/将** | 全身 A-pose 白底立绘 + 武器商品图共 2 次 t2i 请求（并行可压到 ~25s） |
| 切件 + 建骨 + 预览 | **<1 分钟/将** | `cut-pieces.py` → `build-spine.cjs` → `preview-render.py` 全自动 |
| 校验 | <10 秒/将 | `verify-spine.cjs` + `check-atlas-format.cjs` + `validate-assets.cjs` |
| 上屏（首次含调试） | 本次会话 ~2.5 小时 | **不可量产化**：含 atlas 格式代际排障、加载挂死规避、演示页开发（均为一次性成本） |
| 上屏（量产复用） | 首次构建 ~2 分钟 + 每将 <5 秒 | 构建一次 web 包，浏览器批量截图 |

**单将从出图到过全部自动校验：约 2.5 分钟**（出图 1.5 + 切件建骨 1.0）。

## 4. 30 将量产方案

### 4.1 流水线（按上述现行路线，全自动部分无人工）

```
每将：t2i 全身立绘 + 武器图（H3，可 4 路并行）
  → cut-pieces.py 切件（去白底/横切/manifest）
  → build-spine.cjs 按体型模板产 skeleton.json + skeleton.atlas（3.8 位置式格式）
  → verify-spine + check-atlas-format + validate-assets（门禁）
  → 复制入 app/assets/bundles/spine-demo/<roleId>/
  → 一次 Creator 构建 → 浏览器批量上屏截图（30 将同页）
```

### 4.2 人工介入点（仅两处）

1. **立绘质量目检**：AI 出图质量不稳，抽检不合格单将重出图（预估 10%~20% 重出率）。
2. **切片错位抽查**：切片比例按体型模板固定，抽检头/躯干横切是否切脸（预估少数需调 `SLICES` 比例）。

### 4.3 预估总时长

| 项 | 估算 |
| --- | --- |
| 出图（30 将，H3 4 路并行，含 15% 重出） | ~30-40 分钟 |
| 切件+建骨+校验（全自动） | ~35 分钟 |
| 构建 + 上屏截图 | ~5 分钟 |
| 人工目检 | 30-60 分钟 |
| **合计** | **~2-2.5 小时 / 30 将** |

前置依赖：30 将需先过资产线契约（role manifest / art-registry 登记，`validate-assets` 现行机制直接复用）。

## 5. 已知局限

1. **4 层 rig 非解剖级**：当前只有 lower/torso/head/weapon 四个切片槽位挂贴图；15~20 骨的肢体骨架已在模板中保留，但没有肢体切片件可挂——肢体动画（挥臂摆腿）做不了，动作表达限于躯干/头/武器。等分层件生成能力（AI 分割抠件工具或按件出图模型改进）就位后，模板无需重做。
2. **按件出图路线对 H3 不可用**（27 件全废）：件件是完整半身像，模型无法理解「只画部件」指令；整图切件是当前模型能力下的稳定路线。
3. **仅 region attachment**：无网格形变、无皮肤切换、无 IK 约束，脚本生成的 JSON 只覆盖骨架/槽位/皮肤/动画四节。
4. **Creator spine 3.8 是 C++ 编译产物**：格式代际敏感（3.8 位置式 atlas）、加载路径有挂死怪癖，量产管线必须沿用本包的产出格式与加载方式（§1.1 两条规避已固化进脚本与演示页）。
5. 武器握持点（weaponGripFrac）为模板参数，逐将精调需人工确认握位贴合。

## 6. 是否值得装 Spine 编辑器

**结论：暂不装**（与 2f5f2e0 拍板一致）。样品已在真机引擎完整跑通「脚本生骨 → 引擎播放」，且装编辑器（买授权 + 人工 K 帧）与本波「AI 量产」路线冲突。触发安装条件（命中任一即装）：

1. 战斗尺寸效果不满意——150px 槽位下观感/剪影不达标，需要网格形变或精细蒙皮；
2. 单将精修 >15 分钟——人工调骨骼/切片的比例超过全自动收益；
3. 要做立绘级动画（转身/挥舞布料等 4 层 rig 无法表达的动作）。
