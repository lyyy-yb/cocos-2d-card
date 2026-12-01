# 《三国模拟城池》领域会话契约（sgcity-session）

> 版本：v1.0（2026-12-01，sg1c-3）  
> 入口：`standalone/domain/session.ts` 的 `createSession`。页面只调用本文命令，不直接修改状态。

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
| `heroes` | 英雄实例 uid → 等级、经验、进阶次数与三槽装备 |
| `formation` | 4 个位置的英雄 uid 或 null；0/1 前排，2/3 后排 |
| `items` | 装备实例 uid → 蓝图 id、强化等级 |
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

- `upgradeBuilding(buildingId)`：升级已存在建筑；满级返回 `MAX_LEVEL`。成本取目标等级行。
- `collectProduction()`：按庄园当前等级结算。有效秒数不超过 `offlineBaseSeconds + 仓库等级 × offlineSecondsPerWarehouseLevel`；时间回拨返回 0 收益且不改档。每次结算推进生产时间，避免反复领取同一时段。
- `recruitHero(heroId)`：仅未拥有且 `acquire=tavern` 的英雄；检查酒馆等级与固定成本。初始英雄不可重复招募。

### 4.2 编队与装备

- `setFormation(slots)`：数组长度必须为 4；同一英雄不可重复，空位以 null 表示。
- `autoFormation()`：按当前战力选取最多 4 名英雄，优先把护卫/猛将放前排，其余放后排。
- `equipItem(heroUid, itemUid)`：英雄与装备必须存在；装备被其他英雄占用时返回 `EQUIPPED_BY_OTHER`。同英雄同部位已有装备时原子替换。
- `unequipItem(heroUid, slot)`：卸下指定部位；空槽为无变化成功。
- 开始探索要求 4 个位置均有英雄，避免把不完整编队误当成教学通关队伍。

### 4.3 探索与事件

- `startExpedition(mapId)`：地图必须已解锁，当前无进行中的探索，队伍满 4 人。创建探索 id 与种子。
- `advanceNode()`：消耗本图粮草；有待处理战斗/事件时返回 `NODE_PENDING`。宝箱立即入仓并前进；战斗创建唯一 `settlementKey`；事件按种子从本图事件中确定。
- `chooseEventOption(optionId)`：检查当前事件选项与成本，原子扣费并发奖，随后清除待处理事件并前进。
- `retreat()`：结束探索；已入仓收益保留，未结算战斗不发奖。
- 粮草不足返回 `INSUFFICIENT_RESOURCES` 且节点不推进。粮草可通过庄园恢复。

### 4.4 战斗接缝

- `nodeBattle()`：当前节点为待结算战斗时返回 `BattleInit`，否则返回 null。
- 我方由当前 4 人编队、等级、进阶与装备计算属性；敌方由节点敌人组拼装。uid 分别为英雄 uid 与 `敌人id:数组下标`。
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

- `forge(blueprintId)`：蓝图已解锁、来源地图已首通、工坊等级覆盖品质；成功后生成唯一装备实例。
- `enhanceEquipment(itemUid)`：未达到 `maxEnhanceLevel`；成本为 `enhanceBaseCost × (当前强化等级 + 1)`。
- `decomposeEquipment(itemUid)`：已装备实例必须先卸下；返还固定材料。
- `promoteHero(heroUid)`：按 10/20 级顺序进阶；等级或资源不足返回失败与 missing，不吞材料。

### 4.6 设置

- `setSetting('bgm'|'sfx', boolean)`：只修改本地设置；相同值返回成功但不重复广播。

## 5. 错误码

`UNKNOWN_ID`、`INVALID_ARGUMENT`、`INVALID_STATE`、`MAX_LEVEL`、`ALREADY_OWNED`、`NOT_OWNED`、`BUILDING_LOCKED`、`MAP_LOCKED`、`EXPEDITION_ACTIVE`、`NO_EXPEDITION`、`FORMATION_INCOMPLETE`、`DUPLICATE_HERO`、`DUPLICATE_EQUIPMENT`、`EQUIPPED_BY_OTHER`、`ITEM_EQUIPPED`、`BLUEPRINT_LOCKED`、`SOURCE_MAP_LOCKED`、`QUALITY_LOCKED`、`LEVEL_REQUIRED`、`INSUFFICIENT_RESOURCES`、`NODE_PENDING`、`NO_PENDING_EVENT`、`UNKNOWN_OPTION`、`BATTLE_KEY_MISMATCH`、`PERSISTENCE_FAILED`。

## 6. 必测性质

1. 任意合法/非法命令序列后资源不为负，英雄和装备不重复占用，队伍不超过 4 人。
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

集成评审里发现、留给内容线在第二批处理的事项（详见 `doc/reports/sg1b-6-integration.md`）：

1. 加载时没有内容对账：以后新增地图，旧存档的 `maps` 里没有这条，`refreshMapUnlocks` 会抛 TypeError；远征里悬空的地图 / 节点 / 事件 id 同样会让命令抛错。
2. `collectProduction` 每次调用各自取整：调用间隔短于产出周期时产量全部丢失（每秒调用一小时得 0），而界面定时器恰恰会这么调。
3. 经验表尾部有两个 0，19 级升 20 级被当作“无需经验”直接中断，20 级永远到不了，第二次进阶成为死内容。
4. 伏兵事件两个选项都要粮草，粮草不足时没有免费出路。
5. `costOf('forge')` 不反映蓝图 / 来源地图 / 工坊品质三把锁；`settlements` 只增不减；初始编队站位与 §2.4 的前后排建议相反。
