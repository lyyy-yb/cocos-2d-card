# 1b-5 Prefab 样板迁移（Lobby/Battle → UIManager + Prefab）

- 结论：**完成**。两页迁到 `UIManager`（main/full 层）+ 生成式 Prefab，模拟器全流程验证通过（视觉与交互与代码版等价，战斗校验通过、返回无残影）。
- 分支：`1b-client-shell`
- 环境：AVD sg_test + Fake Gateway

## 1. 样板约定（阶段 2 新页面一律沿用）

| 层 | 内容 | 谁维护 |
|---|---|---|
| `*.prefab` | 静态骨架：节点结构/尺寸/锚点/静态文本/按钮语义（**只含引擎组件，不挂自定义脚本**） | 管线生成 → 阶段 3 美术在编辑器里换肤 |
| View 类（UIBase 子类） | 动态数据、行为、列表构建；按**节点名**绑定（`tab:<code>` 页签、`btn:<action>` 动作、`getChildByPath` 静态 Label） | 代码 |

- **prefab 生成器**：`tools/prefab-gen.cjs`（声明式 spec → 3.8 序列化 JSON + 固定 uuid meta；CLI 环境无编辑器，prefab 全部生成式）。spec 文件：`tools/prefab-spec-lobby.cjs` / `prefab-spec-battle.cjs`；产物 `app/assets/bundles/ui/prefabs/ui-lobby|ui-battle.prefab`。
- **装载**：`ui/framework/PrefabSupport.ts`——`preloadPrefabs('ui', [...])` 启动期预载 → `instantiatePrefab(name)` 同步实例化（UIManager 的 `build` 是同步签名）→ 控制器 `bindSkeleton()` 绑定 + `init(params)` 收参。
- **路由**：App 懒初始化 `ensureUi()`（首次进大厅时 init 层容器 + 预载 + 注册 `lobby`（main 层/always）与 `battle`（full 层/none））；`showLobby` → `uiManager.open('lobby')`；`fight` → `uiManager.open('battle')`，返回 `close('battle')`。

## 2. 踩坑记录（生成式 prefab 的三颗雷）

1. **`make()` 不含 Graphics**：`fillRect` 需节点上有 Graphics，纯 make+fillRect 静默不画——底色全丢。修复：`bg.addComponent(Graphics)` 后再 fillRect。
2. **名字查找 ≠ 路径查找**：`findByName('header/power')` 永远找不到（名字 vs 路径）——静态 Label 更新改用 `root.getChildByPath(path)`。
3. **build/init 时序**：`bindSkeleton`（build 里调）先于 `init`，读 `this.result.stageId` 直接 TypeError——标题填充挪到 init。（此前一版 catch 吞了异常只 toast 2 秒，logcat 无痕迹，定位靠补 `console.error`。）

## 3. 验证（模拟器实测）

| # | 项 | 结果 |
|---|---|---|
| 1 | 大厅视觉等价（header 面板底/战力/钱包动态 Label/5 tab/战报钮/背景） | ✅ |
| 2 | `tab:hero` 点击切换 + 图标上屏 | ✅ |
| 3 | 战斗打开（full 层）：6 单位/血条/飘字/施法提示/行动条/速度与跳过钮 | ✅ |
| 4 | 跳过 → 结算面板（胜利/奖励/**战报校验通过**/返回） | ✅ |
| 5 | 返回 → 大厅，full 层销毁干净无残影 | ✅ |
| 6 | 客户端 vitest | 58 passed / 6 skipped |

## 4. 已知问题与移交

1. **战斗标题 label 空**（fixture stageId 与真实 stage 表口径未对齐，`stageName` 查不到 term）——随 2c-2 真实录制 fixtures 自然消失；
2. 迁移后 `LobbyScreen.ts`/`BattleScreen.ts` 旧文件仍在（未被引用），计划下一轮删除（ReplayScreen/PlotScreen 暂保持代码构建，属 full/tip 短生命周期页，Prefab 化收益低）;
3. 阶段 2 新页面模板：复制 `tools/prefab-spec-*.cjs` + View 类骨架即可，UIManager 路由在 `App.ensureUi` 注册。
