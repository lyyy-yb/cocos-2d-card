# 《三国模拟城池》网格探索契约（sgcity-grid）

> 版本 v1.0（2026-12-01，sg4c-1 起草）  
> 本文保留首图网格和 v2 → v3 迁移约定。扩图与塔层见[玩法总表](../../docs/三国模拟城池-探索与试炼塔玩法总表-v1.md)。
> 归属：内容线（WorkBuddy）起草并维护；客户端轨按本文 §10 取图、按 §5 调命令；集成方评审。  
> 产品结构见[可玩性基线](../../docs/三国模拟城池-可玩性重构计划-v2.md)，当前任务见[项目入口](../../README.md)。
> 上位接缝：`doc/contracts/sgcity-seams.md` §5（领域会话）、§7（数据表）。本文只定义网格探索这一层，不改那两份文档已冻结的形状。

---

## 1. 范围与不变项

本契约把探索从「线性节点列表」改为「9×12 网格地图」，只做切片的一张图（涿郡近郊 `map-01`）。以下不变项必须保持：

- 所有数值是整数；比率用千分比（1000 = 100%）；随机走确定性种子，种子入档；不读系统时间、不用 `Math.random`。
- 页面仍只调用 `standalone/domain/session.ts` 的会话命令，不直接改 `GameState`。
- 战斗仍通过 `nodeBattle()` / `settleBattle()` 接缝；本文只改「从哪个格子进入战斗」，不改战斗契约的对外形状。
- 城池资源 id 不变（`silver/food/wood/iron/blueprint`）；本文新增的城池资源只有 `herb`。「粮草」「食材」是远征内状态，**不是**城池资源栏的字段。
- 资源命名遵照计划 §3.7 的三态表：`food` 只是显示名从「粮草」改为「食物」（id 不改）；「粮草」指本次远征续航，「食材」指 carried 里的原料。三者在代码里用不同键，不得混用。

## 2. 地图结构与格子类型

### 2.1 网格

- 每张图一个 `width × height = 9 × 12` 的网格，共 108 格；坐标 `x ∈ [0, 8]`、`y ∈ [0, 11]`，原点在左上角。
- 格子键统一写作 `"x,y"`（如入口 `"0,11"`）。所有集合（visited/visible）用这个键，不存对象引用。
- 布局 = **手工布置 + 种子随机扰动**：入口、Boss、任务点、属性门槛格、门与钥匙格由手工固定；扰动只决定「空地里藏什么」（空地 → 战斗/事件/宝箱/矿点/草药/食材），**不改**上述关键格的位置与类型。

### 2.2 格子类型枚举（字符串字面量）

| 值 | 名字 | 落格规则 | 进入效果 |
|---|---|---|---|
| `empty` | 空地 | 手工或扰动产生 | 无 |
| `battle` | 战斗 | 手工固定或扰动产生 | 进入待结算战斗，用该格的敌人组 |
| `elite` | 精英 | 手工固定 | 进入待结算战斗，敌人更强，奖励更高 |
| `event` | 事件 | 手工固定或扰动产生 | 按种子从本图事件中确定一个 |
| `chest` | 宝箱 | 手工固定或扰动产生 | 奖励进 carried；蓝图类直接入仓（见 §7.3） |
| `mine` | 矿点 | 手工固定 | 采集木材/精铁进 carried |
| `herb` | 草药 | 手工固定 | 采集草药进 carried |
| `forage` | 食材采集 | 手工固定 | 采集食材进 carried |
| `quest` | 任务点 | 手工固定 | 交付/领取任务物品；首通奖励直接入仓 |
| `boss` | Boss | 手工固定，唯一 | 进入 Boss 战；胜利更新首通并解锁后续 |
| `entry` | 入口 | 手工固定，唯一 | 出征起点；走回此处可无损入仓回城 |
| `hidden` | 隐藏格 | 手工固定 | 未揭示时视同不可通行的迷雾；揭示后按其内容生效（内容由手工指定） |
| `gate` | 门槛格 | 手工固定 | 队伍属性合计达标，且满足可选令牌门槛才可进入；未达标返回 `GATE_LOCKED` |
| `wind` | 风向台 | 手工固定 | 踩上后写入 `flagOnTake` 并清除 `flagClears` 中的对立风向；重复踩同一台不重复写 |
| `fireShip` | 火船 | 手工固定 | 踩上后写入 `flagOnTake` 表示本船已清除，一次性；改变 Boss 战敌方火船数量 |

`gate` 的门槛值写在地图数据的格子上（见 §2.3），不写死在代码里。校验器拒绝枚举外的值。令牌门槛是独立条件：属性达标但缺令牌同样拦下，提示缺什么。`wind`/`fireShip` 是赤壁样板的地图状态格，只作用于当前远征，不生成城池资源。

### 2.3 数据表扩展（`map.json`）

`MapRow` 在本批扩展以下字段，旧字段（`id/name/order/recommendedLevel/recommendedPower/foodCost/unlock/bossEnemyId/nodes`）保留不动，供第三批存档与结算兼容：

```ts
interface GridCell {
    x: number; y: number;
    type: GridCellType;             // §2.2 的枚举
    /** gate 格的门槛，缺省表示无门槛；requiresFlag 是额外的令牌条件 */
    gate?: { stat: 'str' | 'int' | 'dex'; required: number; requiresFlag?: string };
    /** 踩上该格后写入远征 flags 的令牌键（虎牢样板：tiger-token；赤壁样板：wind-east / fire-ship-1） */
    flagOnTake?: string;
    /** 踩上该格时先移除的令牌键；赤壁风向台用它清除对立风向 */
    flagClears?: string[];
    /** 已揭示格的显示名；风向台/火船用它把地图上的字写清楚，缺省按类型取名 */
    name?: string;
    /** battle/elite/boss 格的敌人组；与 nodes 里的敌人组同结构 */
    enemyIds?: string[];
    /** 该格的固定奖励（chest/mine/herb/forage/quest/boss），进 carried 或直接入仓见 §7.3 */
    reward?: ResourceCost;
    blueprintIds?: string[];
    /** 固定事件 id；event 格按种子从 map 的 eventPool 里选，本字段缺省 */
    eventId?: string;
    /** hidden 格揭示后的真实类型；缺省为 empty */
    revealsAs?: GridCellType;
}

interface MapRowV3 extends MapRow {
    grid: {
        width: 9; height: 12;
        /** 手工固定的格子；未列出的坐标是扰动空地 */
        cells: GridCell[];
        /** 扰动空地时允许出现的类型及相对权重，键为 GridCellType */
        shufflePool: Partial<Record<GridCellType, number>>;
        /** 本图事件 id 池（event 格按种子取） */
        eventPool: string[];
    };
}
```

- `cells` 必须含且只含一个 `entry` 与一个 `boss`；`quest`/`gate` 至少一个；坐标不得重复、不得越界。
- `shufflePool` 只允许 `battle/event/chest/mine/herb/forage/empty`；不得出现 `entry/boss/quest/gate/hidden`。
- 种子扰动算法见 §3，写在 `standalone/domain/`，校验器只验数据形状。

## 3. 种子生成与可达性约束

### 3.1 扰动算法（纯函数）

```
扰动只作用于「手工 cells 未列出的坐标」：
  1. 用 hash(seed, mapId, x, y) 取该格的稳定随机值 r ∈ [0, 1000)
  2. 按 shufflePool 的权重区间落类型（权重和 1000；缺省 empty）
  3. 结果写入运行时网格，不入档（每次按 seed 重算，保证同种子同布局）
```

入口、Boss、任务点、门槛格、门与钥匙格因为在 `cells` 里手工固定，永不被扰动覆盖。

### 3.2 每个种子必须满足的约束（写进校验与性质测试）

1. 入口到 Boss 广度优先可达，路径上每格的 `gate` 都按「队伍属性可达」判定（见 §6.3）。
2. 关键 NPC / 任务物品所在格可达；若任务物品是钥匙，必须存在一条路径先拿钥匙再过门。
3. 必需资源（到达 Boss 的最短通关消耗）不超过地图上可获得量的下限：扰动后仍满足「草药/食材/粮草产出 ≥ 最短路径消耗」。
4. 若某种子不满足，校验失败并指出「地图 id + 种子 + 违反的约束编号」，绝不静默换种子。

首图回归检查固定种子的连通性、资源下限及钥匙先于门。

## 4. ExpeditionState v3

### 4.1 形状

```ts
interface ExpeditionStateV3 {
    id: string;
    mapId: string;
    seed: number;
    /** 入口坐标，回城判定用 */
    entry: { x: number; y: number };
    /** 当前坐标 */
    pos: { x: number; y: number };
    /** 已访问格键集合 */
    visited: string[];
    /** 当前可见格键集合（含 visited） */
    visible: string[];
    /** 本次远征续航，归零后进入 6 格宽限 */
    rations: number;
    stepsAfterEmpty: number;       // 0..6；到 7 强制回城
    /** 未入仓奖励；含食材键 ingredient */
    carried: ResourceBag;
    /** 本次远征已入仓的累计量；仅统计，不重复发奖 */
    secured: ResourceBag;
    camps: number;                 // 已用扎营次数 0..3
    load: number;                  // carried 当前负重
    /** 本次远征已取得的令牌键；旧档缺省为空数组，不影响无令牌地图 */
    flags?: string[];
    /** 战斗/事件接缝，沿用 v2 语义 */
    pendingNodeId: string | null;
    pendingEventId: string | null;
    pendingSettlementKey: string | null;
    attempt: number;
}
```

`ResourceBag` = `Partial<Record<ResourceId | 'ingredient', number>>`，其中 `ingredient`（食材）与 `herb`（草药）是本批新增的键；`herb` 是城池资源，`ingredient` 只在 carried 里。

### 4.2 负重

- 每类资源有单位重量，写在 `balance.json`（见 §7.1）；`load = Σ carried[k] × weight[k]`。
- `load` 上限 `carryCapacity` 写在 `balance.json`，出征与拾取时都要校验；超限的拾取被拒，玩家须用 `dropItem()` 丢弃后再拾。

## 5. 命令

页面只调用下列会话命令；全部返回 `Result<T>`，失败时不改任何状态，并指出失败位置。

| 命令 | 语义 |
|---|---|
| `startExpedition(mapId)` | 地图已解锁、无进行中探索、队伍有 1～6 人且无人重伤；按 `food → rations` 转换（带上限）创建 v3 探索 |
| `moveTo(x, y)` | 目标格必须与当前格相邻，或在已探索区域内存在可行路径（见 §6.2）；逐格结算，每格扣 1 粮草 |
| `camp()` | 消耗 carried.ingredient 做成 rations；每图 1~3 次 |
| `useScroll()` | 消耗 1 个回城卷轴，把全部 carried 入仓并回城 |
| `dropItem(key, amount)` | 从 carried 丢弃指定数量，降低 load；amount 为正整数且不超过持有量 |
| `retreat()` | 主动撤退；在入口处或未入仓为空则无损，否则按 §7.4 处理 |
| `chooseEventOption(optionId)` | 保留 v2 语义，作用于 pendingEventId |
| `nodeBattle()` | 返回当前待结算战斗格的 `BattleInit`（见 §8） |
| `settleBattle(key, summary, timeline)` | 保留 v2 语义；重伤结算见 §8.2 |

- `useScroll()` 需要城池持有回城卷轴道具（工坊产）；切片给新手初始 1 个，避免第一次探索无法无损回城。具体初始量写在 `balance.json`。
- `moveTo` 的批量路径若中途遇到新解锁的事件/战斗，停在该格并返回 `NodeAdvance`，剩余路径由页面再次调用 `moveTo` 继续；不许一命令跨过多格待处理事件。

## 6. 可见性与移动规则

### 6.1 视野

- 进入新图地图全黑；视野半径默认 2 格（切比雪夫距离 ≤ 2，即 5×5 方框），火把道具扩到 3~4。
- `visible` = 视野内格子键 ∪ `visited`（走过的格子永久可见）；随移动扩张，只增不减。
- 迷雾外的格子不可见、不可点击；隐藏格在揭示前不可见，揭示后并入 visible。

### 6.2 移动

- 只能上下左右相邻移动；`moveTo(x,y)` 目标非相邻时，在 `visible` 集合内按已探索的最短可行路径（BFS）逐格结算。
- 不可穿越不可见格，也不可穿越未满足门槛的 `gate` 格；路径不存在返回 `NO_PATH` 并指出起点与终点。
- 每走一格扣 1 粮草；粮草归零后进入宽限，可再走 6 格（`stepsAfterEmpty` 0→6）；第 7 格触发强制回城（§7.4）。
- 路径按格逐段提交：每段成功才走下一段；任一段失败，命令失败且停在最后成功格，已扣粮草不回滚（与逐格点击等价）。

### 6.3 属性门槛

- `gate.stat` 取实际上阵英雄对应属性的**合计**（力量/魔力/技巧分别映射现有战斗属性 atk / 某种魔力 / spd；映射写进 `balance.json` 的 `gateStatMap`），达标才可进入。
- 未达标返回 `GATE_LOCKED`，指出格键、所需值与当前值；用于给「换人」一个探索侧的理由。

### 6.4 令牌门槛（虎牢样板）

- `gate.requiresFlag` 指定令牌键；`expedition.flags` 不含该键时格子不可进入，路径预览直接标「缺少军令符」。
- `flagOnTake` 写在固定格上：玩家踩上该格即把令牌写入 `expedition.flags`，与奇物/蓝图发放同一次提交；重复踩格不重复写。
- 令牌只作用于当前远征，回城即失效；它不改变武将属性，也不进入仓库或存档的其他部分。
- 令牌门槛与属性门槛可以同时存在，两者都要满足。绕行路径不经过令牌门时不要求令牌，代价由路径长度、粮草和途中遭遇决定。
- 本样板只做虎牢令：军令符格为 `(8,4)` 隐藏格，关口为 `(7,1)`。其余地图的令牌/机制沿用各自评审后再接入。

### 6.5 赤壁样板：风向与火船（2026-12-08）

- 坐标以当前 `map.json` 的 9×12 运行图为准，不照搬玩法总表 12×10 的示意图：西风台 `(3,3)`、东风台 `(6,6)`、火船 `(5,5)` 与 `(8,7)`；关口 `(7,1)` 与 Boss `(8,0)` 保持原配置。
- 风向台用 `wind` 格：西风台 `flagOnTake=wind-west, flagClears=['wind-east']`，东风台 `flagOnTake=wind-east, flagClears=['wind-west']`。两个方向互斥，踩哪台就是哪个风向；**不引入每回合随机改变**。未踩风台时视为「无风」，按未准备处理。
- 火船用 `fireShip` 格：`flagOnTake` 为 `fire-ship-1` / `fire-ship-2`；踩上即清除，重复踩不再计数。两艘都在地图支路而非必经路上，玩家可以选择不准备直接挑战。
- Boss 战装配从 `expedition.flags` 读状态（见 `sgcity-battle.md` 的接缝边界：本样板不改 `BattleInit` 形状，只在装配层换敌人与技能）：
  - 敌方 `e0303` 火油舟师数量 = `2 - 已清火船数`；Boss 始终先手占 0 号槽。
  - 东风时 `e0390` 的 `skill-e0390-fire` 换为 `skill-e0390-fire-east`（同一蓄力打断解法，威力下调）；
  - 两船全清时移除 `skill-e0390-fire`，并把 `skill-e0390-phase` 换为 `skill-e0390-phase-cleared`（保留预警表现，威力下调）。
  - 西风/无风维持原配置。所有伤害数值写在 `skill.json`，装配层只做按 id 替换，不写死系数。
- 手动打断爆发的解法必须保留：两个替换技能都保留 `charge` 与 `interruptCharge` 的可应对窗口，准备只是降低威胁，不是取消操作。
- 存档兼容：`flags` 已是 `ExpeditionState` 的可选字段，旧档缺省 `[]`；新增格子字段不进入存档（每次按种子重建运行时网格）。旧档在没有赤壁远征时行为不变。
- 本样板不做水面不可通行与随机落水：运行图当前没有水面格，栈道/水路属于后续扩图范围。

## 7. 资源闭环（与计划 §3.7 对齐）

### 7.1 换算与重量（写进 `balance.json`）

| 键 | 归属 | 来源 → 去向 |
|---|---|---|
| `food`（显示名「食物」） | 城池 | 出征时按 `rationsPerFood` 上限转成 rations |
| `rations`（粮草） | 远征 | 逐格消耗；回城剩余按 `foodPerRation` 转回食物 |
| `ingredient`（食材） | carried | 扎营时按 `rationsPerIngredient` 做成 rations；回城剩余转食物 |
| `herb`（草药） | 城池 | 重伤恢复；来源草药格、事件、庄园基础草药线 |

### 7.2 扎营

- `camp()`：`rations += floor(carried.ingredient × rationsPerIngredient / 1000)`，扣掉用掉的食材；`camps += 1`，超过每图上限返回 `CAMP_LIMIT`。
- 扎营是玩家在「多走一格」与「留一次扎营」之间的取舍；UI 显示可做成的粮草数与剩余次数。

### 7.3 入仓状态

- 普通战斗、宝箱、矿点、采集所得先进 `carried`（未入仓）。
- 任务首通奖励与关键蓝图（`blueprintIds` 中的关键项）**直接入仓**写进 `GameState.resources`，同时计入 `secured`，避免随机地图导致关键进度丢失。
- `useScroll()` 与「走回入口」把全部 carried 入仓：逐键写进资源（受仓库容量限制，溢出部分留在 carried 并提示），累加 secured，清空 carried。
- 入仓后不再受负重与失败损失影响；重复调用同一结算键不重复发奖。

### 7.4 强制回城与失败损失

- 粮草宽限耗尽、全队重伤、或玩家在远离入口处 `retreat()`：强制回城，**丢失 carried（未入仓奖励）**，保留 secured 与已入仓资源。
- 在入口处 `retreat()` 或用回城卷轴：无损入仓。
- 回城时剩余 rations 按 `foodPerRation` 转回食物；剩余 ingredient 按 `foodPerIngredient` 转回食物。

## 8. 战斗与事件接缝

### 8.1 进入战斗

- `nodeBattle()` 从当前 `pendingNodeId` 对应的格子取敌人组，装配 `BattleInit`：`seed = hash(探索种子 + 格键 + attempt)`，`tickRate/maxTicks` 取 balance，`allies` 由编队与装备算属性（沿用 v2 的装配逻辑）。
- 战术规则与行动间隔基准由战斗轨在 `contract/battle.ts` 定义（sg4a-0）；内容线在 `nodeBattle()` 里填入这些内容，字段缺省时不填，引擎按现状行为。

### 8.2 战后重伤结算

- `settleBattle()` 读战斗摘要的「结束时仍重伤名单」与「每单位被击倒次数」（字段以战斗轨最终契约为准）。
- 仅对**战斗结束时仍处于重伤**的英雄写入 `HeroState.injured`，层数 = 被击倒次数封顶 3；曾倒下但已复活的不记。
- 战斗轨契约尚未合入集成分支时，用防御式读取：摘要缺这些字段则不记重伤，并在交付报告「未决项」标 owner=战斗轨 sg4a-0，待契约合入后补测。绝不为让测试变绿而伪造字段或改战斗引擎。

### 8.3 事件

- `event` 格按 `hash(seed, 格键)` 从 `map.grid.eventPool` 选一个事件；选项语义沿用 `chooseEventOption()`。
- 事件成本不足返回 `INSUFFICIENT_RESOURCES` 且不推进；事件奖励的食材进 carried、草药按规则进城池资源。

## 9. 存档迁移（v2 → v3）

`SAVE_VERSION` 从 2 升到 3（当前线上档为 v2）。迁移函数逐版本追加，不跨级：

- 进行中的 v2 远征（`nextNodeIndex > 0`）**直接结束**：按已入仓奖励保留（v2 无 carried/secured 概念，视为全部已入仓），不补发未结算战斗奖励。
- 英雄全部健康：`injured = 0`（v2 无此字段）。
- 草药给 3：`resources.herb = 3`（v2 无此字段）。
- 食物数量不变；其余资源、装备、地图解锁原样保留。
- 迁移后 `validateGameState(v3)` 必须通过；迁移函数写在 `domain/`，由存档引擎调用。

## 10. 素材命名与尺寸（客户端轨取图 / sg4c-6 出图依据）

风格遵 `doc/assets/ART-STYLE.md`：国漫风，求存期地图底色偏暗、灯火是暖点，但图标清晰可辨。统一前缀 `sgcity-`，单张量化后 ≤ 60KB，尺寸为 2x 资源、运行时按 1x 显示。

| 文件名 | 用途 | 像素尺寸 |
|---|---|---|
| `sgcity-grid-battle.webp` | 战斗格图标 | 96×96 |
| `sgcity-grid-elite.webp` | 精英格图标 | 96×96 |
| `sgcity-grid-event.webp` | 事件格图标 | 96×96 |
| `sgcity-grid-chest.webp` | 宝箱格图标 | 96×96 |
| `sgcity-grid-mine.webp` | 矿点格图标 | 96×96 |
| `sgcity-grid-herb.webp` | 草药格图标 | 96×96 |
| `sgcity-grid-forage.webp` | 食材采集格图标 | 96×96 |
| `sgcity-grid-boss.webp` | Boss 格图标 | 128×128 |
| `sgcity-grid-entry.webp` | 入口格图标 | 96×96 |
| `sgcity-fog.webp` | 迷雾底图（可平铺） | 64×64 |
| `sgcity-item-torch.webp` | 火把道具图 | 96×96 |
| `sgcity-item-scroll.webp` | 回城卷轴道具图 | 96×96 |
| `sgcity-item-tent.webp` | 帐篷道具图（扎营） | 96×96 |

- 其余格子类型（quest/gate/hidden）切片先复用现有 UI 标记，不新增图标；4.1 补全时按同一命名规则扩展。
- 文件名是客户端取图的唯一依据；出图（sg4c-6）必须逐字对齐本表，登记进 `app/assets/bundles/config/sgcity-assets.json`。

## 11. 本地验收记录（sg4c-7）

领域层产出结构化记录，供设置页导出核对「至少 3 次抉择」：

```ts
interface GridLogEntry {
    seq: number;                 // 单调递增
    kind: 'move' | 'resource' | 'return' | 'config' | 'battle';
    /** 可读短句，中文；如「向西走 1 格，粮草 12→11」 */
    text: string;
    /** 可选的结构化明细 */
    detail?: { from?: string; to?: string; key?: string; delta?: number; reason?: string };
}
```

- 条数上限 `maxGridLog`（写进 `balance.json`，切片取 200）；超过丢最旧的，不让存档明显变大。
- 导出用纯函数 `serializeGridLog(entries): string`，输出逐行文本；只存本地，不接任何外部统计服务。导出界面归客户端轨（sg4b-5）。

## 12. 错误码（在 sgcity-session 错误码表上追加）

`NO_PATH`、`GATE_LOCKED`、`CAMP_LIMIT`、`OVERWEIGHT`、`NO_SCROLL`、`EXPEDITION_INJURED`（全队重伤不能出征）。既有 `INSUFFICIENT_RESOURCES`、`MAP_LOCKED`、`EXPEDITION_ACTIVE`、`NODE_PENDING` 语义不变。

## 13. 必测性质（sg4c-2 实现时逐条落测试）

1. 只能走相邻格；点远处按已探索最短可行路径逐格结算。
2. 每步扣 1 粮草，粮草不足不能走；宽限 6 格后强制回城。
3. 迷雾外不可见不可点；视野随移动扩张；隐藏格揭示后可见。
4. 负重超限不能拾取；`dropItem` 后 load 正确下降。
5. 门槛不达标不能进入，错误指出格键与缺口。
6. 扎营次数不为负、不超上限；换算取整不为负。
7. 强制回城保留 secured、丢 carried；入口撤退与卷轴无损。
8. 重复命令不重复发奖；同种子布局一致；存读档状态一致。
9. v2→v3 迁移后英雄全健康、草药为 3、食物不变，校验通过。
10. 100 个固定种子满足 §3.2 全部约束。

## 14. 评审状态

- 起草：WorkBuddy（sg4c-1），2026-12-01。
- 待集成方评审：评审结论写在本节末尾，格式「YYYY-MM-DD 集成方：通过 / 需改（列条）」。评审期间内容线继续 sg4c-4；收到「需改」再修本文并实现领域层。
- 客户端轨可按本文 §5、§10 先行开发（命令名与素材名已冻结）。

## 15. 地图准备与关口说明补充

虎牢令是正门的通行条件。现有路线从侧路直取华雄更省粮，令牌格有额外携带奖励。地图提示应准确描述这两条路径。纯令牌关口不显示属性要求。

其余地图第一批机关使用可命名的地标格。经过地标时，标记随本次远征保存，重复经过不会叠加。涿郡烽火扩展当前视野，并让未点燃的张角在蓄力时罩一层「妖雾」护盾：两座都未点燃为 300 点，点燃一座减半，两座全亮则完全散去。妖雾挂在蓄力技上，被打断就不生效，因此不打断的代价更高。2026-12-09 裁决：放宽「保留首通教学数值」这条红线，允许机关改变首通战斗数值；但打断教学本身仍须成立——全自动打不过、默认五将一次有效打断后至少 18/20 胜、强队与改动阵容不打断也能过。洛阳水渠、官渡粮营、荆州阵眼、南中药泉和五丈原星台分别削弱本图首领的攻击、防御、速度、攻击和蓄力直接伤害。旧档缺少标记时按未准备处理。机关的效果应在地图目标中说明。

## 16. 官渡粮营：护盾机关与补给（2026-12-09）

> 来源：玩法总表 §5.4「粮道、辎重与援军」与路线图「每图一场能靠准备改变结果的首领战」。

- 两座粮营格（`guandu-camp-west` / `guandu-camp-east`）沿用 §15 的地标格口径：
  标记随本次远征保存，重复经过不叠加，也不重复发奖。
- **粮营存活 = 袁绍有护盾。** 未全破时，`enemy.json` 给袁绍配的 `skill-e0590-shield`
  （护盾 + 指挥增益）保留在战斗技能表里；两座全破则移除，对应总表「粮营全破后取消第二轮援军」。
- **每破一座都有即时反馈。** 粮营格带一次性补给（粮草/银两），奖励直接入仓，
  与 §15 的「防御降低 9」叠加，形成「先破粮营再打袁绍」的清晰收益。
- 旧档缺少标记时按**未准备**处理：护盾保留、防御不降，不需要升存档版本。
- 「援军」若要做成真实的额外单位，需要引擎支持动态加单位并改 `BattleInit` 形状，
  属于另一轮契约变更；本轮用护盾 + 指挥增益表达其战斗压力，不改结算顺序。
- 不改战斗引擎、不改 `BattleInit` 形状、不改涿郡教学数值。

**必测**：未破粮营袁绍带护盾技、全破移除、防御随数量叠加、补给只发一次。

## 17. 荆州迷阵：符文顺序与错序传送（2026-12-09）

> 来源：玩法总表 §5.5「可理解的空间谜题，不靠乱传送」与地图行「记录符文顺序，避免错误传送与增伤」。

- 三处符文格按固定顺序激活：`jingzhou-rune-north` → `jingzhou-rune-mid` → `jingzhou-rune-south`，
  对应地图上的北阵眼 `(3,1)`、中阵眼 `(7,2)`、南阵眼 `(5,6)`。顺序写在地图配置的 `grid.runeOrder`，
  不写在代码里；校验器拒绝引用不存在格子的顺序表。中阵眼沿用隐藏格承载遁甲天书，
  踩上后既写符文标记又领奇物，与 §2.2 的隐藏格口径一致。
- **错序只传送，不惩罚。** 踩到符文格时，若它不是当前期望的下一处，则本次移动作废：
  位置回到远征入口、粮草与宽限步数回滚到移动前，符文标记不写入，已访问格保持可见。
  玩家总能重新按序走，不扣随机资源、不产生不可恢复死路。
- **按序完成可回看。** 三处依序写入后，向图鉴写 `map:jingzhou-rune-order` 条目，
  与 §8 的战斗接缝无关；旧档缺条目时按未完成处理，不升存档版本。
- **阵门是进度反馈，不是路障。** 两道阵门 `(3,4)` / `(7,4)` 以末位符文为 `requiresFlag`（虎牢样板），
  按序完成后才开启；门两侧另有可通行格，错序时不会堵死去路。
- 装配层仍按 §15 的 `jingzhou-rune-` 前缀计数削弱诸葛亮速度（每处 6），三处齐为 18；
  不改战斗引擎、不改 `BattleInit` 形状。
- 旧档缺少符文标记或图鉴条目时按**未准备**处理，不需要升存档版本。

**必测**：按序激活三处、错序传回入口且不扣粮草、阵门随末位符文开启、图鉴条目只记一次、旧档兼容、错序后仍可按序完成。

## 18. 洛阳火城：水渠压低火势阶段（2026-12-10）

> 来源：玩法总表 §5.3「火势与水渠」与路线图行「开渠前后看得见路面变化，首领阶段读取得到同一状态」。

- §15 的第一版只做了「每通一条水渠，董卓攻击降低 12」；本节把**同一份标记**接进
  董卓的阶段表，让「压低火势」在战斗规则里成立，而不只是攻击数值的另一个名字。
- 装配层（`battle-adapter.ts`）在 map-04 首领战读取 `luoyang-canal-*` 标记数：
  董卓普攻技携带的阶段表里 `index >= 2` 的阈值**每渠下移 100‰（下限 100‰）**，
  即 600/300 → 500/200 → 400/100。「火势被压低」= 变阵与终段要等更低的血量才触发，
  董卓在较弱的阶段 1 停留更久；攻击削弱（-12/渠）照旧叠加，两者同源于一份标记。
- 起始条目（`index: 1, hpPermille: 1000`）语义是「从阶段 1 开始」，不参与下移。
- 只在 `canalCount > 0` 时克隆技能对象；0 渠的战斗与改动前逐字节一致，基线校验和不变。
- 旧档缺少标记按未准备处理；不改引擎、不改 `BattleInit` 形状。
- 地面视觉（开渠前后的路面变化）归美术批次；阶段提示的播放见战斗契约 §22。

**必测**：0 渠阶段表与配置逐项相等；1/2 渠按 100‰ 下移且有下限；攻击削弱仍叠加；
不外溢到其他地图的首领战。
