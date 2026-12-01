# 第四批内容线交付报告（sg-4c-grid）

> 分支 `sg-4c-grid`，工作树 `E:\youxiworkspace\game-sg-4c`，基线 `1b7a24e`。
> 只提交本地：未推送、未合并、未改写历史。

## 1. 做了什么

按 `docs/三国模拟城池-任务书.md` 第四批「给 WorkBuddy 的提示词」完成 sg4c-1～sg4c-7；sg4c-8（数值重标定）因战斗轨未交付而阻塞，见 §3。

| 任务 | 提交 | 内容 |
|---|---|---|
| sg4c-1 | `ca57c62` | 网格探索契约定稿：9×12 网格、格子类型枚举、ExpeditionState v3、命令、可见性/移动/负重、种子约束、素材命名、记录结构。末尾留评审位。 |
| sg4c-2 | `6866bc8`、`0cb9abc` | 网格领域层：数据类型、`grid.ts` 纯函数（布局/视野/BFS 寻路/门槛/负重/可达性）、草药资源行、网格平衡常量、存档 v2→v3 迁移；会话命令 `moveTo/camp/useScroll/dropItem/gridView` 与网格战斗结算；11 条性质测试。 |
| sg4c-3 | `56096cb` | 重伤与草药：`recoverHero`、`setTactics`、战后重伤结算（防御式读战斗摘要）、全队重伤强制回城、行动间隔基准透传；7 条测试。 |
| sg4c-5 | `23e93f1` | 涿郡近郊单图：9×12 手工布置 18 格（入口/Boss/战斗/精英/事件/宝箱/矿点/草药/食材/任务点/门槛/隐藏）+ 种子扰动 + 6 事件池；100 个固定种子可达性与枚举合法性测试；兼容修复（`pendingGridCell` 区分网格战斗与线性推进）。 |
| sg4c-4 | `0941176` | 资源闭环与防死档：基础草药线（不消耗食物、不受停产影响）、应急救助（只补 1 人所需、不囤积）、重伤编队约束；4 条防死档验收测试。 |
| sg4c-7 | `973ec4d` | 本地验收记录：`GridLogEntry`、封顶 200 条、序列化导出、抉择计数；会话在移动/资源/回城/配置/战斗时挂钩记录；3 条测试。 |
| sg4c-6 | `1ee48a0` | 切片地图素材：本地 H3-Image 出图 13 张（9 格子图标 + 迷雾 + 3 道具），量化 webp（96×96 / 128×128 / 64×64，单张 2~5KB ≤ 60KB），资源清单 `sgcity-grid-assets.json` 与全套 `.meta`。 |

**兼容性设计**：不可改的集成测试（`sg-integration-adapter/save.test.ts`）依赖 `startExpedition/advanceNode/retreat/nodeBattle/settleBattle` 旧 API。本线以增量方式叠加网格能力，两套 API 共存于同一份 `GameState`：
- `ExpeditionState.mode` 区分线性（旧）与网格（新）远征；
- `pendingGridCell` 区分「moveTo 进入的网格战斗」（奖励进 carried）与「advanceNode 进入的线性推进」（奖励即时入仓）；
- 战斗格/事件格用 `nodeId` 引用现有 `map.nodes`，`nodeBattle/settleBattle/chooseEventOption` 完全复用，不改 `contract/`。

## 2. 门禁（`npm run check` 原文）

```text
> check
> npm run check:parse && npm run check:deps && npm run check:types && npm run test

> check:parse
[check-ts-parse] 61 个文件，0 条解析诊断

> check:deps
依赖方向门禁通过：61 个文件，0 违规

> check:types
类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）

 Test Files  26 passed (26)
      Tests  173 passed (173)
   Duration  2.16s
```

基线在改动前也是 140 测试全绿；本线新增 33 条测试（网格 11 + 重伤 7 + 单图 7 + 防死档 4 + 记录 3 + 版本断言调整），无断言方向放宽。`npm run check:size` 需要 `build/wechatgame` 产物，本线不做构建（归集成方 sg4b-6）。

## 3. 未决项（每条标 owner）

1. **sg4c-8 数值重标定（阻塞）** — owner：**Claude 战斗轨 + 集成方**。战斗轨 `sg-4a-battle-mech` 相对集成分支尚无提交，`contract/battle.ts` 的 `BattleSummary` 仍是旧形状（无 `downedCounts`/重伤名单），力速比与行动间隔基准也未按 sg4a-2 落地。按提示词「等 sg4a-1/2/4 合入后再重标定」，本线不基于旧引擎白调数值。战斗语义合入后需：重跑三条哨兵与测量表、给前后对照、重定义无头机器人手动策略、跑「连续两场败仗后草药够恢复」经济模拟。
2. **战后重伤结算的端到端测试** — owner：**内容线（战斗轨合入后）**。当前 `settleBattle` 已防御式读取 `downedAtEnd`/`downedCounts`，但摘要缺字段时会跳过结算；已有单测只验证了封顶口径与「缺字段不误伤」，待战斗轨交付真实摘要后补端到端用例。
3. **战术规则类型对齐** — owner：**内容线 + 集成方**。本线在 `domain/types.ts` 先声明 `TacticsRules`/`SkillTactic` 本地形状，`nodeBattle()` 以可选扩展字段透传；战斗轨 sg4a-0 在 `contract/battle.ts` 定稿后，需对齐字段名并把类型改为直接引用契约。
4. **契约评审** — owner：**集成方**。`doc/contracts/sgcity-grid.md` 末尾留了评审位，尚无评审结论。客户端轨已按该契约的命令名与素材名先行开发。
5. **回城卷轴道具** — owner：**客户端轨 + 集成方**。切片里 `useScroll()` 暂以 `silver ≥ 1` 作为「持有卷轴」判据并扣 1 银两。正式道具栏接线后应改为读道具实例（工坊产出），会话 API 不变。
6. **格子图标上屏** — owner：**客户端轨**。素材已装包到 `app/assets/bundles/config/grid/`，清单 `sgcity-grid-assets.json`；探索页需按 `gridView().cells` 的 `type` 取对应图标。
7. **食物为零停产规则** — owner：**内容线 + 集成方**。计划 §3.7 要求「食物为零时普通生产线停止」，但现有收菜实现未按此口径；本线只加了不受影响的基础草药线，未改其他资源的停产逻辑，以免破坏不可改的集成测试基线。需协调后在集成分支统一处理。

## 4. 给客户端线的须知

- **网格契约**：见 `doc/contracts/sgcity-grid.md` §4～§6。`ExpeditionState v3` 新增 `pos/visible/carried/secured/rations/camps/load`；`mode='grid'` 为网格远征。
- **页面要调的命令**：`gridView()` 拿探索快照（位置/粮草/负重/可见格内容）；`moveTo(x,y)` 点击移动（点远处按已探索最短路径逐格结算，返回 `path`/`forcedReturn`）；`camp()` 扎营；`useScroll()` 卷轴回城；`dropItem(key,amount)` 丢弃；`recoverHero(uid)` 恢复重伤；`setTactics(uid,rules)` 战前配置；`emergencyRelief()` 应急救助；`serializeGridLog()` 导出调试记录。
- **资源键**：城池资源新增 `herb`（草药，显示名「草药」）；`food` 显示名按计划改为「食物」（id 不变）；探索内 `carried` 含 `ingredient`（食材，不入城池资源栏）。
- **战斗进入**：`moveTo` 落在战斗/事件格时返回 `settlementKey`/`eventId`，页面照旧用 `nodeBattle()` → 播放 → `settleBattle()` / `chooseEventOption()`。`gridView().cells` 给出可见格内容供渲染。
- **素材取图**：`app/assets/bundles/config/sgcity-grid-assets.json` 的 `assets.<artId>.file` 是相对路径；格子图标 artId 为 `grid-battle/elite/event/chest/mine/herb/forage/boss/entry`，迷雾 `fog`，道具 `item-torch/scroll/tent`。全部 webp、已量化、含 `.meta`。
- **记录导出**：`serializeGridLog()` 返回逐行文本，设置页复制到剪贴板即可（sg4b-5）。

## 5. 给战斗轨的须知

- **需要的摘要字段**：`BattleSummary` 加 `downedAtEnd?: string[]`（战斗结束时仍重伤的单位 uid）与 `downedCounts?: Record<string, number>`（每单位被击倒次数）。内容线 `settleBattle` 已防御式读取：有字段则结算重伤（层数 = 被击倒次数封顶 3），无字段则跳过、不误伤。字段名如有变化请通知内容线对齐。
- **战术规则**：`nodeBattle()` 已把每个英雄的 `tactics`（技能 id → 规则）与 `baseActionIntervalTicks`（默认 30）以可选扩展字段塞进 `BattleInit`。sg4a-0 定稿后请按契约字段名接收；内容线会同步把本地 `TacticsRules` 类型改为引用契约。
- **数值偏斜**：本线**未做**数值重标定（等 sg4a-1/2/4 合入）。合入后战斗节奏会因重伤与新行动间隔改变，数值测试变红是预期的；内容线按 sg4c-8 处理，不放宽断言方向。

## 6. git log（相对集成分支）

```text
1ee48a0 feat(sg4c-6): 切片地图素材——本地出图 13 张/量化 webp/资源清单与 meta
973ec4d feat(sg4c-7): 本地验收记录——gridLog 封顶/序列化导出/抉择计数
0941176 feat(sg4c-4): 资源闭环与防死档——基础草药线/应急救助/重伤编队约束
23e93f1 feat(sg4c-5): 涿郡近郊单图——9x12 网格数据/事件池/100 种子可达性与兼容修复
56096cb feat(sg4c-3): 重伤与草药恢复——recoverHero/setTactics/战后重伤结算/全队重伤强制回城
0cb9abc feat(sg4c-2): 网格会话命令——moveTo/camp/useScroll/dropItem/gridView 与网格战斗结算
6866bc8 feat(sg4c-2): 网格领域层地基——数据类型/grid 纯函数/草药资源/存档 v2→v3 迁移
ca57c62 docs(sg4c-1): 网格探索契约定稿——9x12 网格/ExpeditionState v3/命令/可见性/种子约束/素材命名
```
