# 《三国模拟城池》领域会话契约（sgcity-session）

主线达成目标后去试炼塔，先执行与带奖励回城相同的确认和结算，取消或结算失败时不切换。塔外可返回探索选图。重伤提示只引导玩家去医帐或换编队，不自动消费草药，不强制更换队员。

> 早期切片与线性节点示例保留作兼容说明。后续变更见[接缝契约](sgcity-seams.md)，配置查 [sgcity](../../shared-config/sgcity/)，领域状态与命令签名查 [types.ts](../../app/assets/scripts/standalone/domain/types.ts)。

> 版本：v1.0（2026-12-01，sg1c-3）  
> 入口：`standalone/domain/session.ts` 的 `createSession`。页面只调用本文命令，不直接修改状态。

## 转职选择与后期体验（2026-12-17）

后期调平试验保留首通前四倍练兵，比较官渡至五丈原的练兵等级上限，荆州普通战只调整首通前血量。按整条路线失败数核验，防止卡点转移到后续首领。

30 级未选分支时双方均显示选择按钮，60、90 级只可沿当前分支升级。显示每条分支的作战场景、套装建议和技能费用。选定、进阶和重修均不自动改写装备归属或其他编队站位。重修确认后保留等级与装备，回到新分支一阶，清除个人和三套方案旧职业技能规则。远征与塔内不可重修，待结算战斗不可转职。各图首通前的练兵和机关参数以本轮对照记录为准。

## 1. 生命周期与持久化

```ts
createSession({
    config,                 // loadSgcityConfig 的返回值，结构类型兼容即可
    engine,                 // contract/battle.ts 的 BattleEngine
    persistence,            // StatePersistence<GameState>
    now,                    // 注入 Unix 毫秒，领域层不读系统时间
})
```

- `load().reason === 'empty'`：按资源表与 `balance.initialHeroIds` 创建新档并立即保存。
- `unrecoverable`、存档结构不合法或初始保存失败：创建会话失败并给出原因，不能用默认档静默覆盖损坏档。
- 每次成功改变资源或进度的命令先保存新状态，保存成功才替换内存快照；保存失败则命令失败且内存不变。
- `flush()` 原样保存当前状态，供切后台调用。
- `subscribe` 返回退订函数；监听器收到新的只读快照。重复结算等无变化命令不广播。

## 2. 状态结构（saveVersion = 1）

| 字段 | 含义 |
|---|---|
| `saveVersion/saveId/createdAt/updatedAt` | 存档元信息 |
| `resources` | 五种资源的当前整数数量 |
| `lastProductionAt` | 上次生产结算时间，Unix 毫秒 |
| `buildings` | 建筑 id → 当前等级 |
| `heroes` | 英雄实例 uid → 等级、经验、进阶次数、七槽装备与各部位强化等级 |
| `formation` | 6 个位置的英雄 uid 或 null，前三格前排，后三格后排 |
| `items` | 装备实例 uid → 蓝图 id、词条和锁定状态。旧强化等级迁移后清零 |
| `knownBlueprintIds` | 已解锁的装备蓝图 id，去重 |
| `maps` | 地图解锁、首通、最佳分数与最佳回合数 |
| `expedition` | 当前探索；无探索时为 null |
| `settlements` | `settlementKey → outcome/checksum`，用于幂等 |
| `nextItemSeq/nextExpeditionSeq` | 本地实例序列 |
| `settings` | `bgm/sfx` 布尔开关 |

探索状态保存：`id/mapId/seed/nextNodeIndex/attempt`，以及可选的 `pendingNodeId/pendingEventId/pendingSettlementKey`。种子、节点位置和待结算战斗都入档，重进不会重摇事件或换敌人。

导出 `sgcitySaveSchema`：`{ saveVersion: 1, validate: validateGameState, migrate: {} }`。首版无迁移；后续版本只能逐版本追加迁移函数。

## 3. 通用返回与原子性

```ts
type Result<T> =
    | { ok: true; value: T }
    | { ok: false; code: string; message: string; missing?: Record<string, number> };
```

- 所有命令先验证并计算完整草稿，再一次性提交；任何失败均不扣成本、不改经验、不推进节点。
- `costOf(kind, id)` 返回 `Result<{ cost, missing }>`；`kind` 为 `building/recruit/forge/enhance/promote`。
- `missing` 只列缺口，正值；资源不足错误码统一为 `INSUFFICIENT_RESOURCES`。
- 资源发放受当前仓库容量限制；离线生产同样受容量与有效时长限制。

## 4. 命令语义

### 4.1 城池与酒馆

S3 每名武将独立累计伤势时间，每满 1800 秒减一层，痊愈清除起算点。旧档从最近保存时刻起算，时钟回拨不倒退。战斗待结算时冻结名单，结算时先算旧伤再叠加新伤，上限三层。即时处理每层一份草药。庄园银、食、木、铁每名工人加基础产量 25%，草药线不派工。改派、升级前先按旧配置结算，按整数余量累积，不因频繁收取少给。第 4～8 图各两格固定草药，分别 2、3 份。

S2 首组在已开放池内优先霍峻、韩当、孙乾，缺人按同职业再按其他合法人选补位。已有组不重抽。S5 从二级、四级开始分别按组累计一流、绝世的连续未出现次数，达到第 10、30 组先选达标未拥有者，高档覆盖低档。旧按人计数的高档按每 3 人折 1 组，最多 29，低档从零起。每日换组一次，手动免费一次，后续每组 8 精髓。回拨不重置。

候选和直招共用普通报价，绝世和封神分别消耗 12、24 精髓。重复候选只扣银两并转化。二级起寻访消耗双倍银两和按档 10、15、20、30、45 精髓，不另收招募精髓。同组未购卡按实时拥有情况重新定价。首通各地图获得 10 精髓，塔普通、精英、首领分别获得 0、3、10，重复通关与扫荡不发。旧档按已首通的地图和塔层补发，与新档共用 firstClear 流水来源去重，不依赖宝箱领取状态。

名册和编队按实装生命 + 攻击 × 10 + 防御 × 8 + 速度 × 4 估算战力。autoFormation 可传方案 ID，一次落盘，指定方案只排健康武将，非活动方案不改当前出战队伍。无参保留原自动补位行为。

可选「带治疗」排布保留战力最高的健康治疗者，其余按战力，前后排按职业优先。按实际队友治疗动作、技能和实穿奇物判断，不以职业名推测。没有符合者时保留原阵容，提示原因。试穿预览同时列出两人套装件数和激活档位变化，换下奇物也提示失去的技能。

- `upgradeBuilding(buildingId)`：升级已存在建筑；满级返回 `MAX_LEVEL`。成本取目标等级行。
- `collectProduction()`：按庄园当前等级结算。有效秒数不超过 `offlineBaseSeconds + 仓库等级 × offlineSecondsPerWarehouseLevel`；时间回拨返回 0 收益且不改档。每次结算推进生产时间，避免反复领取同一时段。
- `recruitHero(heroId)`：仅未拥有且 `acquire=tavern` 的英雄；检查酒馆等级与固定成本。初始英雄不可重复招募。该命令与 `recruitCandidate` 均不设持有上限，重复候选仍按原规则转化。

### 4.2 编队与装备

S5 可在武将属性页指定一名替补见习。只在正式战斗胜利且发放经验时计 50% 向下取整，取实际参战者战前等级中位数减一为上限（最低 1 级）。见习者在编队或本场参战时不额外得经验。事件、扫荡、演练不发见习经验，达到上限不囤经验。

S7 首通前练兵试行。官渡、荆州、南中、五丈原网格普通战和精英战胜利，实际出战者在 18、26、34、40 级前分别获得额外三倍基础经验，额外部分最多补至该级，基础经验正常发放。已重伤未参战者不分网格战斗经验，参战后倒下者照常结算。见习只按原始经验计。首领、已通关地图、线性旧战、塔、事件、失败、重放不享受额外经验。

S4 强化归武将七部位。穿戴普通装或彩装后可升级对应部位，每级该装备基础属性 +5%，工坊每级开放 4 级，上限 20。基础费试用武器、战马 40 银 6 铁，其余 35 银 5 铁，乘下一等级。空槽及奇物保留级别但不生效。旧物品强化先按实际穿戴者迁移，背包旧装备按原始基础费的等差和计入待领补偿，每次按剩余库容领取，原物品强化字段清零。单件与批量分解统一保护，返表内铁、打造银的四分之一，不返部位费用。20 级进阶不耗残页。

S2 / S4 普通配方按集合补齐。白装开局全知，蓝紫分别由虎牢和赤壁首通补齐，橙装分别由洛阳、官渡、荆州补齐。红装按首通塔层补配方，读档不补成品。保留提前获得的有效配方。白蓝紫不耗残页，仍需工坊达标和材料足够。

- `setFormation(slots)`：数组长度必须为 6；同一英雄不可重复，空位以 null 表示。
- `autoFormation()`：健康优先，其次按战力选择，最多 6 名。
- `equipItem(heroUid, itemUid)`：英雄与装备必须存在；装备被其他英雄占用时返回 `EQUIPPED_BY_OTHER`。同英雄同部位已有装备时原子替换。
- `unequipItem(heroUid, slot)`：卸下指定部位；空槽为无变化成功。

### 4.3 探索与事件

- `startExpedition(mapId)`：地图必须已解锁，当前无进行中的探索，上阵 1～6 名健康武将。创建探索 id 与种子。
- `advanceNode()`：消耗本图粮草；有待处理战斗/事件时返回 `NODE_PENDING`。宝箱立即入仓并前进；战斗创建唯一 `settlementKey`；事件按种子从本图事件中确定。
- `chooseEventOption(optionId)`：检查当前事件选项与成本，原子扣费并发奖，随后清除待处理事件并前进。
- `retreat()`：结束探索；已入仓收益保留，未结算战斗不发奖。
- `previewRewardReturn()` 与 `returnWithRewards(preview)`：仅限当次网格远征完成主目标且无待处理战斗或事件。预览包含 `expeditionId`、`gained`、`overflow`，提交重算并校验三者，变化时须重新预览。入库与结束远征一次保存，失败可重试。详见网格契约 §7。
- `moveTo` 在负重不足时通过 `uncollected` 返回本格未带走的物资，已采集坐标与奖励一并保存。
- 粮草不足返回 `INSUFFICIENT_RESOURCES` 且节点不推进。粮草可通过庄园恢复。

### 4.4 战斗接缝

- `nodeBattle()`：当前节点为待结算战斗时返回 `BattleInit`，否则返回 null。
- 我方由当前上阵成员、等级、进阶与装备计算属性；敌方由节点敌人组拼装。uid 分别为英雄 uid 与 `敌人id:数组下标`。
- `seed = hash(探索种子 + 节点 id + attempt)`；`tickRate/maxTicks` 取 balance。
- sg1c-4 前，技能编译器按 v0 接缝生成占位技能；正式集成必须使用 skill 真表，不允许以空效果占位包验收战斗数值。
- `settleBattle(key, summary, timeline)`：
  1. `key` 已在 `settlements` 中：返回 `ok + duplicate=true`，账面完全不变；
  2. 否则必须与当前待结算 key 完全一致；
  3. 胜利才发节点奖励、蓝图与经验，并推进节点；失败/超时只记结算并允许重新消耗粮草挑战；
  4. Boss 胜利更新首通、最佳分数与后续地图解锁；
  5. `timeline` 只接受整数 tick 的指令序列，本版由战斗线负责事件校验和，领域层保存摘要校验和。

Boss 分数：`地图序号 × base + 剩余生命千分比 × hpWeight + 存活数 × aliveWeight - 回合数 × roundPenalty`，最低为 0；仅保存更高分及其回合数。

### 4.5 工坊与进阶

- `forge(blueprintId)`：普通装备须蓝图已知、工坊等级覆盖品质、材料足够。地图和塔层只用于获取与指路。费用预览与打造共用判定，成功后生成独立装备实例。
- `enhanceEquipment(itemUid)`：未达到 `maxEnhanceLevel`；成本为 `enhanceBaseCost × (当前强化等级 + 1)`。
- `decomposeEquipment(itemUid)`：已装备实例必须先卸下；返还固定材料。
- `promoteHero(heroUid)`：按 10/20 级顺序进阶；等级或资源不足返回失败与 missing，不吞材料。

**彩色专属（品质 6）例外规则**（总表 §6）：彩色专属沿用独立分支，普通蓝图和普通品质上限的调整不改变其条件。

- `forge(blueprintId)`（彩色）：校验顺序为「同款唯一 → 工坊等级 → 绑定武将与其转职阶数 → 专属剧情 → 材料」。条件满足即解锁该款打造蓝图并出成品，写入 `ownedUniqueEquipment` 与 `signatureUnlocks`。
- 同款重复打造在**扣费前**失败（`UNIQUE_ITEM`），错误信息指出已有那件；导入、迁移、连点与后台恢复共用同一唯一索引校验。
- 条件不足返回明确原因：工坊等级不足（`QUALITY_LOCKED`）、未拥有绑定武将（`SOURCE_MAP_LOCKED`）、转职阶数不足（`QUALITY_LOCKED`）。
- `enhanceEquipment(itemUid)`：彩色专属**可以**强化（只改基础属性，不放大固定特性）；奇物（品质 0）不可强化。
- `decomposeEquipment(itemUid)` / `decomposeItems(uids)`：彩色专属不可分解、不可作为材料，返还为空。
- `equipItem(heroUid, itemUid)`：彩色专属是绑定装备，装备给非绑定武将返回 `INVALID_ARGUMENT`，并写明绑定武将是谁。
- `costOf('forge', blueprintId)`：彩色专属只返回材料缺口与彩色专属自己的锁（工坊等级 / 绑定武将 / 转职阶数 / 同款已拥有），不返回普通蓝图的 `blueprintLocked` / `sourceMapLocked` / `qualityLocked`。
- 专属剧情：`unlockSignature(storyId)` 校验该 id 确实是配置中 120 款彩装引用的 `signatureUnlockId` 之一，成功后永久写入 `signatureUnlocks`；重复调用幂等。`costOf` 用 `storyLocked` 表示剧情未完成。打造成功后同时记录 `equipmentId` 与对应 `signatureUnlockId`。

关羽《千里走单骑》先以虎牢重演做可玩篇章。详情页给出出征入口，关羽上阵的队伍在网格远征中击败华雄后，在战斗结算中写入剧情凭证。取令经正门与沿侧路抵达均可完成。旧档已有凭证直接保留，工坊与转职要求沿用现有配置。

### 4.6 设置

- `setSetting('bgm'|'sfx', boolean)`：只修改本地设置；相同值返回成功但不重复广播。

## 5. 错误码

`UNKNOWN_ID`、`INVALID_ARGUMENT`、`INVALID_STATE`、`MAX_LEVEL`、`ALREADY_OWNED`、`NOT_OWNED`、`BUILDING_LOCKED`、`MAP_LOCKED`、`EXPEDITION_ACTIVE`、`NO_EXPEDITION`、`FORMATION_INCOMPLETE`、`DUPLICATE_HERO`、`DUPLICATE_EQUIPMENT`、`EQUIPPED_BY_OTHER`、`ITEM_EQUIPPED`、`BLUEPRINT_LOCKED`、`SOURCE_MAP_LOCKED`、`QUALITY_LOCKED`、`LEVEL_REQUIRED`、`INSUFFICIENT_RESOURCES`、`NODE_PENDING`、`NO_PENDING_EVENT`、`UNKNOWN_OPTION`、`BATTLE_KEY_MISMATCH`、`PERSISTENCE_FAILED`。

## 6. 必测性质

1. 任意合法/非法命令序列后资源不为负，英雄和装备不重复占用，队伍不超过 6 人。
2. 锁定地图不能进入；粮草不足不能前进；失败命令前后快照深相等。
3. 相同结算键重复调用成功但账面不变；不同键不能冒领当前战斗奖励。
4. 时间回拨无收益；离线生产不超过时长与仓库双上限。
5. 进阶失败返回缺口且不扣资源。
6. 同种子、同初始状态、同操作序列的状态快照深相等。
7. 固定种子的长随机命令游走不出现无合法恢复路径的死局；粮草为 0 时推进注入时间后可恢复。

## 7. 集成方补充（2026-12-01，两条线合并后）

以下由集成方落地，已有测试钉住（`app/tests/sg-integration-*.test.ts`）：

- **`GameSession.loadInfo`**：`{ source: 'new' | 'main' | 'backup'; migratedFrom?: number }`。创建会话时的存档来源，创建后不变。`backup` 必须提示玩家“已从备份恢复”。
- **启动失败改用可识别的异常**（命令层面仍然一律走 `Result`，不抛）：
  - `SaveUnrecoverableError`，`code` 为 `SAVE_UNRECOVERABLE`：两槽都不可用。页面必须明确提示，由玩家决定是否重开，不得静默开新档。
  - `SaveWriteError`，`code` 为 `SAVE_WRITE_FAILED`：新档第一次保存就失败（平台存储不可写）。
  - 两者从 `standalone/domain` 导出。此前这里抛的是普通 `Error`，存档引用对不上内容时每次启动都抛，玩家永远进不了游戏。
- **`createSgcitySaveSchema(config)`**：带内容引用校验的存档描述，正式接线用它（见 `sgcity-save.md` 变更记录 3）。`sgcitySaveSchema` 只校验结构，留给单测。
- **技能装配整份转交**：`battle-adapter` 此前只拷贝六个字段，`auto / target / intervalTicks / autoEnergyThreshold / priority / phase / phaseTable / charge` 全部丢失，Boss 机制与职业线目标规则在开战时静默失效。现在整份深拷贝；技能表缺行直接抛错。`DomainSkill` 类型同步补齐这八项。
- **领域测试夹具补上技能表**：此前夹具没带 `skill.json`，整份领域测试跑的是“技能行缺失”的兜底分支。

早期集成评审记录如下，后续修复见本节下文。

1. 加载时没有内容对账：以后新增地图，旧存档的 `maps` 里没有这条，`refreshMapUnlocks` 会抛 TypeError；远征里悬空的地图 / 节点 / 事件 id 同样会让命令抛错。
2. `collectProduction` 每次调用各自取整：调用间隔短于产出周期时产量全部丢失（每秒调用一小时得 0），而界面定时器恰恰会这么调。
3. 经验表尾部有两个 0，19 级升 20 级被当作“无需经验”直接中断，20 级永远到不了，第二次进阶成为死内容。
4. 伏兵事件两个选项都要粮草，粮草不足时没有免费出路。
5. `costOf('forge')` 不反映蓝图 / 来源地图 / 工坊品质三把锁；`settlements` 只增不减；初始编队站位与 §2.4 的前后排建议相反。

## 8. 第二批变更（sg2c-1，2026-12-01）

- **存档版本 1 → 2**：新增 `productionRemainder`，以百万分之一资源为单位保存每次生产结算的零头（千分之一精度下每秒收菜一小时会差 3~4 单位）。任意调用节奏下，一段时间内的总产量与一次性结算相差不超过 1 个单位；没有实际收益且零头未变化的调用不写存档。迁移 1→2 补齐该字段为 0，旧档资源不丢。
- **加载内容对账**：读档后按当前配置表补齐缺失的地图条目（未解锁），结束指向不存在地图 / 节点 / 事件的远征，清理悬空的蓝图与装备引用；对账产生的变更会在启动后第一次提交时落盘。`knownBlueprintIds` 中指向已删除装备的条目会被移除。
- **结算摘要校验**：`settleBattle` 校验摘要的 tick / 回合数结构自洽（rounds 必须等于 `ceil(ticks / tickRate)`，ticks 不超过上限），防止伪造摘要把「0 回合满分」送进成绩记录。**没有**用 `simulate(init, timeline)` 复算校验和：当前引擎把被拒指令计入校验和（评审 A14，归战斗线 sg2a-2），手动策略每 tick 尝试冷却中的技能会产生大量被拒事件，只含被接受指令的时间线无法复现同一校验和；待 A14 落地后由集成方接线复算，内容线不重复修引擎。
- `bestRounds` 只在有效成绩（rounds > 0）时更新，首通 0 分不再写入 0 回合。
- `costOf('forge')` 对普通装备返回材料、蓝图和工坊品质缺口（2026-12-17 A 批取消来源地图首通锁）。
- `settlements` 保留最近 300 条，防止长期刷图把存档撑大。
- 伏兵事件“迎战”免费；酒馆旧持有上限已由 2026-12-17 A 批取消，`recommendedPower` 改为与编队战力公式同量纲的展示值。

## 9. 变更记录补（2026-12-03）

| # | 日期 | 内容 |
|---|---|---|
| 1 | 2026-12-03 | CA-03/CA-04：三套编队方案成为战术/期望装备/自动模式的唯一权威，新增方案预览与保存范围命令；七槽统一，`seal` 仅作为迁移源；`setTactics` 降级为写当前方案默认值。失败不改档。 |

## 10. 城门目标追踪（P1，2026-12-08）

**来源**：路线图第五节「在城门挂一个自己的目标」。玩家在装备或奇物详情页点「追踪」，城门军令旗幡上显示目标名称、还差什么、去哪里找；隔日回访能据此找到入口。

**追踪对象**：装备/奇物蓝图 id（`config.equipment[].id`），不是实例 uid。原因：玩家追踪的是「想要哪件」，未获得时还没有实例；已获得后用唯一索引/实例判断完成。奇物唯一、固定来源，不追踪实例。

**状态字段**：`GameState.trackedGoal?: TrackedGoal | null`，旧档缺失视为 `null`（不升 `SAVE_VERSION`，走对账补齐）。结构：
```
interface TrackedGoal {
    blueprintId: string;   // config.equipment id
    name: string;          // 快照名，防止配置改名后城门显示空白
    sourceLabel: string;   // 快照来源，“去哪里找”的短文案
}
```
只存一条；再次追踪覆盖旧目标（可替换），可取消。目标随存档提交，切后台/杀进程不丢。

**命令**（均走 `committed`，失败不改档）：
- `trackGoal(blueprintId)`：蓝图必须存在于配置；写入目标快照，覆盖旧值。
- `clearTrackedGoal()`：置 `null`。
- `getTrackedGoalView()`：只读，派生「还差什么/去哪里找/是否完成」，不落盘。

**完成与缺口判定**（读模型，全部由当前状态 + 配置派生，不写回）：
- 奇物（`row.unique`）：`ownedUniqueEquipment` 含该 id → 完成；否则「固定来源 · 去 {来源地图} 获取」。
- 普通装备：已有该蓝图成品即完成。未解锁时指向地图或塔层；已知蓝图按工坊品质、材料缺口提示，均满足时才显示可打造。
- 来源地图由 `row.sourceMapId` 映射地图名；`tower-*` 映射「试炼塔第 N 层」；无来源显示「来源未知」。

**UI 边界**：
- 入口只在装备详情页；不新增独立可点区到城门（军令旗幡内加两行只读文字），避免热区重叠门禁。
- 城门展示优先级：军令仍是唯一主行动；追踪行只读、不可点，紧急入口（伤兵/首图未通/塔/任务）完全保留。
- 旧档、无名蓝图、来源缺失都不能让城门报错；快照字段只作展示兜底。

**必测**：设置/替换/取消、旧档对账为 null、完成判定（奇物唯一索引、普通实例）、读模型不落盘、存档往返后目标仍在。

## 11. 养成收益比较（P1，2026-12-10）

> 来源：路线图 §四 P1「武将、装备与转职预览显示换装前后数值、技能变化和受影响的编队；庄园缺料提示定位到对应产出」；§七 配队问题之二「沿着这个打法走，还是换一条职业分支？」。

- **转职/进阶差值（`statDelta`）**：`ProfessionStagePreview` 每阶新增四维绝对差值。
  口径 = 假想英雄（`{...hero, branchId: 该分支, professionRank: 该阶}`）过一遍
  `heroStats` 纯函数，与当前实际 `heroStats` 相减；不改状态、不写档、不含随机。
  差值一律相对当前实际状态：恰在当前阶的省略字段；已过的阶是「退回此阶」的
  负差值（读模型如实给出，UI 只对未完成阶显示）；未到的阶是前瞻。非当前分支
  同样计算——玩家在转职页能并排看到「沿这条走到 60 级」与「改走另一条到 60 级」
  各差多少。
- **重修差值（`respec.delta`）**：重修会把阶位回到一阶（既有语义，等级/装备保留），
  所以差值按「假设已重修到目标分支一阶」计算，常为负，如实显示不美化；
  `respec.targetBranchName` 标明比较对象。
- **换装差值读模型（`previewEquipDelta(itemUid, heroUid)`）**：把试穿差值从
  EquipmentDetailView 的就地 heroStats 拼装收进领域层，并扩展到**已穿戴装备**——
  换人 = 原穿戴者卸下 + 目标穿上，双方各给 `before/after/delta`；
  目标同槽位被顶掉的装备记 `replacedItemName`；奇物（trinket）的 `fixedSkillId`
  变化记 `skillChange`（from→to，技能名）；绑定不匹配等原因给 `problem`，不给数值。
- **原子换人命令（`reassignItem(itemUid, toHeroUid)`）**：已穿戴装备换人需要
  「卸下 + 穿上」两步，UI 分开调会在两步之间留下卸下状态；本命令一次完成，
  校验与 `equipItem` 同口径（绑定、同槽幂等），原命令保留不动。
- **缺料来源定位（`missingSources`）**：`ProfessionStagePreview` 与重修费用缺口
  附 `资源 → 来源短语` 映射（如 `iron → 庄园·精铁生产线（时速 N）或探索矿点`）。
  来源知识集中在 `domain/resource-sources.ts` 纯模块：庄园时速按当前等级、工人和已首通分城政令，合并 `building.json` 与 `map.json` 现算，与 `getManorView` 同一公式；探索侧只写格型来源
  （矿点/草药格/食材格/宝箱事件），不保证具体坐标。转职页缺料行带「去庄园」入口。
- **受影响编队**：转职页身份区显示该武将的 `squadUsage`（复用详情页
  「方案名·前1/后2」口径，抽成 `ui/components.ts` 共享函数）；装备试穿差值行
  带目标武将的编队占用。
- 本节全部是**读模型与展示**：不改战斗装配、不改结算、不升存档版本；
  `statDelta`/`missingSources` 是派生数据，不进存档。

**必测**：两分支同阶差值方向随被动不同而不同、已完成阶省略；重修差值按一阶
计算且如实为负；`previewEquipDelta` 未穿戴/已穿戴换人（双方差值、replaced、
技能变化）、绑定拒绝；`reassignItem` 原子成功与绑定拒绝；缺料来源短语含
庄园产线名与探索来源。

### 2026-12-16 赵云个人篇

《长坂救主》与《千里走单骑》只在对应网格首领胜利时结算，未完成时禁止直接调用 `unlockSignature` 点亮。赵云须健康上阵，在荆州迷阵的流民事件选择交付粮草，再于同次出征随队破阵。救援记录写入本次远征的 flags，返城清空，重开保留。已完成的旧档保留记录，工坊等级、转职及材料条件仍独立校验。

塔层预览的 `openable` 排除尚未解锁的登塔门。普通层翻开出口通关。精英层须击败固定精英，首领层须击败入口侧两处固定哨兵和首领。`guardTargets` 给出目标坐标及击败状态，最后一个守关目标获胜后自动首通。击败随机敌人不解锁出口，也不提前推进续打层。空敌组禁止开战或发奖，旧档待战格沿用原种子补齐敌人。已领首通奖励不回收、不重复发放。

职业页先展示双方定位和站位，再切换查看技能、费用、缺口与重修。装备详情按属性、套装、换装前后收益和管理操作分区，长说明换行，换人保留双方得失。战斗结束分列己方倒地次数与敌方最终倒下人数。
彩色专属装备来源标注绑定武将与工坊，享受部位强化。仅零品质奇物显示奇物固定效果与不可强化提示。技能时长按战斗帧率换算成秒展示。

首图通关当次将试炼塔最高可选层至少设为 1。旧档已通首图却仍为 0 的，在载入时补开第一层并持久化。不发首通奖，不提前开放第二层，不重置爬塔进度。
塔页以最高通关层为起点，查找后续首通奖励中最近的红装，展示层号和装备名。红装拿完改指向下一首领层，全部完成后标记通关。

## 分城经营（2026-12-18）

- 规则见[八地分城经营](../../docs/2026-12-18-八地分城经营.md)。地图配置的 estate 记录地名、民生资源、军需资源和调配量。MapState.decree 为可选字段，缺省均衡，仅已首通地区有效。对账清理失效政令，不更改旧档收益。
- previewEstates(draft, hours) 只读比较现状与草案，包含已经过的生产时间、离线封顶与剩余仓容。hours 取 1 或 8。可选的备料试算仅跟随已追踪且无非材料门槛的配方。
- issueDecrees(draft) 接收有变化的地图与目标政令，批量校验，先结旧收益再换政令，只保存一次。
