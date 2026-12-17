# 《三国模拟城池》数据契约（sgcity-data）

> 早期切片与线性节点示例保留作兼容说明。后续变更见[接缝契约](sgcity-seams.md)，配置查 [sgcity](../../shared-config/sgcity/)，领域状态与命令签名查 [types.ts](../../app/assets/scripts/standalone/domain/types.ts)。

> 版本：v1.2（2026-12-01，sg2c-1 补经验表终级、伏兵免费出路、推荐等级与单位能量字段的校验）  
> 唯一数据源：`shared-config/sgcity/*.json`。旧联网配置不参与本分支运行。  
> 语言：zh-CN；文本直接写中文，通用术语见 CA-05。

## 1. 通用规则

1. 每张表为 JSON 数组；每行必须有非空字符串 `id`，同表唯一。
2. 除文本、id、枚举与布尔值外，配置数值均为整数；资源、成本、属性、次数不得为负。比率使用千分比，`1000 = 100%`。
3. 跨表引用必须指向已存在的行；加载时发现缺字段、重复 id、悬空引用、负数、非整数或非法枚举即失败。
4. 校验错误统一为 `{ table, rowId, field, message }`，错误文本必须含表名、行 id 和字段路径。
5. 时间由领域会话注入，配置只保存时长与速率；战斗时间单位为 tick，全局 30 tick/秒。
6. 资源对象使用稀疏键值：缺省键视为 0，不允许未知资源 id。

### 1.1 id 与美术编号

| 对象 | 规则 | 示例 |
|---|---|---|
| 英雄 | 旧角色用 `h` 加旧 ID，新增角色使用 `Hxxx` | `h10001`，`artId: "10001"` |
| 敌人 | `e` + 地图序号 2 位 + 序号 2 位；Boss 序号 `90` | `e0190` 为涿郡 Boss |
| 技能 | `skill-` + 单位 id + `-basic/-manual`；通用技用语义后缀 | `skill-h10001-manual` |
| 装备蓝图 | `eq-` + 地图序号 + 部位缩写 | `eq-01-wp` |
| 节点 | `n01`～`n07` | 每张地图内部唯一 |
| 新怪物美术 | `sgc` + 敌人数字部分 | `e0190` → `sgc0190` |

英雄沿用 `doc/assets/art-registry.json` 中的旧角色资产。怪物与 Boss 使用新增 `sgcNNNN` 键，资源目录与清单由 sg1c-5 落地。

## 2. 表结构

### 2.1 `class.json`

| 字段 | 类型 | 约束 |
|---|---|---|
| `id/name` | string | 非空 |
| `role` | string | 职责说明 |
| `defaultSlot` | enum | `front / back` |
| `autoBehavior` | enum | `front / lowestHp / current / support` |
| `manualDirection` | string | 手动技能设计说明 |

六条职业线为护卫、猛将、弓手、谋士、游侠、医者。

### 2.2 `hero.json`

| 字段 | 类型 | 约束 |
|---|---|---|
| `artId` | string | 对应现有角色资源 ID |
| `camp` | enum | `蜀 / 魏 / 吴` |
| `classId` | ref | `class.id` |
| `acquire` | enum | `initial / tavern` |
| `requiredTavernLevel` | int | 酒馆招募最低等级；初始英雄为 1 |
| `recruitCost` | resources | 招募成本，初始授予不按招募价扣费 |
| `base/growth` | stats | `hp/atk/def/spd` 非负整数；成长为每级增加值 |
| `basicSkillId/manualSkillId` | ref | sg1c-4 后指向 `skill.id` |

等级公式：`当前属性 = base + growth × (level - 1)`，再叠加进阶千分比与装备属性。所有中间结果向下取整。

### 2.3 `building.json`

每行代表一个建筑，`levels` 必须按 1 级开始连续排列。

| 字段 | 类型 | 约束 |
|---|---|---|
| `levels[].level` | int | 从 1 连续递增 |
| `levels[].cost` | resources | 升至本级所需成本；1 级为 0 |
| `levels[].productionPerHour` | resources | 每小时本地产量；仅庄园非零 |
| `levels[].capacity` | resources | 仓库对资源总容量的增量 |
| `levels[].recruitSlots` | int | 兼容旧表保留，不限制武将持有量，不表示候选人数 |
| `levels[].forgeQuality` | int | 工坊可锻造最高普通品质，1～5 级依次为白、蓝、紫、橙、红。彩装独立判定 |

### 2.4 `resource.json`

| 字段 | 类型 | 约束 |
|---|---|---|
| `name` | string | 中文显示名 |
| `baseCapacity` | int | 1 级仓库之外的基础容量，大于 0 |
| `initial` | int | 新档初始数量，不超过基础容量 |

固定五种：银两、粮草、木材、精铁、蓝图。

### 2.5 `map.json`

| 字段 | 类型 | 约束 |
|---|---|---|
| `order` | int | 从 1 开始且唯一，用于难度与 Boss 分数 |
| `recommendedPower` | int | 仅展示，不阻止玩家挑战 |
| `foodCost` | int | 每前进一个节点消耗，大于 0 |
| `unlock.bossMapId` | ref? | 需首通的前置地图 |
| `unlock.buildingId/buildingLevel` | ref/int? | 附加建筑等级条件 |
| `bossEnemyId` | ref | 必须是本图 `kind=boss` 敌人 |
| `nodes` | array | 恰好 7 个；最后一个为 Boss，其余为战斗/精英/事件/宝箱 |
| `nodes[].kind` | enum | `battle / elite / event / chest / boss` |
| `nodes[].enemyIds` | refs | 战斗节点至少 1 个；非战斗节点为空 |
| `nodes[].firstClearHpPermille` | 可选整数 1～1000 | 仅普通战与精英战。首次通关该图前的网格遭遇按该千分比乘敌人生命并向下取整，最低 1。固定格与借用该节点的随机格同效。缺省、首通后、首领、线性旧档与塔战保持原生命 |
| `nodes[].reward` | resources | 胜利、事件完成或宝箱入仓的一次性奖励 |
| `nodes[].blueprintIds` | refs | 节点完成时解锁的锻造蓝图 |
| `nodes[].exp` | int | 战斗胜利时给予上阵英雄的经验 |

第三图定稿：击败华雄（`map-02`）且工坊达到 **2 级**后解锁；第三名 Boss 为**周瑜**（`e0390`）。周瑜承担赤壁水寨的阶段转换与范围伤害教学。

转职技能以技能表为准，职业表说明与技能发生的效果一致。烈枪兵一阶的溅射显式指定全体敌军，骁骑一阶四段重选目标。高阶套装按 battle 契约分档，沿用原装备 ID、图纸和来源。

试炼塔第 150、650、1150 层分别以董卓与两名护卫、袁绍与诸葛亮、孟获与祝融守关。这三层须击败配置内两处哨兵和守将，随机遭遇不代替守关目标。布局、种子、首通和宝箱奖励不变。塔内双将沿用完整基础数值与倒下联动，药泉和主线同场折减不带入塔。

塔内随机遭遇从该层固定守军所属关卡的普通敌组中按原种子抽取。沿用塔层自己的格子奖励，不拷贝主线奖励和首通减量。预览、战斗与结算共用同一份展开规则。

### 试炼塔后期校准（2026-12-17）

交替推进试验。以八图首通间分别爬 3、10、25 层的实测对照调整。早期塔层的草药列入 firstClearReward，沿用库存上限，首通时发一次，不通过重打、扫荡或读档补发。普通战、首通经验、红装与主线掉落不因玩家战力改变。早期守关调整只适用于本次更新后新开的塔层。

塔表保留旧布局。towerConfig.guardTrials 按楼层指定新局首领敌组、生命百分比、攻击百分比与战前提示，覆盖第 50 至 1500 层每 50 层一场。可选 sentries 指定左哨一人、右哨两人，共三个不同敌人。eliteSteps 按起始层递增记录精英系数，自第 20 层起生效。首领单场一至三人，敌人必须存在，不可重名。基础表只提供原始值，不回写倍率。生成器对照楼层类型与敌人表校验。

从新档八图首通的真实编队接续第一层，以逐层首通所得经验、银铁、精髓、图纸和成品作为培养预算。禁止按当前队伍战力动态追平。只调塔内固定守军，保留前期引导、随机遭遇来源、层号、种子、奖励、主线敌人和已通记录。新战斗按层号取固定难度；进行中的旧战斗仍用原始敌组与数值。以同一入场状态对比无指令和手动操作，记录首次到达的等级、培养、伤亡与耗时。

### 2.6 `event.json`

每张地图各 6 行，对应流民求粮、商队路过、废弃辎重、山间伏兵、工匠求助、军情残卷六个机制模板，文本分别原创。

| 字段 | 类型 | 约束 |
|---|---|---|
| `mapId` | ref | 所属地图 |
| `template` | enum | `refugees / caravan / supplies / ambush / artisan / intel` |
| `title/text` | string | 中文原创文本 |
| `options[].id/label` | string | 行内选项 id 唯一 |
| `options[].cost` | resources | 选择时原子扣除 |
| `options[].reward` | resources | 选择后立即入仓 |
| `options[].blueprintIds` | refs | 解锁的蓝图 |
| `options[].exp` | int | 给予当前队伍的经验 |

事件选择由“地图种子 + 节点 id”确定；同一存档与同一操作序列结果一致。

### 2.7 `equipment.json`

每行是一张固定装备蓝图，不含随机词条。

| 字段 | 类型 | 约束 |
|---|---|---|
| `slot` | enum | `weapon / helmet / armor / leggings / boots / mount / trinket` |
| `quality` | int | 1～3，要求对应等级工坊 |
| `stats` | stats | 固定基础属性 |
| `sourceMapId` | ref | 配方补发来源。白装开局即知，蓝紫橙按对应地图首通补齐，红装按塔层首通奖励表补齐。已知普通配方不重复校验首通 |
| `forgeCost` | resources | 打造一件实例的成本 |
| `enhanceBaseCost` | resources | 强化基础成本，每强化一级按 `(当前强化等级 + 1)` 倍增 |
| `decomposeReward` | resources | 分解返还，不返还全部打造材料 |

实例 ID 由领域会话生成，同一实例不能同时由两名英雄装备。

**彩色专属（品质 6）额外字段**（总表 §6）：`equipment.json` 里 120 行彩色专属装备在上述字段之外还带：

| 字段 | 类型 | 约束 |
|---|---|---|
| `ownerHeroId` | ref(hero) | 绑定武将 id；彩色专属只能装备给这名武将 |
| `unlockCondition.professionRank` | int | 绑定武将需达到的转职阶数（绝世 2 / 封神 3） |
| `unlockCondition.workshopLevel` | int | 工坊等级门槛（5） |
| `unlockCondition.signatureUnlockId` | string | 专属剧情锚点，形如 `story:<剧情名>`；60 名武将各一、全局唯一，满足条件后由玩家显式记录解锁 |
| `unique` | true | 彩色专属全局唯一：同 `equipmentId` 只能存在一件 |
| `description` | string | 固定特性说明（绑定武将与特性类型），界面直接显示 |

彩色专属不参与随机掉落（探索 / Boss / 试炼塔 / 招募 / 随机箱都不直接产出成品），只能按解锁条件打造；品质 0 的奇物仍然走固定来源，不可打造。

`signatureUnlockId` 从《装备与专武配置总表》§6.3～§6.7 的「专属剧情/固定条件」列生成，由 `tools/asset-pipeline/sgcity/gen-m8-equipment.cjs` 写入；生成器校验 60 个剧情锚点非空的唯一性。剧情条件本身目前是**显式确认解锁**（领域命令 `unlockSignature`，玩家完成对应剧情后确认，永久写入 `signatureUnlocks`），逐剧情的可玩关卡内容仍属内容线待办。

### 2.8 `enemy.json`

| 字段 | 类型 | 约束 |
|---|---|---|
| `mapId` | ref | 所属地图 |
| `artId` | string | `sgcNNNN`，对应新增 Spine/图标资源键 |
| `kind` | enum | `normal / elite / boss` |
| `stats` | stats | 基础战斗属性 |
| `basicSkillId` | ref | sg1c-4 后指向技能表 |
| `skillIds` | refs | 自动技或 Boss 机制技，可为空数组 |

每图三种普通/精英敌人加一名 Boss，只制作实际进入地图节点的单位。

### 2.9 `progression.json`

| 字段 | 类型 | 约束 |
|---|---|---|
| `level` | int | 10、20 各一行 |
| `cost` | resources | 进阶成本 |
| `statBonusPermille` | int | 相对基础成长的永久加成，非负 |
| `skillBonusPermille` | int | 技能效果加成预留，非负 |

进阶按数组顺序执行，英雄达到等级后才允许操作；条件不满足时返回 `missing`，不扣资源。

### 2.10 `balance.json`

单行全局常量：`maxFormation=6`、`maxLevel=90`、`tickRate=30`、`battleMaxTicks`、新档种子盐、离线生产上限、经验表与 Boss 分数参数。

- `offlineBaseSeconds` 与 `offlineSecondsPerWarehouseLevel` 决定单次生产结算的最大有效时长；修改系统时间回拨不产生收益。
- `xpPerLevel` 下标 0 对应 1 级，值表示升到下一级所需经验；末级为 0。
- `initialHeroIds` 必须全部指向 `acquire=initial` 英雄，并自动组成新档五人队。
- `bossScoreBasePerMap`、`bossScoreRoundPenalty`、`bossScoreHpWeight`、`bossScoreAliveWeight` 仅用于本地最佳成绩，不发放高价值排名奖励。

### 2.11 `skill.json`（v1.1，sg1c-4 定稿）

结构严格跟随战斗线定稿的 `doc/contracts/sgcity-battle.md`（sg-1a 分支 `sg1a-1`）。本分支不复制战斗实现，只交表与校验。

| 字段 | 类型 | 约束 |
|---|---|---|
| `id/name` | string | 非空；id 规则见 §1.1 |
| `manual` | bool | `true` 为玩家手动技，消耗 `energyCost` |
| `energyCost` | int | 0~1000；手动技不得为零 |
| `cooldownTicks` | int | 非负，单位 tick |
| `effects` | array | 至少一项，效果类型必须是契约的 14 种之一 |
| `auto` | enum | `basicAttack / autoCast`；普攻唯一 |
| `target` | enum | `currentTarget / frontEnemy / lowestHpEnemy / backEnemy / randomEnemy / lowestHpAlly / allAllies / allEnemies / self` |
| `intervalTicks` | int | ≥1，普攻缺省 30 |
| `autoEnergyThreshold` | int | 0~1000；自动技门槛不得低于同英雄手动技的 `energyCost` |
| `priority` | int | 非负，大者先放 |
| `phase` | int | ≥1，不得超出所属 Boss 的 `phaseTable` 长度 |
| `phaseTable` | array | `{index, hpPermille, label?}`；阶段从 1 连续，阈值从 1000 严格递减至更低值；一个单位只允许在一条技能上声明 |
| `charge` | object | `{ticks, releaseEffects?}`，`ticks≥1`；范围技必须是蓄力技，`chargeStart` 即预警 |

效果的必填字段按类型校验：`damage/aoeDamage/heal` 要 `power`；`multiHit` 要 `power`、`hits≥1`；`hot/dot/shield` 要 `power` 与 `durationTicks≥1`；`defDown` 要 `value` 与 `durationTicks`；`buff` 要 `stat=atk|def`、`value`、`durationTicks`；`delayDamage` 要 `power`、`delayTicks≥1`；`reflect` 要 `value`、`durationTicks`；`energyRefund` 要 `value`；`interruptCharge` 与 `dispel` 可无必填参数。可选字段包括 `flat/target/when/stack/intervalTicks/count/onKillOnly/bossOnly/vsChargingBonus`。`when.kind` 取 `always`、四种血量条件、`targetIsCharging/targetIsBoss/selfIsTarget`；带 `permille` 的条件值在 0~1000。`power` 是施法者攻击的千分比倍率，**可以大于 1000**（例如 1450 = 1.45 倍攻击），不按百分比上限校验。

英雄的每个单位必须有且只有一条 `auto=basicAttack`，并由 `basicSkillId` 指向它；`manualSkillId` 必须指向 `manual=true` 且有效果的技能。敌人同理，且 `kind=boss` 的单位必须恰好有一条技能声明 `phaseTable`。战斗线约定「只有带 `interruptCharge` 的技能能打断蓄力」：当任一 Boss 配了蓄力技时，英雄手动技中必须至少有一条 `interruptCharge` 效果，否则校验失败。

早期切片内容：12 名英雄各 1 普攻 + 1 手动技；12 名敌人按实际清单配普攻与精英技；张角 = 可打断蓄力，华雄 = 延迟点名 + 二阶段处刑，周瑜 = 二/三阶段范围蓄力，三个 Boss 均有阶段表。sg1c-1 阶段允许技能表缺省；领域会话保留编译适配点，不自行发明战斗效果结构。

## 3. 经济与恢复约束

1. 新档资源足够完成第一轮探索并至少招募一名酒馆英雄，不依赖广告、付费或离线等待。
2. 主动探索是主要材料来源；庄园只产银两和粮草，仓库限制资源容量与离线收益。
3. 粮草见底时可通过庄园恢复；已经首通的低级地图可重复探索，但不能重复领取 Boss 首通奖励。
4. 所有奖励由节点完成或战斗结算统一发放，结算键幂等；撤退只保留已入仓收益。
5. 数值真表必须由 `loadSgcityConfig` 校验通过，后续无头机器人另行验证整个三图经济闭环，不能用“表校验通过”替代“无死局”结论。

## 4. 英雄资产映射

| 英雄行 | 名称 | 现有 artId | Spine 现状 |
|---|---|---:|---|
| `h10001` | 关羽 | 10001 | 有 |
| `h10002` | 张飞 | 10002 | 有 |
| `h10022` | 黄忠 | 10022 | 有 |
| `h10011` | 刘备 | 10011 | 有 |
| `h10003` | 赵云 | 10003 | 无，切片用静态回退 |
| `h10004` | 诸葛亮 | 10004 | 有 |
| `h10006` | 夏侯惇 | 10006 | 无，切片用静态回退 |
| `h10014` | 张辽 | 10014 | 有 |
| `h10005` | 曹操 | 10005 | 无，切片用静态回退 |
| `h10007` | 司马懿 | 10007 | 有 |
| `h10027` | 甘宁 | 10027 | 有 |
| `h10031` | 大乔 | 10031 | 有 |

## 5. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-12-01 | sg1c-1 首版：11 张表、整数与千分比口径、跨表引用校验。 |
| v1.1 | 2026-12-01 | sg1c-4 补 `skill.json`；技能效果、阶段表与蓄力的校验。 |
| v1.2 | 2026-12-01 | sg2c-1：`xpPerLevel` 除末项外禁止 0（否则等级被永久封死）；`map.recommendedLevel` 必填，供测量脚本与界面读取；`hero` / `enemy` 可选 `startEnergy`、`energyGainPermille`（千分比，与战斗线 sg2a-3 同名同义，缺省分别为 0 / 1000）；节点与事件选项的 `blueprintIds` 改为必填数组；有事件节点的图至少配一个事件；伏兵事件“迎战”不收粮草；`recommendedPower` 与编队战力公式 `hp+atk*10+def*8+spd*4` 同量纲。 |
| v1.3 | 2026-12-01 | sg3c-1 数值微调：张角 `stats.hp` 20000→22000（推荐打法 41.7s→45.5s，跨过 45s 下限；+8% 实测 44.5s 仍不足，降攻击对推荐打法时长无影响故回退，幅度略超建议的 8% 上沿）；周瑜 `stats.hp` 45000→43650（−3%，91.7s→87.7s）。只动 Boss 生命，英雄侧、技能表与战斗引擎未改；三个 Boss 初始阵容自动 12 场仍 0 胜。 |
| v1.4 | 2026-12-01 | sg3c-2 事件核对（不改表结构的结论）：(1) 事件每个选项的 `cost` 恒为对象、空对象代表零消耗，页面据此置灰买不起的选项；六个模板 × 三图共 18 条全部已带完整成本，无需改校验器。(2) 伏兵模板维持「迎战 `cost={}`、绕路收粮草」——与计划 §4.2「迎战获得奖励、绕路多消耗粮草」一致，不改动。(3) 工匠模板的计划描述「换取装备强化机会」由奖励中的精铁 + 银两兑现（二者是锻造/进阶成本的输入），不是直接发强化券。(4) `reward.blueprint` 是通用锻造资源、`blueprintIds` 是解锁的具体配方，数量可以不等（如 `event-03-supplies` 给 2 蓝图并解锁 1 配方），不强制相等。(5) 修正 `event-01-caravan` 文案方向：原文「商旅愿意以精铁换取军需银两」与「购买精铁」选项相反，改为「商旅运来一批精铁，只收现银。」 |

## 变更申请 CA-05（2026-12-03；集成方自评通过）

- 新增 `shared-config/sgcity/term.json`：`{ categories: { quality: {...}, slot: {...}, aptitude: {...}, camp: {...}, status: {...} } }`，键为稳定 ID，值为 zh-CN 显示名。职业仍读 `class.json`，不引入多语言框架。
- `SgcityTables` 增加可选 `term` 表；`term` 缺失时按内置兜底映射运行，配置校验在存在该表时检查缺项、重复值与孤儿键。
- 装备槽仅七槽；历史 `seal` 行归一到 `trinket`，校验器不再接受八槽。已有中文普通文案不进表。
