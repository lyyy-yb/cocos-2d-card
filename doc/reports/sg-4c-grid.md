# 第四批内容线交付报告（sg-4c-grid）

> 分支 `sg-4c-grid`，工作树 `E:\youxiworkspace\game-sg-4c`，基线 `1b7a24e`。
> 只提交本地：未推送、未合并、未改写历史。
>
> **例外：§7（sg4c-8 数值重标定）** 不在 `game-sg-4c` 做，而是在集成分支
> `standalone-wechat-sgcity`（`E:\youxiworkspace\game-sg`）上做——重标定必须同时看到
> 战斗轨与内容线两边的东西，只有在合入之后才成立。提交为 `ada76f1`。

## 1. 做了什么

按 `docs/三国模拟城池-任务书.md` 第四批「给 WorkBuddy 的提示词」完成 sg4c-1～sg4c-7；sg4c-8（数值重标定）在战斗轨合入集成分支后完成，见 §7。

| 任务 | 提交 | 内容 |
|---|---|---|
| sg4c-1 | `ca57c62` | 网格探索契约定稿：9×12 网格、格子类型枚举、ExpeditionState v3、命令、可见性/移动/负重、种子约束、素材命名、记录结构。末尾留评审位。 |
| sg4c-2 | `6866bc8`、`0cb9abc` | 网格领域层：数据类型、`grid.ts` 纯函数（布局/视野/BFS 寻路/门槛/负重/可达性）、草药资源行、网格平衡常量、存档 v2→v3 迁移；会话命令 `moveTo/camp/useScroll/dropItem/gridView` 与网格战斗结算；11 条性质测试。 |
| sg4c-3 | `56096cb` | 重伤与草药：`recoverHero`、`setTactics`、战后重伤结算（防御式读战斗摘要）、全队重伤强制回城、行动间隔基准透传；7 条测试。 |
| sg4c-5 | `23e93f1` | 涿郡近郊单图：9×12 手工布置 18 格（入口/Boss/战斗/精英/事件/宝箱/矿点/草药/食材/任务点/门槛/隐藏）+ 种子扰动 + 6 事件池；100 个固定种子可达性与枚举合法性测试；兼容修复（`pendingGridCell` 区分网格战斗与线性推进）。 |
| sg4c-4 | `0941176` | 资源闭环与防死档：基础草药线（不消耗食物、不受停产影响）、应急救助（只补 1 人所需、不囤积）、重伤编队约束；4 条防死档验收测试。 |
| sg4c-7 | `973ec4d` | 本地验收记录：`GridLogEntry`、封顶 200 条、序列化导出、抉择计数；会话在移动/资源/回城/配置/战斗时挂钩记录；3 条测试。 |
| sg4c-6 | `1ee48a0` | 切片地图素材：本地 H3-Image 出图 13 张（9 格子图标 + 迷雾 + 3 道具），量化 webp（96×96 / 128×128 / 64×64，单张 2~5KB ≤ 60KB），资源清单 `sgcity-grid-assets.json` 与全套 `.meta`。 |
| sg4c-8 | `ada76f1`（集成分支） | 数值重标定：打开重伤/排队/基准间隔三开关，周瑜 hp 43650 → 38000；修 `settleBattle` 空引用与 `autoFormation` 伤兵回流；手动策略重定义（攒大招打断蓄力 + 改一条战术规则）。详见 §7。 |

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

以上是内容线**自己工作树**的门禁（只有本线 + 基线）。合入集成分支、接上战斗轨之后的口径是 32 文件 / 212 用例，见 §7.8。

基线在改动前也是 140 测试全绿；本线新增 33 条测试（网格 11 + 重伤 7 + 单图 7 + 防死档 4 + 记录 3 + 版本断言调整），无断言方向放宽。`npm run check:size` 需要 `build/wechatgame` 产物，本线不做构建（归集成方 sg4b-6）。

## 3. 未决项（每条标 owner）

1. ~~**sg4c-8 数值重标定（阻塞）**~~ — **已解阻**，见 §7。战斗轨 `sg-4a-battle-mech`（`0329bad`）与内容线 `sg-4c-grid`（`85f5e25`）先后合入集成分支，两边文件集不相交、无冲突；重标定与三处修复在集成分支完成，提交 `ada76f1`。
2. ~~**战后重伤结算的端到端测试**~~ — **已补**。战斗轨合入后摘要带真实 `downedAtEnd`/`downedCounts`，端到端由三处覆盖：`sg-integration-headless`（每步恢复、重启不丢）、`sg-domain-economy-herb`（两场团灭各 4 人重伤 = 4 份草药）、以及 sg4a 侧 `sg-battle-downed`（摘要字段本身）。
3. ~~**战术规则类型对齐**~~ — **已对齐**。`domain/types.ts` 的 `SkillTactic.target` 三值改为与契约逐字一致（`lowestHp` / `currentTarget` / `backEnemy`），`battle-adapter` 直接映射为每单位的 `BattleTactics`，中间不再有翻译层；端到端由 `sg-domain-tactics-wire` 三段验证。
4. **契约评审** — owner：**集成方**。`doc/contracts/sgcity-grid.md` 末尾留了评审位，尚无评审结论。客户端轨已按该契约的命令名与素材名先行开发。
5. **回城卷轴道具** — owner：**客户端轨 + 集成方**。切片里 `useScroll()` 暂以 `silver ≥ 1` 作为「持有卷轴」判据并扣 1 银两。正式道具栏接线后应改为读道具实例（工坊产出），会话 API 不变。
6. **格子图标上屏** — owner：**客户端轨**。素材已装包到 `app/assets/bundles/config/grid/`，清单 `sgcity-grid-assets.json`；探索页需按 `gridView().cells` 的 `type` 取对应图标。
7. **食物为零停产规则** — owner：**内容线 + 集成方**。计划 §3.7 要求「食物为零时普通生产线停止」，但现有收菜实现未按此口径；本线只加了不受影响的基础草药线，未改其他资源的停产逻辑，以免破坏不可改的集成测试基线。需协调后在集成分支统一处理。
8. **打断的即时性被排入语义削弱** — owner：**客户端轨 sg4b-4（战术面板）+ 战斗轨**。张角的手动打断次数由重标定前的 3 次降到 1 次（§7.4）：排入语义下技能要等该单位下一次行动才出，玩家失去「按了立刻出」的即时性。张角蓄力 3 秒还吃得下，蓄力更短的 Boss 会吃不消。建议在战术面板给出「蓄力中：还剩 N 秒」的倒计时，让玩家有提前量；是否给带打断的技能开「立即结算」的例外，由战斗轨评估（会破坏力速比口径，不宜顺手动）。
9. **全自动也吃到了集火收益** — owner：**集成方**。机器人改了「打后排」之后，全自动通关步数由 46 步降到 30 步（§7.5）。方向没错（规则是玩家写的，全自动只是在执行规则），但「手动必须显著优于自动」这条设计意图的度量口径要重新定义：应比较「同一套规则 + 手动 / 不手动」，而不是「改了规则的自动 vs 没规则的手动」。计划 §2.1 的哨兵目前只覆盖 1 级无装备阵容，未覆盖成长期。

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

---

## 7. sg4c-8 数值重标定（前后对照）

> 在集成分支 `standalone-wechat-sgcity` 上采集，提交 `ada76f1`。
> 表里所有数字都是 `npm run check` 的 console 原文，未手改。

### 7.1 只改了一个数

`shared-config/sgcity/enemy.json`：`e0390`（周瑜）`hp` 43650 → **38000**（−12.9%）。其余 Boss 与节点数值一位未动。

为什么是周瑜：三开关（`lethalRule='downed'` / `manualQueue` / `baseActionIntervalTicks`）打开后，map-03 n07 Boss 在推荐等级 13、含第一轮锻造装备下由 **87.7s 胜** 变成 **86.2s 败**。先做归因实验：把 `manualQueue` 单独关掉仍然败，说明不是排队语义，而是重伤语义让英雄在周瑜二阶段站不住（倒地后不再输出，Boss 的 phase/fire 双段照样打满）。按 hp 扫描：

| 周瑜 hp | 结果 | 时长 | 手动次数 |
|---|---|---|---|
| 43650（原） | 败 | 86.2s | — |
| 40600 | 败 | 85.0s | — |
| **38000（采用）** | **胜** | **85.8s** | 21 |
| 35000 | 胜 | 72.6s | 18 |

取 38000：最接近重标定前 87.7s 的手感，且再往下会明显变软（72.6s 比原值还短，等于用降价掩盖语义变更）。

### 7.2 测量表 1 · 节点时长（推荐等级）

三列口径：①合并前（死亡语义 + 旧「能量够就按」策略）②只换语义（重伤/排队/基准间隔，策略未改）③交付态（语义 + 重定义后的手动策略）。格式为「秒 / 手动次数」。

| 图 | 节点 | 类型 | ① 合并前 | ② 只换语义 | ③ 交付态 |
|---|---|---|---|---|---|
| map-01 | n01 | 普通 | 15.9 / 6 | 17.8 / 7 | 18.2 / 6 |
| map-01 | n03 | 普通 | 21.7 / 8 | 26.2 / 9 | 26.2 / 7 |
| map-01 | n05 | 精英 | 25.0 / 8 | 26.7 / 9 | 27.1 / 8 |
| map-01 | n07 | Boss | 45.5 / 15 | 48.6 / 17 | 48.6 / 17 |
| map-02 | n01 | 普通 | 30.7 / 10 | 43.7 / 12 | 43.7 / 10 |
| map-02 | n03 | 普通 | 23.8 / 8 | 30.6 / 11 | 31.0 / 9 |
| map-02 | n05 | 精英 | 32.4 / 12 | 39.9 / 15 | 39.9 / 12 |
| map-02 | n07 | Boss | 52.9 / 15 | 62.9 / 15 | 63.0 / 13 |
| map-03 | n01 | 普通 | 22.8 / 8 | 25.9 / 8 | 25.9 / 6 |
| map-03 | n03 | 普通 | 29.4 / 10 | 34.2 / 11 | 34.2 / 8 |
| map-03 | n05 | 精英 | 26.7 / 10 | 30.1 / 11 | 30.8 / 9 |
| map-03 | n07 | Boss | 69.0 / 19 | 85.8 / 21 | **81.4 / 20** |

读法：②→③ 的时长差就是「手动策略重定义」的净效果（手动次数普遍下降，说明攒大招比一路乱按更省能量），其中 map-03 Boss 81.4s < 85.8s，是因为新策略真的打断了周瑜两次蓄力（见 7.4）。①→② 的普遍变长是重伤语义的必然结果：倒地的人不再输出，同样的血要打更久。12 个节点全部仍然是「胜」。

### 7.3 测量表 2 · 三个 Boss 初始阵容全自动各 12 次

| Boss | 合并前 | 交付态 |
|---|---|---|
| e0190（张角） | 0 / 12 胜，平均 48.3s | 0 / 12 胜，平均 48.3s |
| e0290（华雄） | 0 / 12 胜，平均 24.2s | 0 / 12 胜，平均 24.2s |
| e0390（周瑜） | 0 / 12 胜，平均 25.9s | 0 / 12 胜，平均 25.9s |

一位不差是合理的，不是表没跑：全自动输掉的瞬间是「全体倒下」，这在死亡语义（全员阵亡）与重伤语义（全员倒地）是**同一个 tick**，重伤只改结算后的治疗账单，不改战斗进程。哨兵方向因此原样保住：不操作、不满级、不带装备打不过任何 Boss。

### 7.4 测量表 3 · Boss 机制是否真的出现（推荐等级）

| Boss | 策略 | ticks | 手动次数 | 蓄力开始 | **打断** | 蓄力释放 | 阶段切换 | 点名 | 范围技 |
|---|---|---|---|---|---|---|---|---|---|
| e0190 | 全自动 | 1605 | 0 | 4 | 0 | 4 | 0 | 0 | 4 |
| e0190 | 手动 ①合并前 | 2371 | 18 | 6 | 3 | 3 | 1 | 0 | 6 |
| e0190 | 手动 ③交付态 | 2121 | 16 | 5 | 1 | 4 | 1 | 0 | 5 |
| e0290 | 全自动 | 1376 | 0 | 0 | 0 | 0 | 0 | 4 | 0 |
| e0290 | 手动 ③交付态 | 1901 | 11 | 0 | 0 | 0 | 1 | 6 | 0 |
| e0390 | 全自动 | 1611 | 0 | 4 | 0 | 4 | 2 | 0 | 4 |
| e0390 | 手动 ①合并前 | 2069 | 19 | 4 | 1 | 3 | 2 | 0 | 4 |
| e0390 | 手动 ③交付态 | 2443 | 20 | 4 | **2** | **2** | 2 | 0 | 4 |

两条要看的方向性事实，都已写成断言：

- **全自动的打断永远是 0**（三个 Boss 都断言 `=== 0`）。打断是「看得懂读条」的回报，不是数值送的。
- **手动必须真的打断过终局 Boss 的蓄力**：周瑜 4 次蓄力里 2 次被打断（`chargeInterrupt > 0` 且 `chargeRelease < chargeStart`）。

同时有一条要如实记下的**退步**：张角的手动打断从 3 次降到 1 次。原因是排入语义——技能不再「按了立刻出」，而要等该单位下一次行动，玩家失去了即时性。张角蓄力 3 秒、行动间隔 1 秒，还吃得下；等 Boss 蓄力变短就要重新评估。这条已列进 §3 未决项（新增第 8 条）。

### 7.5 无头机器人（手动策略按新规则重定义）

`tests/sg-testkit.ts` 的 `playBattle` 改成两条新规则：

1. **攒大招打断蓄力**：带 `interruptCharge` 效果的手动技不再「能量够就按」，只在敌方蓄力剩余 ≤ 30 tick（一个行动间隔）时才排入，否则一直攒着。原因很直接：排入语义下早排等于白打一发。
2. **改一条战术规则**：机器人给每名上阵英雄写一条 `{[basicSkillId]: {target: 'backEnemy'}}`。手动技的打断按 `currentTarget` 结算，而 `currentTarget` 就是本方集火指针，由普攻选目标规则更新——不改这条规则，集火会落在小兵身上，攒了半天的大招打不到正在读条的 Boss。这条链路由新测试 `sg-domain-tactics-wire.test.ts` 三段验证（落档 → 装配透传 → 集火顺序改变）。

跑到的新档全程数据：

| 策略 | 步数 | 战斗 | 败仗 | 等生产 | 重启 | 结局 |
|---|---|---|---|---|---|---|
| 手动（交付态） | 22 | 12 | 0 | 0 | 2 | 三图首通 |
| 全自动（交付态） | 30 | 17 | 2 | 0 | 3 | 三图首通 |

对照：重标定前全自动是 46 步、26 战、3 败。变快是因为「打后排」这条规则让全自动也吃到了集火收益——这是规则本身的效果，不是放宽断言：哨兵用的是 1 级无装备阵容，仍然是 0/12 全败。

### 7.6 草药经济：连续两场败仗之后治得起

`tests/sg-domain-economy-herb.test.ts`（新）：

```text
[草药模拟] {"herbStart":9,"firstLossInjured":4,"firstLossHerbSpent":4,"firstLossRelief":0,
            "secondLossInjured":4,"secondLossHerbSpent":4,"secondLossRelief":0,
            "herbEnd":1,"healthyInFormation":4}
```

两场团灭各花 4 份草药（4 人 × 被击倒 1 次），两次都恢复到满编健康队伍，应急救助**一次都没触发**（`reliefGranted: 0`）——说明正常产出就够，兜底机制没有变成常规供给。同时断言了兜底的上限：单次授予 ≤ 3（一人所需），否则草药不再是资源。

### 7.7 顺带修掉的三处真问题

新语义把三处旧代码里藏着的问题顶了出来，都是「不改就报错或死档」级别：

1. **`settleBattle` 空引用**（领域层，真 bug）：全队重伤强制回城已经把 `expedition` 置空，赢局分支仍解引用 `next.expedition!.nextNodeIndex` → 整场结算崩掉。触发条件是「打赢了但全员倒地」，只有重伤语义下才可能。改成先判存在。
2. **`autoFormation` 把伤兵排回编队**（领域层，体验 bug）：原来纯按战力排，一场败仗之后编队里全是伤兵，出征被 `EXPEDITION_INJURED` 拒掉，玩家会以为「打输一次就再也出征不了」。改成健康优先、战力其次；重伤英雄仍可占位——否则 4 个位置空着，先报的是 `FORMATION_INCOMPLETE`，把真正原因盖掉。
3. **机器人同一步里「补了草药没治病」**（测试侧）：`emergencyRelief` 只补草药不治病，机器人补完立刻在同一个 step 里出征，于是抛 `EXPEDITION_INJURED`。改成救助成功后就地再治一轮。

另有一条在战斗轨修掉的：`resolveDue` 把流血/中毒/灼烧当成治疗结算（`if (kind === 'dot') 伤害 else 治疗`），已在 `0329bad` 内改正为 `isDamageOverTime`。

### 7.8 门禁

```text
> check
> npm run check:parse && npm run check:deps && npm run check:types && npm run test

[check-ts-parse] 62 个文件，0 条解析诊断
依赖方向门禁通过：62 个文件，0 违规
类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）

 Test Files  32 passed (32)
      Tests  212 passed (212)
```

合并前集成分支是 30 文件 / 208 用例；本次新增 2 文件 4 用例（战术链路 3 + 草药经济 1），无断言方向放宽。
