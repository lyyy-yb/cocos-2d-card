# 《三国模拟城池》接缝契约（sgcity-seams）

2026-12-18 编队新增 setSquadStyle 和 autoDeploy（可指定已解锁塔层进行自动试排），阵法随队存档并按层带入试炼塔。主线、试演与塔战共用兵种、阵法和同列协同判定，事件字段见[战斗契约](sgcity-battle.md)。

### 2026-12-19 P0-5 跨页传参与会话读模型

**2026-12-20 更新**　导航沿用 `RouteOrigin`。任务和工坊进入城务时，`objectId` 可指定建筑或追踪装备的临时备料目标。`GameSession.planEstates(priority, hours, draft?)` 只读，传草案只试算，省略草案才生成推荐。预览、确认共用同一时刻的旧政令结算逻辑，最终仍由 `issueDecrees` 原子写入。`getQuestBoard` 从现有进度生成战役、城建、培养和挑战，不写长期目标。仅原四项经 `completeQuest` 和 `claimQuest` 领取奖励。

本节只定义需要传递的数据与缺省/回退语义；塔页浏览层在本批（P0-2）落地，其余随 QX1/QX2/QX4 对应批次实现。跨页传参一律是只读上下文：不写存档、不改永久追踪（`trackedBlueprintId` 等）、不参与结算。

1. **塔页浏览层（本批已实现）。** 读模型查询 `getTowerView(focusFloor?: number)`：`focusFloor` 为页面当前浏览层，缺省等于续战层 `resumeFloor`。分组窗口跟随浏览层，只影响查询结果，不写续战进度，调用不落档；浏览层越界时夹取到 `1..maxFloor`。`currentFloorBlueprints` 按 `focusFloor` 返回当前层自身的首通蓝图（id + 中文名），与 `nextMilestone` / `milestoneBlueprints` 严格分离。页面侧用页内状态保存浏览层，除战斗返回重置外，从工坊/编队/战术返回保留原浏览层。
2. **城务临时目标与并列瓶颈（QX2 批次实现）。** `previewEstates` 增加可选目标参数（缺省 = 主动追踪装备），`supply` 返回 `currentBottlenecks` / `proposedBottlenecks` 并列瓶颈资源列表；`ManorView` 额外返回 `warehouseLevel` 并分开展示庄园与仓库升级预览。进入分城页可临时切换查看目标，离开分城恢复主动追踪；临时目标不入档，冷启动或导入存档后丢弃。临时目标对应配方已拥有或已失效时回落缺省目标，不按空数据出空表。

3. **返回来源与对象 ID（已补齐可选参数与只读定位）。** `contract/routes.ts` 已导出 `RouteOrigin`（`{ route: RouteName; objectId?: string }`），`HeroDetailPageParams`、`ProfessionPageParams`、`EquipmentDetailPageParams` 及 `PageNav` 的 `openWorkshop` / `openExpedition` / `openManor` / `openTower(focusFloor?, from?)` 均支持可选只读 `from` 与聚焦参数；`StandaloneApp.ts` 原样透传，`TowerView.onShow` 在非战后返回时支持按 `focusFloor` 定位浏览层（仓库页试炼塔蓝图「看塔层」可直接跳至对应层）。返回键沿用 UIManager 页面栈，目标失效或已完成时回安全列表，禁止沿用旧页参数扣款。

4. **缺省兼容。** 不带新参数的旧调用与旧档行为完全不变；新增参数全部可选，`npm run check` 全绿是进入代码的门槛。涉及会话命令或存档结构的进一步改动按 §8 流程另行申请。

### 2026-12-17 真机反馈、职业武器与守层战

- 工坊打造成功仅提交一件。确认弹窗列出成品、消耗、词条和详情入口。装备穿戴者查询返回武将实例标识，所有页面自行读取显示名。切换工作区回到顶部。
- 普通武器按基础职业分盾（护卫）、长枪（长枪兵）、刀（骑兵）、弓弩（弓箭手）、法杖（谋士）、扇（方士）。剧情专武保留原名，仅限绑定本人。头盔、身甲、绑腿、战靴整套分铁甲和布衣，前三职穿铁甲，后三职穿布衣。坐骑和奇物沿用原条件。装备、转交、预览、自动穿戴、推荐和试演遵守同一规则。旧档先迁移部位强化，再把错配武器退回背包。
- 武将和出征队均可预览一键装备。只用闲置且未锁定的装备，不动别人的装备、不拆已生效套装、不花资源。按出征顺序和实算战力择优，确认后一次写入。
- 新试炼塔挑战展示与实战相同的六人守军。仅在胜利结算时通关并首次发奖。旧存档待结算战斗继续沿用原敌阵。塔战结束后留在战报，下一层需主动挑战。

### 2026-12-17 酒馆试演与武将贡献

- 主线实际结算时才写一份可选的 `lastEncounter`。保留地图、节点、种子、次数、格子、准备标志和战前是否已首通，不保留整场战斗和玩家指令。塔战、重复结算和试演不更新该记录。旧档没有记录时等下次主线战斗再开启。
- 酒馆只读当前候选和健康首发。用同一已遇敌军、站位、等级、普通装备和种子比较，临时替补使用初始职业，双方不发手动指令。试演不调用会话结算、不扣费、不写档、不改候选或编队，回到酒馆后另行决定招募。
- 战后贡献以校验一致的回放事件为准。只显示实际追击、分担、获盾、命中和有效治疗，未发生不补写。见习预估与战斗共用等级上限，职业分支比较读取技能配置。皮甲试点只调整新打造成本，旧物品、强化与分解数值保持原状。

### 2026-12-17 探索山水底图

- 八图各用独立竖幅。页面按地图 ID 取本地 ui 分包纹理，浅色显示淡青山水，深色使用同一构图的夜色着色。主题切换不写远征进度。图片未到或加载失败时仍显示同主题底色和可操作的格子。
- 山水只作衬景，不对应当前格、宝箱或敌人位置。未知区域和地图外均不显示格线、图标或点击区。已知格、路径、主角、缩略图和全图继续读取领域层已有的视野、通行和结算状态。
- 行军引导仅在进入网格且没有待战、待选事件时显示。拖动镜头后，火炬和可走格遵守相同的可点击范围，超出视窗或落到浮层下的格子不响应点击。

### 2026-12-17 前三图体验（免费单机版计划 A～C）

- 探索与战前提示读取本次远征已揭示格、已取得标记和与战斗装配共用的准备规则。打开、关闭预览不提交行军。暂离不调用撤退、卷轴或领取。战斗已锁定时只允许续战。
- 失败演练使用进入战斗时的只读会话状态、原战斗输入和实际指令。单次只改普攻目标或一件普通装备。按原部位与原持有人构造独立战前输入，重跑同一种子。拒绝或战斗提前结束而未执行的指令计数展示。试穿不调用结算、存档、换装、恢复或任务接口。
- 装备变更仅从已有详情页确认。打开前和确认时核实双方占用与待战状态。使用原子换人接口，没有专属或奇物借用。战报将首次倒地前该人的最后一次有效受伤与全局最大受击分别记录。护盾、追击、打断只按实际事件展示。
- 本轮不改伤害、掉落、旧存档结构或教学强度。沿用现有 UI v3 双主题与战斗接缝，新增试穿计算仅依赖领域层和契约。

> 2026-12-06 对齐现行分支、检查命令和配置清单。文末保留各次接缝变更。
> 适用分支 `feature/sgcity-all` 及从它切出的全部任务分支
> 产品结构见[可玩性基线](../../docs/三国模拟城池-可玩性重构计划-v2.md)，当前任务见[项目入口](../../README.md)。
> 规则：**先改文档，评审通过，再改代码**。接缝的类型文件在 `app/assets/scripts/standalone/contract/`，由集成方维护，其他线只读。

---

## 1. 模块地图与归属

路径均相对 `app/assets/scripts/`。

| 目录 | 内容 | 归属 | 允许依赖 |
|---|---|---|---|
| `standalone/contract/` | 接缝类型与极小的纯工具：`battle.ts`、`storage.ts`、`persistence.ts`（含 `SaveSchema`） | 集成方 | 无 |
| `standalone/domain/battle/` | 战斗核心，纯 TypeScript | 战斗线 | contract、domain |
| `standalone/domain/` 其余 | 数据、经济、探索、养成、奖励、领域会话，纯 TypeScript | 内容线 | contract、domain |
| `standalone/data/` | 配置表的类型、加载、校验，纯 TypeScript | 内容线 | contract、data |
| `standalone/save/` | 存档引擎，纯 TypeScript | 战斗线 | contract、save |
| `standalone/platform/` | 平台适配：存储、前后台、音频 | 客户端线 | contract、`cc` |
| `standalone/ui/` | 页面 | 客户端线 | contract、domain、save、data、platform、通用底层、`cc` |
| `standalone/app/` | 编排器：读配置表、创建会话、注册路由、分发前后台 | 客户端线 | 以上全部，含 `app/` 自己 |
| `Boot.ts` | 启动组件，场景挂点。不要改类名，不要删 `.meta` | 客户端线 | 以上全部 |
| `core/`、`reddot/`、`ui/framework/`、`ui/Ui.ts`、`ui/widgets/` | 通用底层：资源加载、UI 框架 | 客户端线 | 彼此与 `cc`；**不得依赖 `standalone/`** |

- “允许依赖”由 `app/tools/check-standalone-deps.cjs` 强制。新增目录先在该脚本的 `GROUPS` 里登记，归集成方改。
- “纯 TypeScript”的含义：不 `import 'cc'`、不读平台、不用 `Math.random` / `Date` / `performance`、不出现浮点。数值全是整数，比率用千分比（1000 = 100%）。
- 仓库里其他目录属于已冻结的联网线，单机线不读不改：`serve/`、`protocol/`、`lab/runners/` 的旧 runner、`shared-config/` 根目录的旧表。

## 2. 分支与工作树

| 用途 | 分支 | 工作树 |
|---|---|---|
| 集成分支，只由集成方提交 | `feature/sgcity-all` | `E:\youxiworkspace\game-sg` |

早期任务分支仅供追溯。当前工作树用 `git worktree list` 确认。

- 任务分支只提交到本地：不推送、不合并、不改写历史。合入集成分支只由集成方做。
- 集成分支有新提交时，在自己的工作树里执行 `git merge feature/sgcity-all`。

## 3. 提交前门禁

```text
cd <工作树>/app
npm ci
npm run check
```

`npm run check` 依次执行六项静态检查和单元测试。命令以 [package.json](../../app/package.json) 为准。

| 门禁 | 脚本 | 管什么 |
|---|---|---|
| 语法 | `tools/check-ts-parse.cjs` | `assets/scripts` 下全部脚本零解析诊断。Creator 构建不查语法，一个孤立的 `}` 就会整包黑屏 |
| 依赖方向 | `tools/check-standalone-deps.cjs` | 第 1 节的允许依赖；第三方包一律不许进 `assets/scripts`（只允许 `cc`） |
| 类型 | `tools/check-standalone-types.cjs` | `contract`、`domain`、`save`、`data` 跑 `tsc --noEmit`，零错 |
| UI 类型 | `tools/check-ui-types.cjs` | 表现层的类型检查 |
| UI 文案 | `tools/check-ui-copy.cjs` | 检查内部键等禁止出现在界面中的文案 |
| UI 布局 | `tools/check-ui-layout.cjs` | 扫描静态声明，运行时文字、热区和安全区另验 |
| 单元测试 | `vitest run` | 测试放 `app/tests/sg-<线>-*.test.ts`，在 Node 下跑，被测模块不得 `import 'cc'` |

武将素材单独用 `npm run check:role-assets` 清点。出包后另跑体积和发布检查，见[构建说明](../../docs/sgcity-发布构建.md)。

三条写测试的规矩：

- 判据写性质，不写稳态。不把规模、耗时、具体概率写死在断言里；要比较就先存基线文件，断言“不劣于基线的 N 倍”。
- 测试不依赖执行顺序和真实时间。随机用例固定种子。
- 每个负向用例都要断言“报了错，且指出了位置”，不能只断言抛异常。

## 4. 接缝一：战斗

类型文件 `standalone/contract/battle.ts`。对外形状已冻结，三条线都按它写代码：

```ts
interface BattleEngine {
    createSession(init: BattleInit): BattleSession;                               // 页面播放用
    simulate(init: BattleInit, commands?: readonly TimedCommand[]): BattleRun;     // 无头结算用
}
interface BattleSession {
    readonly tick: number; readonly over: boolean; readonly summary: BattleSummary | null;
    advance(ticks: number): BattleEvent[];        // 固定步长推进，返回这段时间的事件
    command(cmd: BattleCommand): CommandResult;   // 手动技；被拒绝时不改变任何状态
    view(): BattleView;                           // HUD 每帧读的快照
}
```

- 领域层通过构造注入拿到 `BattleEngine`，不 `import` 战斗实现。测试里用替身。
- 战斗不读表。领域层从英雄、怪物、技能表拼好 `BattleInit` 再交给引擎。
- 奖励只在领域层的结算点写入一次，键是 `settlementKey`；播放层重复进入战斗页不会重复发奖。
- 战斗线在 `doc/contracts/sgcity-battle.md` 定稿技能、效果、Boss 机制与事件 `data` 的内部结构。对外形状要改，先在该文档写变更申请。

无论内部怎么设计，引擎必须满足：

1. 同 seed、同指令时间线 ⇒ 事件流逐项相等、`summary` 与 `checksum` 相等。
2. 分段推进（每段 1 帧、7 帧、不规则）与一次算完，结果一致。
3. 没有模块级可变状态：连续跑两场互不影响。
4. 手动技被拒绝（能量不足、冷却中、已死亡、敌方单位、非手动技、战斗已结束）时战斗状态不变。
5. Boss 蓄力可被带打断效果的技能打断，被打断后蓄力技不释放。
6. 治疗不超上限，生命不低于 0，护盾不破负，能量夹在 0 到 1000 之间。
7. 事件、摘要、快照里的数字全是整数。
8. 存在一批固定阵容：全自动打不过或打得很差，手动打断或护盾能过。手动不是假选择。

首图张角为教学战，允许全自动获胜。打断收益单独跟踪，见当前计划 F04。与后续关卡的手动策略测试分开统计。

## 5. 接缝二：领域会话

页面唯一可以调用的领域入口是 `standalone/domain/session.ts` 导出的会话。页面不 `import` 领域层的其他实现文件，类型可以。

```ts
createSession(deps: { config; engine: BattleEngine; persistence: StatePersistence<GameState>; now(): number }): GameSession

interface GameSession {
    readonly state: Readonly<GameState>;                       // 整份状态的只读快照，命令成功后整体替换
    subscribe(listener: (state: Readonly<GameState>) => void): () => void;
    flush(): boolean;                                          // 立即落盘，切后台时调用
}
type Result<T> = { ok: true; value: T } | { ok: false; code: string; message: string; missing?: Record<string, number> };
```

基础命令清单（后续变更见文末）。全部返回 `Result<T>`；失败时不改变任何状态：

| 组 | 命令 |
|---|---|
| 城池 | `upgradeBuilding(buildingId)`、`collectProduction()` |
| 酒馆 | `recruitHero(heroId)` |
| 编队 | `setFormation(slots)`、`autoFormation()`、`equipItem(heroUid, itemUid)`、`unequipItem(heroUid, slot)` |
| 探索 | `startExpedition(mapId)`、`advanceNode()`、`chooseEventOption(optionId)`、`retreat()`（§4.1、§4.2） |
| 战斗 | `nodeBattle(): BattleInit | null`，当前节点是未结算的战斗节点时给开战输入；`settleBattle(settlementKey, summary, timeline)`，幂等 |
| 工坊 | `forge(blueprintId)`、`enhanceEquipment(itemUid)`、`decomposeEquipment(itemUid)` |
| 进阶 | `promoteHero(heroUid)` |
| 设置 | `setSetting(key, value)`（BGM、音效开关） |

- 查询不改状态：`costOf(…)` 返回成本与缺口，页面在操作前就能显示“还缺什么”。进阶条件不满足时直接禁止操作并显示缺口，不吞材料。
- 页面播放战斗的流程：`nodeBattle()` 拿 `BattleInit`，用注入的 `engine.createSession()` 建会话并按帧 `advance()`，结束后 `settleBattle()`。
- 领域会话不 `import standalone/save`，只依赖 `contract/persistence.ts` 的 `StatePersistence<GameState>`，由编排器注入。
- 领域层导出 `GameState` 类型与存档描述（`saveVersion`、校验函数、迁移表），供存档引擎接线。
- 详细契约由内容线写在 `doc/contracts/sgcity-session.md`，页面订单以本节为准。

## 6. 接缝三：存储与存档

- `contract/storage.ts`：`StorageBackend { get, set, remove }`。平台适配层提供实现（`standalone/platform/storage.ts`），微信下是本地缓存，拿不到时退到内存。写失败必须抛异常，适配层不吞。
- `contract/persistence.ts`：`StatePersistence<S> { load, save }`。存档引擎实现它，领域会话消费它，两边不互相 `import`。
- 存档引擎（`standalone/save/`，战斗线）只做通用部分：主档加备份、写入顺序、损坏恢复、逐版本迁移。状态类型、校验函数、迁移函数由内容线提供。
- 存档引擎导出 `createSaveStore<S>(backend: StorageBackend, schema: SaveSchema<S>): StatePersistence<S>`。`SaveSchema<S>` 含存档版本号、校验函数、逐版本迁移表，字段见 `doc/contracts/sgcity-save.md`。编排器用它把领域线的存档描述接进会话。
- 保存时机：每次资源或进度结算后立即落盘；切后台再存一次。微信没有“退出前”回调。
- 微信本地缓存清掉就丢档，单键约 1MB、总量约 10MB。存档必须远小于 1MB。
- 详细契约见 `doc/contracts/sgcity-save.md`。

## 7. 接缝四：数据表

- 唯一来源是 `shared-config/sgcity/*.json`，不写回旧联网表，不走 Excel 导表。`app/tools/sync-config.cjs` 在构建前同步进包。
- 只有 `standalone/data/` 读表。加载函数是 `loadSgcityConfig(tables)`，`tables` 由外部注入（页面线提供从资源包读表的实现），所以 `data/` 保持纯 TypeScript。
- 校验器是 `validateSgcityConfig`。表间引用必须完整（英雄的职业、地图的 Boss、装备的来源都要指向存在的行），数值必须是非负整数，id 必须唯一。校验不过时加载直接失败，消息带表名、行 id、字段。
- 美术资源沿用现有编号：英雄行带 `artId`，取值见 [素材清单](../assets/role-asset-inventory.md)。怪物与 Boss 是新增资源，编号规则由内容线在数据契约里定。
- 普通文本用中文。术语表与七槽规则见 CA-05。

| 配置表 | 用途 |
|---|---|
| `class`、`profession`、`hero`、`skill` | 初始职业、转职、180 名武将与技能 |
| `building`、`resource`、`progression`、`balance` | 建筑、资源、进阶和全局参数 |
| `map`、`enemy`、`event` | 八张地图、敌人组和事件 |
| `towerConfig`、`towerFloor` | 塔规则与 1500 层配置 |
| `equipment`、`term` | 装备与界面术语 |

## 8. 共享文件与变更流程

不得改动，确需改动先报集成方：

- `app/package.json`、`app/package-lock.json`（不新增依赖）
- `app/tools/check-*.cjs`、`app/tsconfig*.json`、`app/vitest.config.ts`
- `app/assets/scripts/Boot.ts`
- `standalone/contract/*.ts` 的对外形状

`.meta` 文件：不要手写。新增脚本若已用 Creator 打开过工程、生成了 `.meta`，一并提交；没打开过就不用管，集成方合并后补齐。新增的图片、Spine、音频资源的 `.meta` 必须随资源一起提交。提交时按路径添加，不用 `git add -A`。

改接缝的流程：在对应契约文档末尾写“变更申请”（改什么、为什么、影响哪些线），集成方评审，集成方改 `contract/` 类型并提交，各线合并集成分支。

## 9. 契约文档清单

| 文档 | 内容 | 维护 |
|---|---|---|
| `doc/contracts/sgcity-seams.md` | 本文：模块归属、门禁、各接缝的外部约定 | 集成方 |
| `doc/contracts/sgcity-battle.md` | 战斗内部结构：技能、效果、Boss 机制、事件、结算顺序 | 战斗线 |
| `doc/contracts/sgcity-data.md` | 数据表字段、校验规则、id 与美术编号 | 内容线 |
| `doc/contracts/sgcity-session.md` | 领域会话：状态结构、命令语义、错误码 | 内容线 |
| `doc/contracts/sgcity-grid.md` | 网格探索：地图结构、ExpeditionState v3、命令、可见性与移动规则、素材命名 | 内容线起草，集成方评审 |
| `doc/contracts/sgcity-save.md` | 存档引擎：槽位、写入顺序、恢复与迁移语义 | 战斗线 |
| `app/tests/sg-testkit.ts` | 集成测试夹具：真实表 + 真实引擎 + 真实存档，只换时间和存储。写跨线测试一律用它 | 集成方 |

## 10. 提交与报告

- 提交信息用任务号做前缀，一次提交只做一件事：`feat(sg1a-2): 战斗核心固定步长推进`。
- 每条 bash 命令显式 `cd` 到自己的工作树。多工作树并行时，“当前目录”不可靠。
- 在当前阶段记录或对应证据索引中登记改动、检查结果、未决项及负责人、跨模块影响与提交号。
- 集成方独立复跑全部门禁与测试，不采信分支自报的通过结果。


## 变更申请 CA-02（2026-12-03，对应整改计划 C-03；集成方自评通过）

- 存档版本 4 → 5，新增 `migrate4to5`：`equipment['seal'] → trinket` 归位；若目标槽已有装备，旧军印不丢弃，顺延到空槽，满槽时记入待处理清单由界面提示玩家提取（不静默丢失）；旧 `hero.tactics` 只补齐 `squads[i].tactics` 中缺失的英雄条目，已有方案优先；旧 `autoMode` 补齐到活动方案的默认装配；缺字段按默认值补齐。
- 校验：导入时若信封携带 `meta.checksum`，必须在解析、迁移之前验证；缺失校验和允许读入（旧导出文本兼容），存在但不匹配明确拒绝，理由 `checksum-mismatch`，不进确认步骤、不覆盖主档。校验算法与 `exportEnvelope` 一致，覆盖 `saveVersion` 与 `state` 序列化体。
- `previewImport` 与 `importSave` 复用同一校验入口；取消导入不改盘；确认导入先 `backupCurrent`，再 `overwrite`。
- 缺省行为：v5 存档不触发迁移；无线上旧版，逐版本链保持 1→2→3→4→5 完整。坏档、版本超前、校验和不匹配均返回 `unrecoverable` 或明确失败理由，不静默开新档。

## 变更申请 CA-03（2026-12-03，对应整改计划 C-06；集成方自评通过）

- `SquadPreset` 的 `tactics / expectedEquipment / autoMode` 成为唯一权威：三套方案独立保存，`applySquad(squadId)` 原子切换 `activeSquadId` 与 `formation`，不自动卸装、不静默借用其他方案装备；期望装备冲突返回冲突清单，由玩家选择后调用 `replaceFormationSlot` 或专门的换装命令处理。
- 新增会话查询 `getSquadPreview(squadId)`（只读）：返回站位、战术条数、自动模式、期望装备差异与冲突清单；新增 `setSquadTactics(squadId, heroUid, rules, scope)`，scope 取 `'preset'`（写方案）或 `'battle-only'`（只写当前战斗会话，不持久化）。领域层校验战斗状态：非战斗中只允许 preset；战斗中 `battle-only` 通过战斗会话 facade 落地，preset 模式也允许保存但提示“下一场生效”。
- `setHeroAutoMode` 仍写当前方案，不写英雄本体；`setTactics(heroUid, rules)` 保留但语义降级为“写入当前方案的默认值”，只读旧 `hero.tactics` 作为迁移补齐源。
- 错误码扩充：`SQUAD_CONFLICT`、`BATTLE_STATE_INVALID`，失败命令不扣资源、不改任何方案；错误文案必须指出具体方案与槽位。

## 变更申请 CA-04（2026-12-03，对应整改计划 C-04；集成方自评通过）

- `EquipmentSlot` 七槽常量在领域层与数据层统一；`data.EquipmentSlot` 删除 `'seal'` 兼容值，装备表三行 `seal` 归一为 `trinket`；校验器拒绝七槽之外的枚举。
- 领域状态 `HeroState.equipment` 类型键仅七槽；`unequipItem` 接受七槽任意值；`equipItem` 按蓝图槽位写入，绝不落到游离键。奇物唯一性按现有 `ownedUniqueEquipment` 索引继续生效。
- 旧档 `equipment.seal` 由 CA-02 的 `migrate4to5` 归入 `trinket` 后才通过 validate；测试中的旧形状只用于迁移用例，不用于正常状态。

## 变更申请 CA-05（2026-12-03，对应整改计划 C-05 / F-15；集成方自评通过）

- 新增只读配置表 `shared-config/sgcity/term.json`：zh-CN 枚举显示映射，覆盖品质、槽位、资质、阵营、状态等确实以内部键保存的枚举；职业继续读 `class.json`，已有中文的普通文案不迁移，不引入多语言框架。
- 数据层提供 `getTerm(category, id): string | undefined` 与 `validateTermTable()`；领域状态与战斗契约继续保存稳定 ID，不把中文名写入存档或用于结算。
- 配置校验拦截缺映射、重复映射与孤儿键；静态检查拦截已知内部键直接渲染，白名单限定 `Lv`、`Boss`、`A/M` 等保留术语，不用宽泛英文正则。

## 接缝总表补充（2026-12-03）

- 接缝一战斗：新增 CA-01 的三种可选指令/读数；接缝三存档：新增 CA-02 的 v5 迁移与校验和验证；接缝二会话：新增 CA-03 的编队方案查询与保存范围；数据表接缝：新增 CA-04/CA-05 的七槽与术语表。
- 所有变更都向后兼容：不带新字段的旧调用方与旧档行为不变；`npm run check` 全绿是进入代码的门槛。

## 变更申请 CA-06（2026-12-03，战斗中改战术）

- 战斗契约新增 `kind: 'tactics'` 指令：只改本场单位战术规则，进入指令时间线与校验和；不写英雄与编队存档。
- 战斗页暂停面板的「仅本场」走该指令；「同步到当前编队」另调用 `setSquadTactics(..., 'preset')`，下一场生效。领域会话的 `battle-only` 分支保持拒绝并指向战斗页，避免静默持久化。
- 旧回放与旧指令形状不变；确定性用例覆盖本场隔离、时间线复现和编队写入范围。

### 2026-12-14 武将栏目与远程图片

- 主城常驻入口走 `PageNav.openHeroRoster()`。武将页可前往编队、酒馆和详情，战前快捷编队保留。详情以立绘与列传开场，装备、属性各自分页。列传为游戏演义文案，阅读不改变养成和存档。从武将装备页试穿时，通过可选参数 previewHeroUid 预选本人，确认操作仍走装备详情页。
- 微信可另出远程图片包。只对构建产物中分包原生图片改写下载地址，使用版本化 HTTPS 静态资源，保留启动画面。代码、配置、战斗与存档不走服务器。完整离线构建独立保留。发布前须核对远端文件、下载域名并做冷启动与缓存测试。

### 2026-12-15 远程高清立绘

- 高清立绘（512×768）只上服务器静态目录，按内容版本号分目录；包内只保留 192×192 基础画像。清单在 `app/assets/bundles/config/remote-portraits.json`（武将 id → 服务器相对路径 / SHA-256 / 字节数），由 `app/tools/pack-remote-portraits.cjs` 生成，`app/tools/verify-remote-portraits.cjs` 逐文件核对。版本号 = 清单哈希前 16 位；同版本沿用，旧版本目录保留给存量客户端。
- 运行时：详情肖像先取远程高清，失败（离线、域名未白名单、404、超时）落回包内基础画像，不白屏。取图只涉及图片静态资源，战斗、配置、养成与存档仍全部本地。
- 取图口径（2026-12-15 修订）：超时只对本次调用生效，超时或失败的结果都不写进长期缓存——一次网络抖动不能让某个武将整个会话都只能看包内方图。同一地址的并发请求共用一次取图；取图失败清掉缓存，下次调用重新发起；取图迟到但画面上仍是这一幅时，把图补挂上去。
- 发布口径：远程目录上传到暂存目录后按 `sha256sum -c SHA256SUMS` 核对，通过再移入正式目录。微信 downloadFile 合法域名需含 `https://yebinceshi.top`；Web 端依赖服务器的 CORS 响应头。
- 体积口径：整包预算 20MB。每张高清约 52KB，离线入包 144 张就要 +7.5MB，因此高清一律不进包；基础画像从 288² 降到 192² 时包体反而变小。
- 画卷扩容口径：画卷成员的高清立绘可以只存在服务器上（包内没有 `detail.jpg`）。这类人不核对包内 detail，改为核对远程清单里有没有本人 id 的登记；离线时画卷与详情页落回同一张 192×192 基础画像，在线时两处都取远程同一张高清图——两个入口走同一个取图函数，不会出现「画卷是高清、详情是旧脸」。已审肖像让位给新高清脸时，包内基础画像要同步换成新脸（`pack-guoman.cjs --replace-faces=`），否则离线旧脸、在线新脸会对不上。
- 建帧口径：远程图必须用 `SpriteFrame.createWithImage(imageAsset)` 转成合规 SpriteFrame。引擎 3.8 的 `assetManager.loadRemote` 回调给的是 ImageAsset、不是 Texture2D；直接把它塞进 `SpriteFrame.texture` 会让 `_texture.getHash` 缺失，渲染循环每帧抛错把 rAF 链打断——画面停在最后一帧、整个游戏冻住（真机同症）。回归用例见 `app/tests/sg-remote-portraits.test.ts`。

## 变更申请 CA-07（2026-12-15，对应 H1/H2；集成方自评通过）

- `contract/routes.ts` 的 `HeroDetailPageParams` 新增可选 `rosterContext: { uids: string[]; index: number }`。它只描述**打开详情时同一筛选结果的武将 uid 顺序与当前位置**，供上一位/下一位切换；不写存档、不参与结算。从编队、酒馆等来源打开时不带该字段，详情不显示切换按钮。
- 名册的筛选、姓名草稿、页码属于页面会话状态，放在 `standalone/ui/heroRoster.ts` 的按 `GameSession` 弱引用表里；切后台、进详情再返回要保留，重开会话自动失效。详情切人时同步页码，使返回名册后仍能看到当前武将。
- 筛选维度为姓名、阵营、职业、资质、出战状态；姓名通过输入后点「查找」应用，避免逐字重画打断输入法。详情切人保留当前页签，并把装备试穿对象（选中槽位）清空，防止把上一人的试穿状态带到下一人。
- 新增纯函数 `filterRosterHeroes(config, state, filter)` 与分页/选中同步函数，配单测覆盖空结果、重置、跨页与 180 人全量；UI 门禁仍由原脚本负责。

### 2026-12-16 分支合并与武将取图

- 主城沿用武将入口和出征军令，背景动效使用旗帜、炊烟、灯火、云雾四通道遮罩。编队通过 `openHeroRoster()` 返回武将名册。
- 名册保留筛选、分页和画卷入口。名册格子、编队候选和酒馆用 `roleIconFrame`。编队站位与详情、画卷共用 `roleDetailPortraitFrame`，远程高清不可用时取包内本人画像。旧版 180 张独立 figure 素材保留在合并历史中，不重复装包。
- 冻结联网分支保留提交历史，单机版不恢复旧协议、业务服务器或旧表。

### 2026-12-16 编队编辑、立绘和远程包

- 编队页把当前查看的方案 ID 传给 `setHeroAutoMode(heroUid, auto, squadId?)`。省略 ID 时沿用活动方案。切页不切换出征方案。候选仅列未上阵者，按战力排序，筛选后每页八人，短屏可滚动。
- 已有独立竖图的武将都进画卷。武将详情、画卷与站位先取本人基础图，高清到达时只替换仍在查看的同一人。无网络仍可操作，失败不永久缓存。
- 派生远程包保留启动资源、脚本与配置。每次按本次完整包计算图片版本，发布前须核对当前完整包与派生包版本、HTTPS 响应和每张图片哈希。保留旧目录，禁止覆盖已发布的同名版本。
