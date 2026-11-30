# 2c-wave4-2 · Spine 30 将量产

- 分支：`2c-wave4`（基线 main `2c661fc`）
- 日期：2026-11-30
- 授权：用户拍板「启动 30 将量产」；沿用样品报告 `2c-spine-1` 的「不装 Spine 编辑器」结论。
- 状态：✅ 30 将全链路完成；34 将 bundle 已完成 Creator 构建与上屏验证；全门禁绿。

---

## 1. 结论

| 项 | 结果 |
| --- | --- |
| 正式量产范围 | 10011~10040，共 **30 将** |
| AI 整图 | 60 张（30 将 × 全身 A-pose + 武器图），失败 **0**，耗时 **24.8 分钟** |
| 切件 / 建骨 / 校验 / 装包 | 30 将全链路 **EXIT=0**，耗时 **2 分 12 秒** |
| bundle 角色数 | **34**（10001、10002、10004、10007 + 10011~10040） |
| art-registry 登记 | `spine-demo/**` 共 **204** 项（34 将 × 6 资产） |
| Creator web-mobile 构建 | **exit 36（成功码）**，构建耗时 **52 秒** |
| 构建产物骨架条目 | `spine-demo/config.json` 中 `sp.SkeletonData` **34** 条 |
| 浏览器上屏 | `loaded 34/34 failed: none`，控制台无运行时错误 |
| lab `run-all` | **16/16** 全绿 |
| `validate-assets` | 七项检查全通过 |

正式报告与证据：本报告、`doc/assets/spine/screen-spine-34-idle.png`。

---

## 2. 授权边界与代码口径

- 本轮仅授权 Spine 量产；`app/**` 业务代码未提交任何改动。
- 上屏验证期间临时改写 `app/assets/scripts/ui/demo/SpineDemo.ts` 为 34 将网格演示页，**验证后已从 HEAD 还原**。
- Creator 构建会重写 `ui-lobby.prefab`、`ui-lobby.prefab.meta`、`engine.json` 的换行/序列化内容；这些**非业务副作用已全部还原**，不进入提交。
- 生产配置 `const.payment.enabled` 全程保持 `0`；descTerm 联调所用临时服务端实例已关闭（见报告 1）。

---

## 3. 量产流水线

### 3.1 全链路脚本

```text
AI 整图（H3）
  → tools/asset-pipeline/spine/gen-spine-wholes.cjs
  → tools/asset-pipeline/spine/cut-pieces.py
  → tools/asset-pipeline/spine/build-spine.cjs
  → verify-spine.cjs + check-atlas-format.cjs + preview-render.py
  → tools/asset-pipeline/spine/install-spine.cjs
  → tools/asset-pipeline/validate-assets.cjs
```

编排入口为新增的 `tools/asset-pipeline/spine/batch-spine.cjs`，按 `role.json.profession` 选模板：

- `WARRIOR` / `GUARD` → `template-general.json`（15 骨）
- `STRATEGIST` / `SUPPORT` → `template-strategist.json`（16 骨）

### 3.2 执行记录

```bash
cd E:/youxiworkspace/game-2c-wave4

# 1) 30 将整图生成：60 张，0 失败，24.8 分钟
node tools/asset-pipeline/spine/gen-spine-wholes.cjs --from-prompts --concurrency 2 \
  $(seq 10011 10040 | tr '\n' ' ')

# 2) 30 将切件/建骨/校验/预览/装包/资产门禁：2m12，EXIT=0
node tools/asset-pipeline/spine/batch-spine.cjs $(seq 10011 10040 | tr '\n' ' ')
```

### 3.3 为量产做的两处管线修正

1. `gen-spine-wholes.cjs`：修复 `--concurrency 2` 的 `2` 被误识别为 roleId，导致报 `art-prompts 里找不到 role-2.png` 的问题。
2. `cut-pieces.py`：原 `WEAPON_TARGET_H` 只登记样品角色，批量跑到 10011 报 `KeyError`。改为按 `role.json.profession` 自动推导武器目标高度（武将/护卫 240，谋士/辅助 96），无登记项时回退查表。

---

## 4. 构建与上屏验证

### 4.1 Creator 构建

```bash
env -u ELECTRON_RUN_AS_NODE \
  "C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe" \
  --project "E:/youxiworkspace/game-2c-wave4/app" \
  --build "platform=web-mobile;debug=true;orientation=portrait"
```

- 结果：**exit 36（Cocos 成功码）**，build task 52 秒。
- `env -u ELECTRON_RUN_AS_NODE` 是必须的：宿主注入该变量会让 Creator 降级成纯 Node。
- 产物 `app/build/web-mobile/assets/spine-demo/config.json` 中统计到 `skeletonEntries=68`、`sp.SkeletonData=34`，与 bundle 角色数一致（68 = 34 条 atlas `cc.Asset` + 34 条 `sp.SkeletonData`）。

### 4.2 浏览器验证

本地静态服务托管 `app/build/web-mobile`，真实 Chromium 打开 `?demo=spine`，竖屏视口 720×1280：

```text
globalThis.__spineDemoStatus
= {"total":34,"loaded":[10001,10002,10004,10007,10011,...,10040],"failed":[]}
```

- 状态栏显示 `loaded 34/34 failed: none`。
- 34 个角色均以 idle 动作上屏，无 `LOAD FAIL`。
- 控制台无运行时错误；仅有预期的 `Unexpected screen orientation: 13` 警告（headless 视口方向探测）。
- 证据图：`doc/assets/spine/screen-spine-34-idle.png`。

> 验证说明：批量验证聚焦「34 套骨架全部可加载、可上屏、无失败」。四动作（idle/attack/skill/hit）的逐帧表现已由样品报告 `2c-spine-1` 覆盖，量产资产的动作齐全性由 `verify-spine` / `validate-assets` 静态门禁覆盖。

---

## 5. 门禁结果

| 门禁 | 结果 | 说明 |
| --- | --- | --- |
| `verify-spine.cjs` | 30/30 通过 | `@pixi-spine/runtime-3.8` 官方同源解析 |
| `check-atlas-format.cjs` | 30/30 通过 | Spine 3.8 位置式 `rotate → xy → size → orig → offset → index` |
| `preview-render.py` | 30/30 通过 | 六帧拼图与战斗尺寸预览帧生成 |
| `install-spine.cjs` | 30/30 通过 | 装包、meta 生成、registry sha256 刷新 |
| `validate-assets.cjs` | 全绿 | 七项检查；spine 专检 sha256 全匹配 |
| lab `run-all` | **16/16** | 新增 `check-descterm` 后从 15 扩到 16 |
| Creator web-mobile | exit 36 | 34 套 `sp.SkeletonData` 全部进产物 |
| 实机浏览器 | 34/34 loaded | failed 列表为空 |

---

## 6. 与样品结论的一致性

1. **不装 Spine 编辑器**：样品已证明「json + atlas + 切片 png 同名同目录」即可由 Creator 自动导入 `sp.SkeletonData`；本次量产沿用同一路径，未引入编辑器依赖。
2. **atlas 必须保持 3.8 位置式格式**：4.x 的 `bounds/offsets` 会被 spine-c 3.8 按位置误读导致附件丢失；量产脚本继续输出固定顺序属性。
3. **加载必须绕开带 type 的路径加载**：同名 json+atlas 会产生双 uuid，带 `sp.SkeletonData` 类型的加载会静默挂死；演示页继续从 `bundle.config.paths._map` 按 ctor 挑 uuid，走无 type 的 `assetManager.loadAny`。
4. **4 层 rig 局限不变**：仅 lower/torso/head/weapon 四槽挂贴图，15~20 骨层级保留但无肢体切片；动作表达限于躯干/头/武器，150px 战斗尺寸下剪影可辨。

---

## 7. 交付物索引

- 脚本：`tools/asset-pipeline/spine/gen-spine-wholes.cjs`、`batch-spine.cjs`、`install-spine.cjs`、`cut-pieces.py`
- 整图：`doc/assets/spine/wholes/`（本轮新增 60 张）
- 切件：`doc/assets/spine/pieces/<roleId>/`
- 骨架：`doc/assets/spine/<roleId>/`（skeleton.json / atlas / 切片 / preview / build-meta）
- bundle：`app/assets/bundles/spine-demo/<roleId>/`（34 个角色目录）
- 登记：`doc/assets/art-registry.json`（`spine-demo/**` 204 项）
- 证据：`doc/assets/spine/screen-spine-34-idle.png`
- 关联报告：`doc/reports/2c-spine-1-骨架样品.md`、`doc/reports/2c-wave4-1-1003数值定稿与descTerm联调.md`

---

## 8. 交接事项

- 客户端线仍需处理 `CommerceApi.list()` 与服务端 `{items, paymentEnabled}` 响应形状不一致的问题；本轮授权边界只覆盖 descTerm 服务端一行修复，未改 `app/**`（详见报告 1 §2.3）。
- Spine 后续若要做肢体动画或立绘级动画，需先补齐分层件生成能力或安装 Spine 编辑器；触发条件沿用样品报告 §6。
