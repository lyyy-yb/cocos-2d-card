# 0b-5 UI 框架 完成报告

- 结论：**主体完成**；代码层验收通过（0b-5 时单测 40 passed / 5 skipped，web-mobile 构建成功）。浏览器 `?demo=ui` 已在 375×812 视口实测渲染通过：标题、红点=2、页签、开关、进度、倒计时、虚拟列表第 1~4 项与底部按钮均可见；浏览器实测抓出并修复了 `UiDemo` 漏 import `Label` 的运行时错误。逐个手势/层级栈人工点验仍待做；Prefab 序列化文件按任务书列为编辑器手工项。
- 执行人：Claude（代 Codex）；分支 `0b-client`。

## 改动清单

| 文件 | 内容 |
|---|---|
| `app/assets/scripts/ui/framework/UIManager.ts` | 七层管理（scene/main/full/popup/tip/guide/net）、路由注册（重复注册抛错）、main 互斥、full/popup 栈与 closeTop、模态遮罩（点遮罩关顶）、visible/always 缓存复显、toast（2s 自动销毁）。节点显隐用 Cocos 3.x `node.active`（不用旧版 `setActive`）。 |
| `app/assets/scripts/ui/framework/UIBase.ts` | 页面基类：init/onShow/onHide/destroy 生命周期、清理契约（onCleanup/delay/bindRedDot 统一回收）、`bindText` 词条占位、`applySafeArea`（用 `sys.getSafeAreaRect()` + `view.getVisibleSize()` 同设计分辨率单位计算 inset，避免物理像素错配）、`formatTerm`。 |
| `app/assets/scripts/reddot/RedDotTree.ts` | 引擎无关红点树：叶子本地覆盖 + 服务端权威快照、父节点=子节点求和、脏标记向上冒泡、调度器统一 flush、attach 即时回放、listener 重入安全。 |
| `app/tests/reddot-tree.test.ts` | 10 个红点单测（求和/无变化不脏/调度刷新/服务端覆盖/布尔归一化/退订/重入/清本地恢复）。 |
| `app/assets/scripts/ui/widgets/GWidgets.ts` | 灰模组件：RichText / ProgressBar / Toggle / Tab / CountDown / Image 占位。进度条改宽 + 左对齐位置同步，不再用 anchor 技巧。 |
| `app/assets/scripts/ui/widgets/RedDotView.ts` | 红点视图：数字角标渲染，0 隐藏，>99 显示 99+。 |
| `app/assets/scripts/ui/widgets/GList.ts` | 虚拟列表：可视区 ±1 行节点池、滚动回收复用、setTotal/showIndex、delta 滚动接口（web 滚轮 / 原生触摸由宿主输入层调用）。 |
| `app/assets/scripts/ui/widgets/index.ts` | 组件出口。 |
| `app/assets/scripts/ui/demo/UiDemo.ts` | 浏览器/Android 共用的灰模验收页（`?demo=ui` 进入）：页签、开关、进度、倒计时、红点（本地+服务端两种来源）、60 行虚拟列表、层级栈、模态弹窗、toast、缓存复显。 |
| `app/assets/scripts/Boot.ts` | 启动分流：`?demo=ui`（或原生 `globalThis.__UI_DEMO__=true`）直进验收页，绕过登录与服务端，验收不阻塞 0a。 |

## 验收结果

### 自动门禁（2026-11-27）

- `cd app && npx vitest run` → **6 个测试文件通过（1 CDN E2E 默认跳过），40 passed / 5 skipped**（其中红点树 10/10）。
- `"C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe" --project ... --build "platform=web-mobile;debug=true;orientation=portrait"` → **exit 36（Cocos 成功码），build Task Finished in 8s**。构建产物 `main/index.js` 含 UiDemo/UIManager/UIBase/RedDotTree/GList/GWidgets/RedDotView 全部模块。
- 引擎源码核对：`sys.getSafeAreaRect()` 存在（3.8.8 `cocos/core/platform/sys.ts`），返回值为设计分辨率坐标；UIBase 用 `view.getVisibleSize()` 同尺度计算，避免误用 `screen.windowSize` 的物理像素。

### 任务书逐条对照

| # | 验收项 | 结果 |
|---|---|---|
| 1 | UIManager 层级/栈/遮罩/缓存策略 | ✅ 代码实现 + demo 四页覆盖；人工点验待做 |
| 2 | UIBase lifecycle/bindText/bindRedDot/安全区/自动解绑 | ✅ 代码 + 单测覆盖红点绑定；bindText 当前只 zh-CN 预留钩子 |
| 3 | 10 个灰模组件 | ✅ button/text/image 在 `Ui.ts`，rich/progress/toggle/tab/reddot/countdown/list 在 widgets；纯色 Graphics + Label |
| 4 | RedDotTree 脏标记/服务端优先 | ✅ 10/10 单测 |
| 5 | 浏览器 demo 页演示全部交互 | 🟡 375×812 视口 `?demo=ui` 渲染通过（标题/红点/页签/进度/倒计时/列表/底部入口可见，无运行时报错）；手势与层级栈仍需人工点验。Android 同页等 0b-6 出包后点验 |
| 6 | Prefab 手工清单 | 见下 |

### 负向用例

- 同路由重复 `register` → 抛错（UIManager `register`）。
- 未注册路由 `open` → 抛错（UIManager `open`）。
- 红点：服务端快照覆盖本地覆盖后值变化触发回调；值未变不标脏（reddot-tree 单测 2/5/8）。
- 进度条 `setProgress(-1/2)` 钳制到 0~1；虚拟列表 `onScroll` 到边界不再移动。
- 构建负向：本轮修复了 `GWidgets` 缺 `EventTouch` import、`RedDotView` 用旧版 `setActive`、`UIBase` 安全区物理像素错配三处；修复后构建与测试均通过。

## 需人工/编辑器操作清单

1. 浏览器打开 `http://localhost:8099/?demo=ui`（需本地静态服务在 8099 端口运行；或任意静态服务器托管 `app/build/web-mobile` 后带 `?demo=ui`）。
2. 依次点验：页签切换、声音开关、进度 +10%、红点 +1 / 服务端快照=1、虚拟列表 ▲▼/跳到第40项/拖动、打开功能页→再压一层→closeTop 两次、打开弹窗→点遮罩关闭、Toast、关闭本页(2s后复显)。
3. Prefab 序列化（任务书要求，非阻塞）：灰模组件全部代码构建，当前无 `.prefab`；下阶段美术/编辑器阶段由人工在编辑器挂节点或写编辑器插件生成，接口不变（`ViewDef.build` 只需换成 load prefab + attachRoot）。
4. 原生验收：0b-6 Android 出包后在 `application.js` 设 `window.__UI_DEMO__ = true`（或用调试入口）进同页。

## 未决问题 / 需要协调的点

- `bindText` 的多语言事件当前无订阅者（只 zh-CN，决策锁定），钩子已留。
- 虚拟列表的触摸滚动由 `onScroll(delta)` 接宿主输入；web 用 `TOUCH_MOVE`，原生需确认触摸 delta 方向（若相反改一处符号即可）。
- 灰模 toast 用 `setTimeout` 2s，与 UIBase.delay 不同（UIManager 级生命周期），对象池留 P1。
- CDN 上 manifest 仍是 v0.16.0 的旧构建；本轮 UI 代码进主包（不可热更），要等下次构建产物上传才生效。
- 0b-2 收尾（Boot 接 HotUpdater.check + 浏览器真链路）与 0b-6 Android 仍待做，本任务不含。
