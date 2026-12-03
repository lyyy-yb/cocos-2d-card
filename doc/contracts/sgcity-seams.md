# 《三国模拟城池》接缝契约（sgcity-seams）

> 版本 v0.2（2026-12-01：MiniMax 退出，战斗线与存档引擎归 Claude 战斗轨；分支表更新到第四批。v0.1 同日由集成方起草）  
> 适用分支 `standalone-wechat-sgcity` 及从它切出的全部任务分支  
> 上位文档：`docs/三国模拟城池-微信单机版改造计划.md`。产品与玩法以它为准，本文只管“线与线之间怎么接”。  
> 规则：**先改文档，评审通过，再改代码**。接缝的类型文件在 `app/assets/scripts/standalone/contract/`，由集成方维护，其他线只读。

---

## 1. 模块地图与归属

路径均相对 `app/assets/scripts/`。

| 目录 | 内容 | 归属 | 允许依赖 |
|---|---|---|---|
| `standalone/contract/` | 接缝类型与极小的纯工具：`battle.ts`、`storage.ts`、`persistence.ts`（含 `SaveSchema`） | 集成方（Claude） | 无 |
| `standalone/domain/battle/` | 战斗核心，纯 TypeScript | 战斗线（Claude 战斗轨；2026-12-01 前为 MiniMax） | contract、domain |
| `standalone/domain/` 其余 | 数据、经济、探索、养成、奖励、领域会话，纯 TypeScript | 内容线（WorkBuddy） | contract、domain |
| `standalone/data/` | 配置表的类型、加载、校验，纯 TypeScript | 内容线 | contract、data |
| `standalone/save/` | 存档引擎，纯 TypeScript | 战斗线 | contract、save |
| `standalone/platform/` | 平台适配：存储、前后台、音频 | 客户端线（Claude） | contract、`cc` |
| `standalone/ui/` | 页面 | 客户端线 | contract、domain、save、data、platform、通用底层、`cc` |
| `standalone/app/` | 编排器：读配置表、创建会话、注册路由、分发前后台 | 客户端线 | 以上全部，含 `app/` 自己 |
| `Boot.ts` | 启动组件，场景挂点。不要改类名，不要删 `.meta` | 客户端线 | 以上全部 |
| `core/`、`reddot/`、`ui/framework/`、`ui/Ui.ts`、`ui/widgets/` | 通用底层：资源加载、UI 框架 | 客户端线 | 彼此与 `cc`；**不得依赖 `standalone/`** |

- “允许依赖”由 `app/tools/check-standalone-deps.cjs` 强制。新增目录先在该脚本的 `GROUPS` 里登记，归集成方改。
- “纯 TypeScript”的含义：不 `import 'cc'`、不读平台、不用 `Math.random` / `Date` / `performance`、不出现浮点。数值全是整数，比率用千分比（1000 = 100%）。
- 仓库里其他目录属于已冻结的联网线，单机线不读不改：`serve/`、`protocol/`、`lab/runners/` 的旧 runner、`shared-config/` 根目录的旧表、`docs/` 下两份旧计划。

## 2. 分支与工作树

| 用途 | 分支 | 工作树 |
|---|---|---|
| 集成分支，只由集成方提交 | `standalone-wechat-sgcity` | `E:\youxiworkspace\game-sg` |
| 第四批 · 战斗轨（Claude） | `sg-4a-battle-mech` | `E:\youxiworkspace\game-sg-4a` |
| 第四批 · 内容线（WorkBuddy） | `sg-4c-grid` | `E:\youxiworkspace\game-sg-4c` |

第一、二、三批的任务分支已合入并删除，记录在各批的 `doc/reports/` 里。

- 任务分支只提交到本地：不推送、不合并、不改写历史。合入集成分支只由集成方做。
- 集成分支有新提交时，在自己的工作树里执行 `git merge standalone-wechat-sgcity`。

## 3. 提交前门禁

```text
cd <工作树>/app
npm ci
npm run check
```

`npm run check` 依次跑四项，必须全绿：

| 门禁 | 脚本 | 管什么 |
|---|---|---|
| 语法 | `tools/check-ts-parse.cjs` | `assets/scripts` 下全部脚本零解析诊断。Creator 构建不查语法，一个孤立的 `}` 就会整包黑屏 |
| 依赖方向 | `tools/check-standalone-deps.cjs` | 第 1 节的允许依赖；第三方包一律不许进 `assets/scripts`（只允许 `cc`） |
| 类型 | `tools/check-standalone-types.cjs` | `contract`、`domain`、`save`、`data` 跑 `tsc --noEmit`，零错 |
| 单元测试 | `vitest run` | 测试放 `app/tests/sg-<线>-*.test.ts`，在 Node 下跑，被测模块不得 `import 'cc'` |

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

集成评审补充（2026-12-01，待战斗线在第二批处理，清单见 `doc/reports/sg1b-6-integration.md`）：

- 被拒绝的指令会作为 `rejected` 事件进入事件流并计入校验和。于是“玩家点过一次不可用的技能”的交互会话，无法用接受指令时间线 `simulate` 复现出同一校验和。建议 `rejected` 只用于界面反馈，不进校验和。
- 用真表 + 真引擎跑无头机器人时发现：初始阵容全自动就能通关全部三张图（12 场 0 败），第一张图的 Boss 战 3 秒多结束、一次手动技都放不出来。这是数值问题，归内容线；引擎本身的机制（蓄力、阶段、打断）在数据转发修好后都已生效。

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

命令清单 v0（括号里是计划出处）。全部返回 `Result<T>`；失败时不改变任何状态：

| 组 | 命令 |
|---|---|
| 城池 | `upgradeBuilding(buildingId)`、`collectProduction()`（§3.1） |
| 酒馆 | `recruitHero(heroId)`（§2.2） |
| 编队 | `setFormation(slots)`、`autoFormation()`、`equipItem(heroUid, itemUid)`、`unequipItem(heroUid, slot)`（§2.4） |
| 探索 | `startExpedition(mapId)`、`advanceNode()`、`chooseEventOption(optionId)`、`retreat()`（§4.1、§4.2） |
| 战斗 | `nodeBattle(): BattleInit | null`，当前节点是未结算的战斗节点时给开战输入；`settleBattle(settlementKey, summary, timeline)`，幂等 |
| 工坊 | `forge(blueprintId)`、`enhanceEquipment(itemUid)`、`decomposeEquipment(itemUid)`（§3.1） |
| 进阶 | `promoteHero(heroUid)`（§3.3） |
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
- 美术资源沿用现有编号：英雄行带 `artId`，取值见计划 §2.2 的映射表。怪物与 Boss 是新增资源，编号规则由内容线在数据契约里定。
- 文本直接写中文，不走词条 id。只做 zh-CN。
- 表清单 v0（内容线在 `doc/contracts/sgcity-data.md` 定稿字段）：

| 表 | 内容 |
|---|---|
| `class` | 6 职业：职责、默认站位、自动行为、手动技方向 |
| `hero` | 12 英雄：职业、阵营、获取方式、基础属性与成长参数、技能、`artId` |
| `skill` | 英雄、怪物、Boss 的技能。效果的结构按 `sgcity-battle.md` |
| `building` | 庄园、酒馆、工坊、仓库：各级成本、产量、容量 |
| `resource` | 银两、粮草、木材、精铁、蓝图 |
| `map` | 3 张图：解锁条件、6 个探索节点加 1 个 Boss 的规则、推荐战力、粮草消耗、敌人组 |
| `event` | 6 个事件模板，每张图一套文本：选项、成本、效果 |
| `equipment` | 武器、铠甲、军印：品质、基础属性、强化成本、来源 |
| `enemy` | 三张图用到的怪物与三名 Boss：名字、属性、技能、美术键 |
| `progression` | 10 级、20 级两次进阶：成本、加成 |
| `balance` | 全局常量：初始资源、生产速率、离线封顶、招募价格 |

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
| `doc/reports/sg1b-6-integration.md` | 第一批集成评审：合并结果、集成方修复、两条线的独立评审发现、待修清单 | 集成方 |
| `app/tests/sg-testkit.ts` | 集成测试夹具：真实表 + 真实引擎 + 真实存档，只换时间和存储。写跨线测试一律用它 | 集成方 |

## 10. 提交与报告

- 提交信息用任务号做前缀，一次提交只做一件事：`feat(sg1a-2): 战斗核心固定步长推进`。
- 每条 bash 命令显式 `cd` 到自己的工作树。多工作树并行时，“当前目录”不可靠。
- 交付报告写在 `doc/reports/<分支名>.md`，包含五部分：做了什么；`npm run check` 的输出原文；未决项，每条标 owner；给其他线的须知；`git log --oneline standalone-wechat-sgcity..<分支>` 的结果。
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
