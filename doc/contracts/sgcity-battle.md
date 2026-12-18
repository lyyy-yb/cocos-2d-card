# 《三国模拟城池》战斗契约（sgcity-battle）

2026-12-18 接缝变更申请与兼容性复核。BattleUnitSpec 增加可选 troop、arrayStyle，BattleDamageEventData 增加可选 counter 与 cooperation，用于确定性普攻与回放。本轮按自动战斗优先的要求取消 F04 强制打断和额外固定伤害。新增可选 autoBreak 让自动模式在自身行动时尝试破招。未传新字段的旧输入行为不变，不增加事件类型或随机数调用。编队和塔层快照以可选阵法字段兼容旧存档。[规则与验收](../../docs/2026-12-18-兵种克制阵法与武将协同.md)。

2026-12-17 塔战校准。仅新版塔层的固定首领与精英战在装配时对表中生命和攻击乘配置百分比并向下取整，至少为 1。保留敌人原技能、速度、能量和防御。孟获和祝融同时出场才启用倒下一人后的联动。新旧均不按玩家战力浮动，不套用主线折减。

> 早期切片与线性节点示例保留作兼容说明。后续变更见[接缝契约](sgcity-seams.md)，配置查 [sgcity](../../shared-config/sgcity/)，领域状态与命令签名查 [types.ts](../../app/assets/scripts/standalone/domain/types.ts)。

> 版本 v1.0（2026-12-01，战斗线定稿，对应任务 sg1a-1）  
> 产品结构见[可玩性基线](../../docs/三国模拟城池-可玩性重构计划-v2.md)，当前任务见[项目入口](../../README.md)。
> 接缝总表：doc/contracts/sgcity-seams.md —— 重点 §4 接缝一：战斗、§3 门禁  
> 状态：已定稿，等待集成方评审。评审意见回写到文末「变更记录」。

## 0. 范围与不变项

本文定稿战斗的内部结构：技能、效果、Boss 机制、事件 data、结算顺序、能量与回合口径、校验和算法。

对外形状不变，仍以 app/assets/scripts/standalone/contract/battle.ts 为准：BattleEngine、BattleSession、BattleInit、BattleUnitSpec、BattleStats、BattleCommand、TimedCommand、BattleOutcome、BattleSummary、BattleUnitView、BattleView、BattleEventType、CommandRejection、CommandResult、BattleRun。

本次动了三处，都属于「内部结构」范畴，运行时 JSON 形状与字段名不变：

| # | 位置 | 改动 | 为什么 |
|---|---|---|---|
| 1 | BattleSkillSpec | 增加 auto、target、intervalTicks、autoEnergyThreshold、priority、phase、phaseTable、charge 八个字段 | 职业线的自动行为、手动技的选目标、Boss 的蓄力与阶段都要有地方表达 |
| 2 | BattleEffectSpec | 从占位 { type: string } 改成可辨识联合，新增 14 种效果 | v0 无法表达任何技能 |
| 3 | BattleEvent.data | 类型从 unknown 收窄为 BattleEventData 联合 | 播放层只靠事件和 view() 就要能播完整场战斗 |

没有动的：BattleUnitSpec 与 BattleInit 的字段、BattleSummary 的字段、CommandRejection 的九个取值、BattleEventType 的十五个取值。这两处枚举是领域层与播放层的对外约定，不动。

## 1. 数值口径

- 全部整数，比率一律千分比（1000 = 100%）。引擎不产生浮点，事件、summary、view 里的数字都是整数。
- hp、atk 是绝对值；def 是「防御减免点」，也是千分比（100 = 减免 10%），取值 0~800。
- 能量是千分比刻度，0~1000，1000 为满槽。
- 减防是减「减免点」：defDown.value = 200 表示减免点 -200，即减免率 -20%。
- 护盾是绝对值，叠加不清零（除非过期）。护盾被打空时立即清空它的过期时间，之后再上盾按新盾自己的时长过期。

## 2. 单位、站位与目标规则

单位定义在 BattleUnitSpec，引擎只认里面的数值，不读表、不读配置。slot 0、1 为前排，2、3 为后排。

### 2.1 目标规则（BattleTargetRule）

目标规则同时用在两个地方：技能级（自动技自己选目标）和效果级（效果在技能目标集合内再选）。

**目标规则一律以施法者为参照**：「敌方」指施法者的敌对阵营，「我方」指施法者的同阵营。所以我方单位的 frontEnemy 是敌方前排，Boss 的 frontEnemy 是我方前排；**Boss 打玩家全队用 allEnemies**，allAllies 对 Boss 来说指的是它自己那边。这条是硬约束：实现期按绝对阵营解析过一次，结果是 Boss 的普攻打到自己身上。

| 规则 | 方向 | 语义 |
|---|---|---|
| currentTarget | 施法者的敌方 | 本方「当前目标」指针指向的敌人。指针无效时退回 frontEnemy |
| frontEnemy | 施法者的敌方 | 敌对阵营存活单位里 slot 最小的（同 slot 按 uid 升序） |
| lowestHpEnemy | 施法者的敌方 | 敌对阵营存活单位里生命百分比最低的（并列按 uid 升序） |
| backEnemy | 施法者的敌方 | 敌对阵营存活单位里 slot 最大的（同 slot 按 uid 升序） |
| randomEnemy | 施法者的敌方 | 敌对阵营存活单位里用引擎随机数挑一个（消耗引擎 RNG） |
| lowestHpAlly | 施法者的同阵营 | 同阵营存活单位里生命百分比最低的 |
| allAllies | 施法者的同阵营 | 同阵营全部存活单位，含施法者 |
| allEnemies | 施法者的敌方 | 敌对阵营全部存活单位 |
| self | 施法者 | 施法者本人（施法者已死亡时该效果结算失败） |

S1（2026-12-17）黄巾弓手、西凉骑卒、赤壁弩手的普攻与华雄的点名、处刑按施法者视角选 `lowestHpEnemy`。追魂斩在预告时锁定对象，60 刻后对该对象结算。处刑只对生命低于 40% 的目标造成伤害。主线和塔共用技能表，治疗仍可选己方。回归核对实际受击人。
三种远程普攻的倍率独立校准，覆盖复用该技能的重玩、旧线性关和塔层。首通节点生命修正单独生效，不能叠加到重玩或塔层。

S2 职业动作遵循手动队列优先。吴普在最低血量比例低于 55% 时用一次行动急救，治疗为攻击两倍，冷却 270 刻。孙乾在队友低于 75% 时群疗，冷却 360 刻。霍峻半血以下自护。王平和韩当默认优先后排、最低血量，玩家指定战术优先。周仓分担首次队友被点名的实际延迟伤害，廖化在队友真实打断后追击。两者不占用普攻，不连锁。

白套只计算四个防具槽。义勇二件生命防御 +10%，四件首次重击前获得盾。游猎二件速度 +10%，四件首次普攻后追击。仁心二件治疗 +20%，四件首次有效治疗有减益的目标时净化一项，急救也触发。每场重置次数，混搭独立生效。

S2 败后战报和演练使用本场开战参数与正式指令。原样回放核对校验和，无法复现时禁用差值。一次只切换一名武将的普攻偏好，重放不会写入会话。显式保存只更新指定编队内该武将的普攻规则，不覆盖全局战术或其他编队。

「当前目标」是本方共享的一个指针：每次为某个敌方单位选定目标时，指针更新为该单位。双方各有一个指针。猛将与谋士的自动行为是「攻击当前目标」，靠它实现跨单位的集火。

### 2.2 效果的继承规则

- 效果的 target 缺省时，作用于技能本次选出的目标集合；
- 效果的 target 是 allAllies、allEnemies、self、lowestHpAlly 时，重新按该规则解析，跨出技能目标集合；
- 效果的 target 是敌方向规则时，作用于技能目标集合（技能已按该规则选过）；
- 手动技可以用指令的 targetUids 覆盖技能目标集合。命令给出的 uid 必须全部存在且存活，否则整条指令被拒（reason = target），不部分执行。
- 技能含敌方向效果（damage、aoeDamage、multiHit、defDown、delayDamage）时，指令目标还必须在敌方；否则目标可以在任意一方。

### 2.3 六职业线的自动行为

每个单位有且只有一个 auto = basicAttack 的技能（普攻），它的 target 就是该职业的自动行为。计划 §2.1 的六条对应关系：

| 职业 | 普攻 target | 备注 |
|---|---|---|
| 护卫 | frontEnemy | 承伤位，站前排 |
| 猛将 | currentTarget | 集火当前目标 |
| 弓手 | lowestHpEnemy | 优先打残血 |
| 谋士 | currentTarget | 与猛将同目标，便于集火 |
| 游侠 | lowestHpEnemy | 收割；靠多段与击杀返还能量补差异 |
| 医者 | currentTarget | 低优先级；普攻排在自动技之后 |

职业差异体现在决策上，不只是攻击数值：游侠的自动技是低血收割，医者的自动技是治疗优先。

### 2.4 单位级能量参数

战斗单位（BattleUnitSpec）有两个可选的能量字段，纯数据，引擎照读：

| 字段 | 单位 | 缺省 | 含义 |
|---|---|---|---|
| startEnergy | 千分比 | 0 | 开场能量。手动技在第一场小战斗里就能用，不必先攒 |
| energyGainPermille | 千分比 | 1000 | 该单位获得能量的倍率。1000 = 不变，2000 = 两倍，500 = 一半 |

- 两个字段缺省时行为与之前完全一致（lab/fixtures 下的基线样本校验和不变）。
- energyGainPermille 作用于该单位获得的一切能量：打人、挨打、以及 energyRefund 的返还；不作用于能量消耗。
- 取值会被归一：startEnergy 夹在 0~1000 并取整，energyGainPermille 取整且不小于 0。

## 3. 技能与效果

### 3.1 BattleSkillSpec 的新增字段

| 字段 | 类型 | 含义 |
|---|---|---|
| auto | basicAttack / autoCast | 自动技的触发方式。manual = true 时忽略 |
| target | BattleTargetRule | 自动技的选目标规则。手动技可被指令覆盖 |
| intervalTicks | number | 行动间隔（tick）。basicAttack 缺省 30，即每秒一次。单位的行动节拍取普攻技能的值，autoCast 技能与普攻共用同一节拍 |
| autoEnergyThreshold | number | 自动技的能量门槛（千分比）。autoCast 缺省 0 |
| priority | number | 同一 tick 内多个自动技就绪时的优先级，大者先放。缺省 0 |
| phase | number | 所属阶段，从 1 开始。缺省表示任何阶段都可用 |
| phaseTable | BattlePhaseSpec[] | Boss 阶段阈值表。一个单位只允许声明一次 |
| charge | BattleChargeSpec | 蓄力配置。有它就是蓄力技 |

### 3.2 效果联合（BattleEffectSpec）

用 type 判别。共 14 种：

| type | 作用 | 关键字段 |
|---|---|---|
| damage | 单体伤害 | power、flat、target、when |
| aoeDamage | 群体伤害 | power、flat、target、when |
| multiHit | 多段攻击 | power、flat、hits、target、when |
| heal | 单次治疗 | power、flat、target、when |
| hot | 持续治疗 | power、flat、durationTicks、intervalTicks、target、when |
| shield | 护盾 | power、flat、durationTicks、target、when |
| defDown | 减防 | value、durationTicks、stack、target、when |
| buff | 增益（攻击或防御） | stat、value、durationTicks、stack、target、when |
| dot | 持续伤害 | power、flat、durationTicks、intervalTicks、target、when |
| energyRefund | 能量返还 | value、target、onKillOnly、when |
| interruptCharge | 打断蓄力 | bossOnly、when |
| delayDamage | 延迟伤害 | power、flat、delayTicks、vsChargingBonus、target、when |
| dispel | 净化 | count、target、when |
| reflect | 反弹 | value、durationTicks、target、when |

补充口径：

- power 一律是施法者 atk 的千分比；shield 的 power 是受盾目标最大生命的千分比。
- flat 是绝对值附加。
- durationTicks 到期时状态移除，发一条 state 事件，action = expire。
- stack 取 replace（后来的覆盖）、max（取较大值）、stack（叠加），缺省 replace。
- stack 叠加时，dot 与 hot 叠加的是**每跳数值**（perTick），不是只有展示用的 value：真正结算出来的一跳伤害要跟着翻倍。
- 当条件（when）不满足时，效果静默跳过：不结算、不发事件。
- 目标已死亡时，效果结算失败，不发事件。

### 3.3 条件（BattleCondition）

效果的 when 字段可选，取值：always、casterHpBelow、casterHpAtLeast、targetHpBelow、targetHpAtLeast、targetIsCharging、targetIsBoss、selfIsTarget。

「对 Boss 特化」用 targetIsBoss 与 targetIsCharging 表达，不需要另开一套效果。

### 3.4 十四种效果怎么覆盖十二个英雄

| 英雄 | 效果组合 |
|---|---|
| 张飞（护卫） | shield（allAllies） |
| 关羽（猛将） | damage + interruptCharge |
| 黄忠（弓手） | damage（backEnemy） |
| 刘备（医者） | heal（lowestHpAlly）+ heal（allAllies） |
| 赵云（游侠） | multiHit + energyRefund（onKillOnly） |
| 诸葛亮（谋士） | aoeDamage（allEnemies）+ defDown |
| 夏侯惇（护卫） | reflect + shield（self） |
| 张辽（猛将） | damage（when targetHpAtLeast 1000）+ damage |
| 曹操（谋士） | buff（stat = atk，allAllies）+ defDown |
| 司马懿（谋士） | delayDamage + vsChargingBonus |
| 甘宁（猛将） | damage + damage（when casterHpBelow 500） |
| 大乔（医者） | dispel + hot（allAllies） |

## 4. Boss 机制

Boss 是「有 phaseTable 的单位」。三个 Boss 的机制都用下面的表达，不需要新的引擎分支。

### 4.1 蓄力（charge）

- 技能带 charge 时不立即生效，先进入蓄力：发 chargeStart，data 带 chargeTicks 与 releaseTick。
- 蓄力期间该单位不行动（行动阶段跳过它），但仍然可以被伤害、被治疗、被护盾。
- 蓄力结束的那一 tick 释放：发 chargeRelease，然后结算 releaseEffects（缺省用技能自身的 effects）。
- 蓄力期间被带 interruptCharge 效果的技能命中：发 chargeInterrupt，蓄力取消，本次不释放，单位恢复正常行动，蓄力技进入冷却。
- 蓄力技一进入蓄力就进入冷却。
- **打断后该蓄力技至少再冷却 30 tick（CHARGE_RETRY_LOCK）**：可用 tick 取「原有冷却结束 tick」与「打断 tick + 30」的较晚者。打断必须买得到停顿，否则首个 Boss 的打断教学不成立。
- chargeStart 公告的 releaseTick 就是实际释放那一 tick：蓄力开始的同一 tick 不递减，蓄力持续 chargeTicks 个 tick 后释放。
- **教学战专属的蓄力威力**：map-01 的张角在**首通前**一律用教学数值（hp 10000 / atk 64），蓄力技「太平道·呼风」再额外加 130 点固定伤害（`flat`），于是「不打断就过不了这张图」——这一条**只对队伍里有打断源（技能带 `interruptCharge`）的单位生效**：教学压力只加在玩家有对策的地方，没有打断源的队伍不吃这一击，否则会被惩罚成死墙（实测最弱队 Lv1 在 flat 80 以上就 0/20）。装配位置在 `domain/battle-adapter.ts`（`TEACHING_CHARGE_FLAT`），不写进技能表。首通后再打 map-01 走配置里的 22000/80。口径与实测见 `docs/2026-12-07-F04-首关打断口径定案-plan.md` 与 `docs/2026-12-07-首图boss教学范围与死墙修复-plan.md`。

打断规则：只有带 interruptCharge 效果的技能能打断。bossOnly = true 时只对 Boss 生效。

### 4.2 阶段切换（phase）

- phaseTable 按 index 升序声明，每项给 hpPermille 阈值。单位起始阶段为 1。
- 每 tick 的第 5 步（tick 末尾）按当前生命千分比检查：生命 ≤ 下一阶段阈值时切阶段，发 phase，data 带 from、to、hpPermille。切换在下一 tick 生效。
- 技能用 phase 字段声明自己属于哪个阶段；当前阶段等于技能 phase 时该自动技才可用。
- 阶段只约束自动技。手动技不受阶段限制：CommandRejection 的取值是冻结枚举，不能为了阶段新增拒绝原因。
- 阶段只前进不后退。

### 4.3 范围攻击与预警

范围攻击用 aoeDamage 表达（target = allEnemies 是 Boss 打我方全体）。预警靠蓄力：范围技做成蓄力技，chargeStart 就是预警。播放层必须把 chargeStart 做成明确提示。

## 5. 能量规则

- 能量 0~1000，夹紧不溢出。
- 每结算一条伤害实例，施法者 +100（ENERGY_ON_DEAL_DAMAGE）。多段攻击按段数累加。
- 每被命中一次，受击者 +60（ENERGY_ON_TAKE_DAMAGE），同一动作内只算一次。
- 技能释放本身不额外给能量（可用 energyRefund 效果补）。
- 手动技释放时扣掉 energyCost；扣完仍保持 0..1000。
- 自动技（autoCast）只有能量 ≥ autoEnergyThreshold 才自动释放。
- 同一 tick 内手动指令先于自动技结算（见第 6 节 T1 早于 T4）。

保证「手动不是假选择」的三条硬规则，内容线必须遵守：

1. autoEnergyThreshold ≥ 同英雄手动技的 energyCost。玩家手动放完，自动技这一轮就放不出来，两条路互相抢能量。
2. 自动技的强度低于同英雄的手动技。自动技是保底，手动技是上限。
3. 每个英雄至少有一个手动技，且手动技不可被自动技完全覆盖（目标、时机或效果形态至少有一项不同）。

## 6. tick 内的结算顺序（全序）

固定步长，默认每秒 30 tick。tick 从 0 开始编号。每一个 tick 内部严格按下面七步执行，同一步内按下文顺序。

| 步 | 名称 | 内容 |
|---|---|---|
| T0 | 手动指令 | 按到达顺序逐条结算手动指令。被拒的发 rejected 事件，不改状态 |
| T1 | 蓄力推进 | 各单位蓄力倒计时减一；归零则释放（发 chargeRelease 后结算效果） |
| T2 | 到期结算 | 持续伤害跳数、持续治疗跳数、延迟伤害到期 |
| T3 | 行动阶段 | 存活单位按 spd 降序、uid 升序逐个行动 |
| T4 | 状态过期 | 移除本 tick 到期的护盾、增益、减防、持续效果，发 state（expire） |
| T5 | 阶段检查 | 按本 tick 结束时的生命千分比检查阶段切换，发 phase |
| T6 | 胜负 | 结算死亡与结果，发 end |

阶段检查放在 tick 末尾是有原因的：播放层随时可以下发手动指令（立即结算），无头结算在 T0 消费指令时间线。若阶段检查放在 tick 开头，两条路径的事件顺序会不一致，破坏「一次算完与分段推进结果一致」这条硬要求。代价是阶段切换在下一 tick 生效，对战斗没有实际影响。

行动阶段内部，一个单位的动作顺序：

1. 在当前阶段可用的自动技里，挑 energy ≥ autoEnergyThreshold、冷却已好、优先级最高的一个（并列按 skillId 升序）。找到就释放它，本次行动结束。
2. 否则普攻：距上次普攻已过 effectiveInterval 就打一次。

effectiveInterval = clamp(floor(intervalTicks * 100 / max(1, spd)), 1, maxTicks)。速度的基准值 100：spd = 100 时行动间隔等于技能表写的 intervalTicks。

死亡处理：伤害结算后生命 ≤ 0 立即置 0、标记死亡、发 death。后续步骤不再把它当目标。

胜负判定顺序：敌方全灭判 win；否则我方全灭判 lose；否则 tick 数达到 maxTicks 判 timeout。同归于尽算 win（打 Boss 的目标是杀 Boss）。

## 7. 回合与摘要口径

- rounds（等效回合数）= ceil(已执行 tick 数 / tickRate)。tickRate 缺省 30，所以 1 回合 = 30 tick = 1 个逻辑秒。
- BattleSummary.ticks = 已执行的 tick 数（从 0 开始编号，结束时已执行 N 帧就是 N）。
- BattleSummary.allyAlive = 我方存活数。
- BattleSummary.allyHpPermille = 我方存活生命之和 ÷ 上阵总生命 × 1000，向下取整。分母是开战后所有我方单位的最大生命之和，阵亡单位按 0 计入分子。
- Boss 挑战分用 rounds 当「胜利回合数」（计划 §4.4）。

## 8. 事件与 data

事件 tick 是它发生的那一 tick（0 起）。同一 tick 内按第 6 节的全序排列。播放层只靠事件流和 view() 就能播完整场战斗。

view() 的单位视图里多一个可选的 cooldowns：键是配置了冷却（cooldownTicks > 0）的手动技 id，值是剩余冷却 tick 数（0 = 已就绪）。没有冷却的技能不出现，自动技不统计——战斗页只显示手动技的冷却遮罩。

| type | data 字段 |
|---|---|
| start | seed、tickRate、allies（uid、side、slot、name）、enemies（同） |
| attack | actor、target、skillId、skillName |
| skill | actor、skillId、skillName、manual |
| damage | source、target、amount、shieldAbsorbed、hpAfter、overkill、kind、skillId |
| heal | source、target、amount、hpAfter |
| shield | source、target、amount、shieldAfter |
| state | target、state、action（apply/expire）、value、durationTicks、source |
| energy | target、amount、energyAfter、reason |
| death | target、side、killer |
| chargeStart | actor、skillId、skillName、chargeTicks、releaseTick |
| chargeInterrupt | actor、target、skillId、bySkillId |
| chargeRelease | actor、skillId |
| phase | target、from、to、hpPermille |
| rejected | uid、skillId、reason |
| end | outcome、ticks、allyAlive、allyHpPermille、rounds |

damage.data.kind 取值：attack（普攻）、skill（技能）、dot（持续伤害）、reflect（反弹）、delay（延迟伤害）。source 为施法者 uid；施法者已死且无法归属时为 null。

damage.data.amount 是本次造成的伤害总量（已扣护盾，含超出目标剩余生命的部分），overkill 是其中超出目标剩余生命的部分，hpAfter = max(0, 命中前生命 − amount)。反弹按伤害总量计算，不按剩余生命截断，所以致死一击也能反弹出可观的伤害。

state.data.state 取值：defDown、atkUp、defUp、dot、hot、reflect、shield。action 取 apply 或 expire。护盾的施加走 shield 事件，过期走 state 事件（state = shield，action = expire）。

energy.data.reason 取值：deal（造成伤害）、take（承受伤害）、refund（效果返还）、cost（手动技消耗）。

事件顺序上的三条硬约定：

- death 紧跟在造成它的 damage 之后，中间不夹能量事件；被这一击打死的单位不再从这一击获得受击能量。
- rejected 只是界面反馈：它进事件流供界面抖按钮，但**不计入校验和**。玩家点过一次不可用的技能，不能让这场战斗的校验和变掉。
- 同一 tick 内多个相同目标只结算一次：指令里的 targetUids 有重复时按去重后的集合处理。

## 9. 校验和

- 算法：FNV-1a 32 位变体，按 UTF-16 码元逐个混入，先异或再乘 16777619，全部按 32 位无符号取模。
- 覆盖范围：整条事件流，含最后一条 end 事件。end 的 data 里不含 checksum，所以没有循环依赖。
- 同一 seed、同一指令时间线 ⇒ 事件流逐项相等、summary 与 checksum 相等。
- 删、改、加任意一条事件都会让 checksum 变化。
- 引擎另导出 computeChecksum(events)，供回归与基线比对使用。

## 10. 引擎常量

这些是引擎内部常量，内容线不提供，但内容线需要知道它们才能配数值。

| 常量 | 值 | 说明 |
|---|---|---|
| TICK_RATE | 30 | 默认每秒逻辑帧数 |
| ENERGY_MAX / ENERGY_MIN | 1000 / 0 | 能量夹紧区间 |
| ENERGY_ON_DEAL_DAMAGE | 100 | 每条伤害实例给施法者的能量 |
| ENERGY_ON_TAKE_DAMAGE | 60 | 每次被命中给受击者的能量 |
| DEF_MAX | 800 | 减免点上限（80%） |
| DEF_MIN | 0 | 减免点下限 |
| BASIC_ATTACK_INTERVAL | 30 | 普攻默认间隔（tick） |
| ACTION_SPEED_BASE | 100 | 速度基准值 |

伤害公式：raw = atk * power / 1000；afterDef = raw * (1000 - def) / 1000；先扣护盾再扣生命。

治疗量 = atk * power / 1000 + flat，上限为最大生命。护盾量 = 受盾目标最大生命 * power / 1000 + flat。

## 11. 出表须知（给内容线）

- 技能表（skill）一行对应一个 BattleSkillSpec：id、name、manual、energyCost、cooldownTicks、effects。
- 英雄表（hero）给出职业、属性（hp、atk、def、spd）、技能列表、artId，另有两个可选的能量字段 startEnergy 与 energyGainPermille（见第 2.4 节）。
- 每个单位必须且只能有一个 auto = basicAttack 的技能。缺了它单位不会行动。
- 普攻的 target 按第 2.3 节的表配。
- 属性表取值范围：hp 大于 0；atk 不小于 0；def 在 0..800；spd 不小于 1（100 为基准）。
- 效果里的 power、value 都是千分比刻度或绝对值，看字段说明；durationTicks 不小于 1。
- Boss 单位必须给 phaseTable（至少两项，index 从 1 连续），Boss 技能用 phase 标阶段。
- 蓄力技给 charge.ticks；范围技一律做成蓄力技，预警靠 chargeStart。
- Boss 的范围技 target 用 allEnemies（以施法者为参照，打的是玩家全队），不要用 allAllies。
- 第 5 节末尾的三条硬规则（阈值、强度、形态）要在出表时逐条自查。

## 12. 播放须知（给客户端线）

- 建立会话：engine.createSession(battleInit)。播放层持有它，按帧推进。
- 推进节奏：逻辑 30 tick/秒。播放层每渲染帧调用 advance(n)，n 取本帧经过的逻辑 tick 数（不足 1 时累计，攒够再推进）。引擎内部固定步长，帧率抖动不改变结果。
- advance 返回的是这段时间内产生的事件，已按 tick 升序。advance(0) 或负数按空推进处理，不改状态。
- 战斗结束后 advance 返回空数组，summary 可读。
- 手动指令：玩家点技能后调 session.command({ uid, skillId, targetUids })，返回 ok 或 reason。reason 直接对应 CommandRejection，可直接映射成提示文案。
- 被拒的指令会产生一条 rejected 事件，包含 uid、skillId、reason。播放层可据此抖一下按钮，但不要重复弹提示。
- 战斗已经结束（over 为真）或胜负已定（一方全灭）时再下发指令，返回 reason = over 且不发事件：事件流已经封口。
- 命令是在当前 tick 生效的：session.tick 是下一个要执行的 tick 序号。战斗开始的 tick 是 0，第一次 advance(1) 执行 tick 0。
- view() 每帧读：units 里的 hp、maxHp、energy、alive、states 可直接绑 HUD。states 是状态标签数组，只做展示。手动技的冷却遮罩读 units[].cooldowns：键是技能 id，值是剩余 tick（0 = 已就绪），冷却结束的技能值为 0。
- 死亡事件在 damage 之后立刻发出，播放层可以在 death 时播死亡表现，不必等 end。
- end 事件带最终 outcome 与回合数，结算层据此发奖（发奖幂等由领域层的 settlementKey 保证）。
- 不要在播放层里改生命、伤害、掉落或胜负。表现层只读。

## 13. 变更记录

| # | 日期 | 内容 |
|---|---|---|
| 8 | 2026-12-01 | sg4a-3 异常与抗性（第 15 节）：新增 ailment 效果类型（bleed / poison / burn / plague）、BattleResist 单位属性、state 事件的四种新状态值。抗性两层作用于触发率与效果强度。切片里 Boss 不挂异常。 |
| 7 | 2026-12-01 | sg4a-0 4.0 切片接缝（第 14 节）：BattleSummary 增加 downedCounts / downedAtEnd / unitStats；BattleUnitSpec 增加 tactics（BattleSkillRule / BattleAttackPreference）；BattleInit 增加 baseActionIntervalTicks / lethalRule / manualQueue；BattleUnitView 增加 attackIntervalTicks / attacksPerSecondPermille / powerSpeedRatioPermille / queuedSkillId；新增 downed 与 revive 事件、queued 这条 rejection。全部为可选字段，缺省行为与之前逐位一致，基线样本校验和不变。 |
| 1 | 2026-12-01 | sg1a-1 首版定稿。技能与效果结构、Boss 机制、结算顺序、能量与回合口径、事件 data、校验和算法。 |
| 6 | 2026-12-01 | sg3a-1 冷却可见性：BattleUnitView 增加可选字段 cooldowns（键是配置了冷却的手动技 id，值是剩余冷却 tick，0 = 已就绪），供战斗页画手动技冷却遮罩。只统计手动技；没有冷却的技能不出现。字段可选，不读它的地方行为不变。 |
| 5 | 2026-12-01 | sg2a-3 单位级能量参数：BattleUnitSpec 增加 startEnergy（开场能量，千分比，缺省 0）与 energyGainPermille（能量获得倍率，千分比，缺省 1000）两个可选字段，为数值调整铺路。缺省时行为与此前完全一致，基线样本校验和不变。 |
| 4 | 2026-12-01 | sg2a-2 次要项（集成评审 A7~A15）：A7 death 紧跟 damage，濒死单位不再从致死一击拿受击能量；A8 指令目标去重；A9 胜负已定后指令被拒；A10 修正 damage.amount 的注释口径（行为不变，amount 是伤害总量、含溢出）；A11 能量常量与契约对齐为 100 / 60（取代码实际值，理由见第 5 节）；A12 session.summary 返回副本；A13 seed 与 tickRate 归一到整数，start 事件不回显浮点；A14 rejected 只作界面反馈，不进校验和；A15 dot 属于敌方向效果，且施法者被反弹打死后多段攻击不再继续。 |
| 3 | 2026-12-01 | sg2a-1 重要修复（集成评审 A1~A6）：A1 dot/hot 的 stack 模式叠加每跳伤害；A2 普攻的伤害事件 kind 为 attack（技能才是 skill）；A3 护盾被打空后清空过期时间，之后再上盾按新盾时长过期；A4 chargeStart 公告的 releaseTick 与实际释放 tick 一致；A5 致死一击同样触发反弹；A6 打断后蓄力技至少再冷却 30 tick，打断买得到停顿。 |
| 2 | 2026-12-01 | sg1a-2 实现期修正：阶段检查从 T0 移到 T5（末尾），保证播放层即时结算与无头时间线结算的事件流一致；阶段只约束自动技，手动技不受阶段限制；energy.reason 增加 cost；dot 效果增加 stack；护盾过期走 state 事件（state = shield）；指令目标校验补上存活与阵营要求；**目标规则一律以施法者为参照**（实现期按绝对阵营解析会让 Boss 普攻打到自己身上）。 |

## 14. 4.0 切片扩展（sg4a-0 定稿）

本节的字段全部是**新增的可选字段**。不填它们时，引擎行为与 sg4a 之前逐位一致，`lab/fixtures/sgcity/battle/` 的基线样本校验和一个都不变。三条并行线只通过本节与 `contract/battle.ts` 相接。

### 14.1 摘要：可解释战果

`BattleSummary` 增加三个可选字段：

| 字段 | 类型 | 语义 |
|---|---|---|
| downedCounts | Record<string, number> | 单位 uid 到本场被击倒次数的映射，非负整数。只在 `lethalRule='downed'` 时出现 |
| downedAtEnd | string[] | 战斗结束时仍处于重伤态的单位 uid，按 units 顺序。领域层据此写 `HeroState.injured`。death 模式不写 |
| unitStats | BattleUnitSummary[] | 每个单位的行动统计，顺序 = start 事件的 allies 后接 enemies |

`BattleUnitSummary` 字段：`uid`、`side`、`actions`（动作次数）、`damageDealt`（实伤，含溢出）、`healingDone`（有效治疗）、`damageTaken`（承受伤害，含被护盾吸收）、`downedCount`、`ailmentApplied`、`ailmentResisted`、`lastDownedBy`（最后一次被击倒的来源 uid，没有为 null）。

口径说明：
- `actions` 只统计**真正执行**的动作。被拒的指令、因无目标而空转的行动都不计；
- `healingDone` 是实际加到生命上的量，治疗溢出不计；
- `damageTaken` 含被护盾吸收的部分，与 `damage.amount` 同一口径；
- `allyAlive` 在 `lethalRule='downed'` 下统计的是「未真阵亡」的单位数。重伤单位仍算存活，领域层判「全员重伤」要看 `downedAtEnd`，不能看 `allyAlive`。

### 14.2 重伤态（lethalRule = 'downed'）

`BattleInit.lethalRule` 缺省 `'death'`，即现状：生命归零立即阵亡、移出目标集合、发 death。

传 `'downed'` 时改为：

| 项 | 规则 |
|---|---|
| 进入 | 生命降到 0 即进入重伤态：发 `downed`（带本场第几次被击倒），不发 death |
| 行动 | 重伤期间不行动，也不累积行动读条 |
| 受击 | 仍可被攻击，50% 几率闪避（走引擎自己的确定性随机，可复现）。被闪避时发 `attack` 但不发 `damage` |
| 治疗 | 仍可被治疗，也可被选为治疗目标 |
| 复活 | 生命被治疗到最大生命的 30%（含）以上时复活，发 `revive`。复活按「治疗结算的单位与时机」立即生效 |
| 再次归零 | 复活后生命再次降到 0，计一次新的击倒，`downedCounts` 继续累加 |
| 持续伤害 | 重伤期间暂停跳数（不推进 nextTick，不扣血），复活后继续 |
| 击倒计数上限 | `downedCounts` 不设硬上限，领域层按 1~3 层封顶记账 |

胜负判定（顺序不可交换）：
1. 敌方**全部处于重伤态或已阵亡**（没有一个能行动）→ 判 win；
2. 否则我方**全部处于重伤态或已阵亡** → 判 lose；
3. 否则 tick 数达到 maxTicks → timeout。

第 1 条先于第 2 条：同归于尽算 win（打 Boss 的目标是杀 Boss），与既有口径一致。

超时与重伤：重伤单位不行动，若双方都只剩重伤单位，第 1/2 条会在同一 tick 内先判定，残局不会无限拖到 maxTicks。因为「没有一个能行动」本身就是胜负条件。

对既有事件的影响：`death` 保留，含义收窄为「真阵亡」；`lethalRule='death'` 下语义完全不变。`lethalRule='downed'` 下我方不会再收到 `death`，播放层要同时处理 `downed`（倒地）与 `death`（阵亡）。

本模式新增/扩展的字段：

| 位置 | 字段 | 说明 |
|---|---|---|
| BattleEventType | downed | 进入重伤态。data：target、side、downedCount（本场第几次）、source |
| BattleEventType | revive | 复活。data：target、side、hpAfter、source |
| BattleDamageEventData | dodged? | 为真表示这次攻击被重伤闪避：amount / shieldAbsorbed / overkill 恒为 0，生命未变。仍发一条 damage，播放层据此播「闪避」而不是「无损命中」 |
| BattleUnitView | downed? | 该单位是否处于重伤态。仅 `lethalRule='downed'` 时写；重伤时 `alive` 仍为 true |

选靶口径（重要）：自动选靶优先未重伤的单位；只有对面全员重伤时才回退到可以打重伤单位。己方集合（`allAllies` / `lowestHpAlly`）**保留**重伤单位——治疗是唯一能把人救回来的手段，救护必须能选中倒地的人。

引擎常量：`DOWNED_DODGE_PERMILLE = 500`（闪避率）、`REVIVE_HP_PERMILLE = 300`（复活阈值）。

死亡模式的摘要形状不变：`downedCounts` / `downedAtEnd` / `unitStats` 三个字段只在 `lethalRule='downed'` 时写入，所以 `lab/fixtures/sgcity/battle/` 的基线样本一个都不受影响。

### 14.3 出手间隔与力速比

`BattleInit.baseActionIntervalTicks` 缺省 30。

```
行动间隔（tick）= max(1, floor(基准间隔 × 100 / max(1, 速度)))
每秒出手次数   = 1000 × tickRate / 行动间隔        （千分比，向下取整）
力速比         = floor(力量 × 1000 / max(1, 速度)) （千分比，纯读数）
```

取整规则定稿：**只在最后一步向下取整一次**，中间不取整。技能自身声明了 `intervalTicks` 时用技能值覆盖基准间隔，否则用 `BattleInit.baseActionIntervalTicks`，再否则用 30。

只有速度影响间隔。力量（`stats.atk`）只进伤害公式，完全不进间隔公式。力速比只是给玩家看的读数，不参与任何结算——UI 显示它、行动间隔、每秒出手次数三个数，全部读 `view()`，不得另算一套。

`BattleUnitView` 新增三个可选整数字段：`attackIntervalTicks`、`attacksPerSecondPermille`、`powerSpeedRatioPermille`。

### 14.4 战术规则

`BattleUnitSpec.tactics`（可选）承载战前配置。规则由领域层落档后填入，**引擎不读表**。缺省 = 按技能自身 `auto` 字段行动，也就是现状。

```ts
// 示例：张飞——大招、普攻、治疗都配了规则
{
  uid: 'hero-zhangfei', side: 'ally', slot: 0, name: '张飞',
  stats: { hp: 900, atk: 120, def: 200, spd: 88 },
  skills: [ /* 普攻 pa、蓄力技 smash、治疗技 shout */ ],
  tactics: {
    skills: {
      smash: { mode: 'always' },
      pa: { mode: 'off' },
    },
    attackPreference: 'lowestHp',
  },
}
```

规则判定顺序（一个单位的行动阶段，自上而下，第一条满足即执行）：

1. **已排队的手动大招**：`manualQueue` 模式下，本 tick 若该单位行动且存在排队的技能，优先释放它，**不重置行动读条**；
2. **可打断的敌方蓄力**：配置了 `interruptCharge` 且当前有敌方在蓄力的技能，按技能列表顺序取第一个；
3. **达到阈值的治疗**：`healThresholdPermille` 非空且存在生命千分比低于该值的存活队友；
4. **`mode: 'always'` 的自动技**：按技能列表顺序取第一个（不是按 priority，priority 只在同一技能内比较）；
5. **普通攻击**：`attackPreference` 决定目标。

同优先级满足多个条件时取**技能列表靠前者**；目标同值时按稳定 `uid` 升序决胜。

`healOnly: true` 表示该单位不会执行第 5 步（不普攻）。若第 1~4 步都不满足，本次行动空转，不推进读条以外的事。

`mode: 'off'` 的技能永不自动释放，但**手动仍可释放**。

**生效边界（重要）**：新的判定顺序只在单位带了 `tactics` 时生效。没带 `tactics` 的单位沿用旧口径——按 `priority` 降序、并列按 `skillId` 升序选一个自动技，然后普攻。这样做是为了让历史对局回放与基线样本逐位不变；领域层给切片英雄一律填 `tactics`，实际玩法走的是新顺序。

第 2 步（打断蓄力）的实现细节：只挑带 `interruptCharge` 效果、且当前至少有一个敌方在蓄力的技能，命中第一个在蓄力的敌人（按单位顺序）。蓄力预警的意义就是「你有机会打断」，所以它排在治疗之前。

### 14.5 手动技排队（manualQueue）

`BattleInit.manualQueue` 缺省 `false`：指令立刻结算并释放，与现状一致。

传 `true` 时：
- `command()` 校验通过后不立刻释放，只把 `{ skillId, targetUids }` 记在该单位的排队槽上，返回 `{ ok: true }`；
- 能量与冷却在**指令被接受时就扣除**，避免排队期间被重复排入；
- 已有排队时再下发同一单位的手动技，返回 `reason: 'queued'`（新 rejection 值）；
- 排队在该单位下次行动时于第 1 优先级释放，**不重置行动读条**：释放后 `nextActionTick` 仍按原有节奏推进；
- 排队槽只存一个技能。释放或被清除后 `view().units[].queuedSkillId` 为 null；
- 单位在排队期间进入重伤态，排队保留（复活后仍会放）。

### 14.6 给两条线的对接须知

内容线（`sg-4c-grid`）：
- 战后重伤层数读 `summary.downedAtEnd` 与 `summary.downedCounts`，不要读 `allyAlive`；
- `HeroState.injured` 封顶 3，来源是本场的 `downedCounts[uid]`；
- 战术配置写进 `BattleUnitSpec.tactics.skills[skillId]`，阈值千分比；
- 出手节奏改 `BattleInit.baseActionIntervalTicks`，从 balance 表填，不要改引擎。

客户端线：
- 重伤读 `downed` 事件，不要当成 death；
- 战术面板的规则类型就是 `BattleSkillRule` / `BattleAttackPreference`；
- 手动技按钮文案改为「排入大招」，点击后看 `queuedSkillId` 显示已排队态；
- 力速比、行动间隔、每秒出手次数三个数直接读 `view()`。

## 15. 异常状态与抗性（sg4a-3 定稿）

### 15.1 效果类型 ailment

```ts
{ type: 'ailment', ailment: 'bleed' | 'poison' | 'burn' | 'plague',
  power?, value?, durationTicks, intervalTicks?, stack? }
```

| 种类 | 结算 | 强度字段 |
|---|---|---|
| bleed 流血 | 每 intervalTicks 跳一次伤害，固定为 `dot` 类伤害事件 | power（施法者 atk 的千分比，作为每跳基准） |
| poison 中毒 | 同上 | power |
| burn 灼烧 | 同上 | power |
| plague 瘟疫 | 不跳伤害，只削减该单位受到的治疗 | value（削减千分比，0~1000） |

- `intervalTicks` 缺省 30；`durationTicks` 不小于 1；`stack` 缺省 replace；
- 三种持续伤害异常与通用 `dot` 共用一个状态模型：状态种类分别是 `bleed` / `poison` / `burn`，`state` 事件的 `state` 字段带得出具体种类，播放层可据此换图标；
- 异常是**敌方向效果**：手动指定目标时，目标必须在敌方，与 dot 一致；
- 新一轮同种异常按 `stack` 策略处理，replace 会重置持续时间（这也是「到期后不再跳伤」的性质能成立的前提：不重挂就不会延长）。

### 15.2 抗性的两层公式

单位属性 `resist: { bleed, poison, burn, plague }`，四项独立，千分比 0~1000，缺省 0，越界夹紧。

抗性值 R 同时作用在两个地方，**不是**只作用一次：

```
第一层 触发率：开启概率 = 1000 - R
   掷 rng.nextInt(1000) < (1000 - R) 才挂上；否则记为「被抵抗」，不产生任何状态与伤害
第二层 效果强度：
   持续伤害  每跳 = floor( floor(施法者 atk × power / 1000) × (1000 - R) / 1000 )
   瘟疫      削减 = floor( value × (1000 - R) / 1000 )
```

由此得到两条硬性质：R = 0 时 `rng < 1000` 恒成立，**必然触发**；R = 1000 时上界为 0，**必然不触发**。中间档同时降低触发频率与每次强度，所以「抗性越高，异常造成的总伤害不增」是单调的。

两层为什么都要：只降触发率会让抗性变成纯赌博（一次没被挡就等于没抗性）；只降强度会让高抗单位仍被挂满四种异常、界面读不出来。两层叠加后，抗性高的单位既少中、中了也轻。

### 15.3 与重伤、与其他系统的交互

- 重伤期间持续伤害暂停跳数（第 14.2 节已定）；实现上是把错过的跳数空推过去，**复活后按原节奏继续**，不会把停摆期一次性补算成暴毙；
- 瘟疫不跳伤害，所以在重伤期间无事可做，也不影响复活判定（复活看的是治疗后的生命千分比，而瘟疫已经先削减过治疗量）；
- 净化（`dispel`）把四种异常当减益处理，按状态列表顺序移除；
- 死亡（真阵亡）时状态清空；重伤不清空——这正是「复活后持续伤害接着跳」的依据。

### 15.4 摘要计数

`BattleUnitSummary.ailmentApplied` / `ailmentResisted` 记在**施法者**身上：成功挂上算 applied，被第一层挡下算 resisted。战后页据此显示「异常命中 12 次 / 被抵抗 5 次」，Boss 战败提示里的「推荐抗性」就是从这里推出来的。

### 15.5 切片边界

4.0 切片里张角只用蓄力，**不挂异常**。本节的结算与测试先落地，异常挂到 Boss 技能上是 4.2 与第五批的事。这样切片只需要调一个 Boss 机制，不必同时调两套。

## 16. 变更申请 CA-01（2026-12-03，对应整改计划 C-01 / C-02）

> 状态：**集成方自评通过**（当前仅 `standalone-wechat-sgcity` 一条主线在改，无其他并行线可送审；评审依据见 §16.5）。本节先于代码落地；通过前不改 `contract/battle.ts`。

### 16.1 `BattleUnitSpec.autoModeDefault?: boolean`（C-01）

- 语义：战前编队方案的主动技默认控制。缺省或 `true` = 现状（引擎按战术/自动规则释放）；`false` = 本场主动技只由玩家指令释放。
- 只控制**主动技**。普攻、行动读条、蓄力、重伤与被动效果完全不受影响；`manualQueue`、能量与冷却口径不变。
- 激活优先级：战中 `session.command({ auto })` ＞ 本字段 ＞ 技能自身 `auto`。战中切换只活在本场，不写存档、不影响编队。
- 兼容：字段可选，不填时事件流与校验和逐位不变；回放旧档、基线样本不受影响。

### 16.2 `BattleCommand` 改为可判别联合（C-01 / C-02）

保留现有对象形状作为技能指令形态，等价补上判别字段：

```ts
type BattleCommand =
  | { kind?: 'skill'; uid: string; skillId: string; targetUids?: string[]; auto?: boolean; immediate?: boolean }
  | { kind: 'focus'; uid: string; targetUid: string | null };
```

- `focus` 是**本场战斗指令**：只改该单位的 `rt.focus` 当前目标指针，不写 `hero.tactics`、不改编队、不产生技能效果，也不消耗能量与冷却。
- 与技能效果 `focus`（逐层攻击加成）是两个概念：指令名 `focus-command`，效果类型仍叫 `focus`，消费方按 `kind` 判别，不得混用。
- 目标校验同技能指令：必须存在、存活、属于该单位的敌对阵营；非法目标返回 `reason='target'` 且不改状态。`targetUid: null` 表示清除当前目标，之后按 `currentTarget` 规则回退 `frontEnemy`。
- 目标死亡时沿用既有 `currentTarget` 回退规则，不新增删除指令。
- 时间线：`TimedCommand` 继承该联合，`focus` 指令和技能指令按同一 tick 进入时间线；`simulate(init, timeline)` 与播放层 `command()` 结果必须一致。

### 16.3 集火读数（C-02）

- `BattleView.focusUid?: string | null`（可选）：该方当前目标指针的 uid，供 HUD 显示。缺省视为无显式目标，消费方回退显示 `frontEnemy`。
- `BattleEventType` 新增可选事件 `focus`（data：`uid`、`targetUid`），只作反馈与时序记录，**不进校验和**（与 `rejected` / `autoMode` 同类）；校验和仍只看影响战斗状态的事件。
- 纯 HUD 改动不要求领域层配合；领域战术中的 `currentTarget` 偏好继续走同一指针。

### 16.4 缺省行为与回归

- 三处新增全部可选：不带 `autoModeDefault`、不带 `kind:'focus'`、不读 `focusUid` 的旧调用方行为逐位不变。
- 必补确定性用例：战前 `false` 装配下主动技不自动释放而普攻照常；战中 `auto` 覆盖默认值；集火进入 timeline 并可 `simulate` 复现；集火非法目标不改状态；目标死亡后 `currentTarget` 回退；HUD 读数与 `rt.focus` 一致。

### 16.5 评审记录

- 影响线：战斗引擎（本仓库内）、战前装配 `battle-adapter.ts`、战斗页 HUD、战术面板、领域会话。全部在集成分支内，无跨工作树合并风险。
- 兼容范围：旧档、旧回放 fixture、旧调用方均走缺省分支；没有删除或改名既有字段。
- 验证门槛：`npm run check` 全绿，基线样本 checksum 不变；不满足则该申请退回，不允许靠改基线掩盖。

## 17. 变更申请 CA-06（2026-12-03，对应整改计划 C-06 / UI-08：战斗中改战术）

> 状态：**集成方自评通过**（仅单机主线；无其他并行线可送审）。本节先于代码落地。

### 17.1 新增 `kind: 'tactics'` 战斗指令

```ts
interface BattleTacticsCommand {
    kind: 'tactics';
    uid: string;
    /** 整份替换该单位本场战术；undefined 表示恢复战前装配。 */
    tactics?: BattleTactics;
}
type BattleCommand = BattleSkillCommand | BattleFocusCommand | BattleTacticsCommand;
```

- 只对己方存活单位生效；非法单位或战斗已结束时返回明确失败，不改变任何状态。
- 指令只改当前战斗运行时的 `unit.tactics`，结束后丢弃；**不写** `hero.tactics` / `SquadPreset.tactics`。
- 与 `auto` 指令叠加时，`auto=false` 仍屏蔽主动技自动释放；本指令只替换规则表。
- 新事件 `tactics`（data：`uid`、`count`）参与校验和：规则改变会影响后续行动，必须可复现。
- `TimedCommand` 包含本形态，暂停面板的每次修改都写入时间线；`simulate(init, timeline)` 与播放层结果一致。

### 17.2 两种保存范围（UI-08 / 3.1）

- **仅本场**：战斗页通过 `session.command({ kind:'tactics', uid, tactics })` 下发，写入时间线；返回编队后无残留。
- **同步到当前编队**：战斗页同时调用 `GameSession.setSquadTactics(activeSquadId, heroUid, rules, 'preset')`；下一场生效，当前战斗中另走本场指令。
- `setSquadTactics(..., 'battle-only')` 仍明确拒绝并提示走战斗页指令，不静默写持久化编队。

### 17.3 兼容与回归

- 新增字段与事件均为可选；旧指令、旧回放不带本形态时行为不变。
- 必补用例：战中修改只影响本场、时间线复现一致、非法单位被拒、同步编队写方案且不动英雄本体。

## 18. 赤壁战前准备的装配接缝（2026-12-08）

> 细节见 `doc/contracts/sgcity-grid.md` §6.5。本节只界定战斗线的边界。

- **不改** `BattleInit`、`BattleUnitSpec`、`BattleSkillSpec` 的形状，不改引擎结算顺序，不改校验和算法。
- 战前装配 `domain/battle-adapter.ts` 从 `expedition.flags` 读赤壁准备状态，在构造 `BattleInit` 之前：
  - 按已清火船数增删敌方 `e0303` 火油舟师（Boss 保持 0 号槽）；
  - 按东风/清船状态把 `e0390` 的技能 id 换成 `skill.json` 中的弱化版本。
- 所有伤害数值写在 `skill.json`，装配层只做 id 替换；弱化版本保留 `charge` 与可打断窗口，手动解法不被准备状态取代。
- 旧档、其它地图、塔战和非 Boss 战都不走这条分支；测试用同一份 `BattleInit` 形状断言敌方数量与技能 id。

## 19. 奇物固定效果的装配接缝（2026-12-09）

> 来源：产品基线 v3.3 §4.7 E「奇物与装备详情」。奇物无品质、不可打造强化分解，
> 但每款有一款固定效果（兵书、医书、宝玉、印玺方向），固定效果不随强化提高。

- **不改** `BattleInit`、`BattleUnitSpec`、`BattleSkillSpec` 的形状，不改引擎结算顺序。
- 效果写进 `skill.json`（10 款奇物各一条手动技，`skill-uq-*`），装备用 `fixedSkillId` 指向它；
  装配层 `domain/battle-adapter.ts` 只按 id 取技能，**不写死任何系数**。
- 团队类效果（护盾、治疗、增益、净化、反弹）用 `target: allAllies`，因此**必须作为独立技能
  挂进技能表**，不能拼在单体普攻的效果里——普攻的目标集是单个敌人。
- 奇物固定效果是**手动技**：带能量消耗与冷却，不随普攻白嫖，避免变成无脑连点的免费技能。
- 装配口径：该武将穿戴的每件奇物各贡献一条技能；奇物槽唯一，所以一个武将最多带一款奇物效果。
  奇物本身全档唯一（`grantUnique` 保证只入账一次），重复穿戴不会产生第二份效果。
- 三款纯属性奇物（行军囊、朱雀宝玉、白虎宝玉）不带技能；其余十款带固定效果技能。
- 展示：装备详情读模型的 `fixedEffect` 字段给出奇物实际效果说明（`equipment.fixedEffectDesc`），
  普通装备仍显示强化说明，不混用。

**必测**：13 款奇物都有属性或效果、技能 id 存在于技能表、团队效果用 allAllies、
穿戴后技能真的进入战斗单位技能表、奇物技是手动技且带能量与冷却、详情读模型给出实际说明。

## 20. 八图首领的差异化接缝（2026-12-09）

> 来源：路线图 §二「八图逐张做出区别」与玩法总表 §5.2～§5.8 的每条 Boss 机制。

- **不改** `BattleInit` 与战斗引擎：差异化全部落在 `skill.json` 的技能条目与 `enemy.json` 的
  `skillIds` 指向，改的是「这位 Boss 放什么招、招里带什么效果」，不是改结算逻辑。
- `map-04`～`map-08` 的五位首领各自持有一条**专属机制技**（`skill-e0*` 段），
  不再共用同一套「蓄势 + 变阵」模板：
  - 董卓 `skill-e0490-taunt`：蓄力带嘲讽，把火力拉回自己身上；
  - 袁绍 `skill-e0590-shield`：蓄力同时给自己护盾与指挥增益；
  - 诸葛亮 `skill-e0690-array`：蓄力附带延迟伤害与行动延迟（八阵减速）；
  - 孟获 `skill-e0790-beast`：蓄力附带全体持续伤害（野兽迁徙）；
  - 司马懿 `skill-e0890-oracle`：蓄力附带延迟伤害（星象三阶段的第一段）。
- 每条机制技都**保留可打断窗口**（`charge.ticks`），手动解法不被准备状态取代；
  与赤壁样板的弱化技能同一原则。
- 机制技的 `aoeDamage` 威力按图分档（董卓/袁绍 380、诸葛亮 360、孟获 340、司马懿 420），
  差异化主要由附加效果承担；其中**司马懿必须保持 420**——星台削弱测试按该基准计算比例，
  改动会连带改变机关削弱口径，属于数值变更而非机制补齐。
- 「召唤援军」这类需要引擎动态加单位的机制**本轮不做**：战斗契约没有该效果类型，
  要新增得同时改引擎结算顺序与 `BattleInit` 形状，属于另一轮契约变更。

**必测**：五位首领的技能 id 集合互不相同、每位都有可打断的蓄力技、机制技威力不全相同。

## 高阶套装与转职实战（2026-12-17）

敌方标记为可净化减益。持有标记期间，受到敌对普攻的减防后伤害增加 10%，刷新不累加，不影响技能和持续伤害。猎人及十胜十败共用标记规则。医官仁心净化先驱散最虚弱队友一个减益，再治疗该队友。套装的固定开场和三动回复不吃单位能量倍率。

主线、塔战、演练按同一实穿快照计算。四防具计数，允许二加二，四件保留二件。各套用下表替换旧的四维统一加成。属性类增幅作用于含装备的对应面板数值，整数向下取整。战斗触发不改存档。

| 套装 | 二件 | 四件 |
|---|---|---|
| 赤壁 | 速度 +12%，灼烧抗性 +250‰ | 敌方首领变阵后自身攻击 +20%、防御 +100 点，持续 180 刻，刷新不叠加 |
| 毒巢 | 中毒和瘟疫减疗强度 +30% | 主动技对有毒目标额外结算一跳毒，不耗层。每人每 120 刻一次，群攻仅触发一个目标 |
| 天策 | 施加给友方的正面状态延长 25% | 每场开局额外 250 能量，受能量上限限制 |
| 无双 | 攻击 +15% | 首次主动技结束后追加一次基础攻击，携带普攻被动，不占行动，不递归 |
| 不灭 | 生命 +18%，自身收到的盾量 +15% | 每场第一次致命伤保留 1 生命，再获得 20% 最大生命的盾，持续 180 刻 |
| 幻影 | 速度 +12%，闪避 +100‰ | 闪避敌方普攻或技能后，按攻击 80% 反击，冷却 90 刻，反击不触发反击或反弹 |
| 焚天 | 灼烧每跳 +40% | 主动技造成实伤后，对命中且仍有灼烧的敌人各补一跳火伤，不消耗灼烧，每目标每次施法最多一次 |
| 神机 | 攻击、受击回能 +20%，友方增益延长 15% | 每完成三次普攻或施法回复 180 能量，蓄力在释放时计，排队本身不计 |
| 镇国 | 攻击 +10%、防御 +12% | 开战全队攻击 +12%、防御 +80 点，持续 240 刻，同套不叠加 |

主动技按技能表 manual 标记识别，手动、即时打断和战术接管一致。增益时长只影响正面状态，不延长独立盾、减益和套装时限。烈枪兵横扫溅射全体，骁骑骑袭四段独立选敌。全体异常逐人判定，不因单人抵抗或瘟疫结算提前退出。施放减益、治疗被动按目标阵营执行。

## 蓝装套装试行规则（2026-12-17）

主线与塔战均按实穿防具四槽计数，二加二保留两种二件效果，四件同时保留自身二件。蓝套不再统一提高四维。破阵二件攻击 +12%，四件普攻命中本次选敌前已有的集火目标且目标仍可行动时追加一次攻击 35% 的物理伤害，事件 set-pozhen，不递归。坚守二件防御 +20%，四件开战时自身获得最大生命 20% 的盾，持续 180 刻。疾风二件速度 +15%，四件在第 0 刻行动排序中优先于普通单位，同组按速度和 UID 排序；后续完全按常规读条。均不替代排队指令。

## 21. 南中双首领的倒下联动（2026-12-10）

2026-12-17 S6 试行双人同场预算。仅南中网格首领格孟获和祝融同时出场时，二人各取表内生命的 50%、攻击的 70%，逐项向下取整。首通与重玩一致。每处不同的东西药泉再令两人各减 20 攻击，持续伤害技能的每跳威力相对原值减少 30%，两泉合计减少 60%。不减直接伤害倍率、不改蓄力、阶段或倒下联动。单人、线性旧战和试炼塔不套用双人预算。

> 来源：路线图 §二 南中毒林行「对照总表补双首领或阶段衔接设计并单独验收」；
> 缺口核查 §五.4「一方倒下另一方强化的联动规则仍未实现」。

- **引擎侧新增一个 opt-in 单位字段** `BattleUnitSpec.enrageOnBossDowned`：
  `{ atkPermille: number }`（千分比点数）。这是本契约唯一一处引擎改动，
  形状与 sg4a 系列字段同一原则：不配 = 引擎行为与改动前完全一致，基线校验和不变。
- **触发条件**：同侧「有 phaseTable 的单位」（`isBoss`）进入重伤态时，
  持有本字段的同侧存活单位获得永久攻击加成，每次触发累加，复活后再倒地再次触发。
  普通小兵（无 phaseTable）倒下不触发——「一方倒下」指的是双首领，不是清杂兵的代价。
- **与限时增益分开记账**：加成记在 `UnitRuntime.enrageAtkPermille`，
  不进限时状态列表，不随 tick 过期、不被驱散打断清掉；`currentAtk` 把它并入
  攻击倍率的千分比加成段。
- **事件**：每次触发发一条 `'enrage'` 事件（actor=获得加成者，source=被击倒者，
  atkPermille=本次新增量，total=累计值），**进校验和**——它影响后续结算，回放必须包含。
  未启用该字段的战斗不会产生此事件，既有样本校验和一位不变。
- **配置**：仅 `enemy.json` 的孟获 `e0790` 与祝融 `e0791` 配
  `{"atkPermille": 250}`（约 +25% 攻击）；其余敌人不配。装配层按行透传。
- **播放层**：战斗页收到 `'enrage'` 事件弹 toast（「某某怒火中烧：攻击提升」），
  让玩家读出「谁倒下 → 谁强化」的因果。
- 不改 `BattleInit` 形状、不改结算顺序、不改涿郡教学与既有五图装配。

**必测**：配置侧仅双首领带字段；装配层透传；引擎侧倒下触发加成与事件、
复活再倒地累加、小兵倒下不触发、未配字段单位不受影响（防外溢）。

## 22. 司马懿星象三段与阶段演出（2026-12-10）

> 来源：§20「司马懿 `skill-e0890-oracle`：蓄力附带延迟伤害（星象三阶段的第一段）」；
> 路线图行「验证四座星台、阶段蓄力、最终结算」；缺口核查「五丈原多阶段演出仍缺」。

- **星象三段落地为三条 phase 门控技能**（不改引擎、不改 `BattleInit`）：
  - `skill-e0890-oracle`：门控 `phase: 1`，aoe 420 + 延迟星坠 200@45（§20 原样）；
  - `skill-e0890-oracle-2`（星坠）：门控 `phase: 2`，aoe 420 + 两发延迟 240@45/240@105；
  - `skill-e0890-oracle-3`（天变）：门控 `phase: 3`，aoe 420 + 两发延迟 300@45/300@105。
- **aoeDamage 一律保持 420 基准**（§20 红线：星台削弱测试按该基准计算比例）；
  段位提升只走 `delayDamage` 的段数与威力。全部保留 `charge.ticks: 60` 打断窗口；
  五丈原星台的装配削弱（§15，蓄力 aoe 每台 -10%）作用于全部三段。
- `e0890.skillIds` 同时携带三段；引擎按 `unit.phase` 门控保证同一时刻只有一段可放，
  基础段门控 `phase: 1` 让位给变体。
- **阶段演出**：引擎 `'phase'` 事件已存在、形状不变。播放层（BattleView）按
  target uid 从单位技能表反查 `phaseTable` 对应条目的 `label`，toast「名字 · label」；
  八图首领的阶段表全部补齐 label（张角/华雄/周瑜原有，董卓「火势渐起/烈焰焚城」、
  袁绍「严阵既成」、诸葛亮「八阵渐成」、孟获「蛮酋之怒」、祝融「烈焰」、
  司马懿「星垂平野/天变」），缺 label 回退「进入新阶段」。
- label 是演出文案：不进事件、不进校验和；阶段表数值未动，既有样本校验和不变。
- 阶段音效归音频批次。

**必测**：三条星象段存在且 aoe 均为 420、各有 charge 窗口与正确 phase 门控；
e0890.skillIds 携带全部三段；八图首领阶段表全带 label；
引擎侧阶段 2/3 时对应变体才可放（基础段不再越段施放）；
星台装配削弱覆盖三段的 aoe。


## 23. 【变更申请 · 待评审】动态援军：BattleInit 波次入场与 reinforce 事件（2026-12-18）

> 来源：玩法总表 §5.4「粮道、辎重与援军」（Boss 袁绍「开场护盾、两轮援军和指挥增益；粮营全破后取消第二轮援军」）；
> [sgcity-grid.md](sgcity-grid.md) §16 的登记保留项「援军若要做成真实的额外单位，需要引擎支持动态加单位并改 BattleInit 形状」；
> 竞品对照第 1 条「已知未做的引擎项」。现行近似（粮营全破仅摘 `skill-e0590-shield`）只表达护盾压力，
> 「两轮援军」目前没有真实单位入场。本申请把「援军」从文案落为引擎机制。
>
> **状态：待评审。评审通过后才改 `contract/battle.ts` 与引擎；本节在批准前是设计稿，不是已定稿契约。**

### 23.1 改什么（契约面，全部可选、缺省零漂移）

`BattleInit` 新增可选字段：

```ts
/** 动态援军（2026-12-18 §23，可选）。缺省不出现 = 行为与此前逐位一致。 */
reinforcements?: BattleReinforcementSpec[];
```

```ts
export interface BattleReinforcementSpec {
    /** 援军 id，本场内唯一；用于事件、unitStats 追加与战报展示 */
    id: string;
    /** 入场 tick（含）。到点时若战斗已结束则该援军不再入场 */
    atTick: number;
    /** 入场单位规格，与开场单位同形（stats/skills/tactics 全量） */
    unit: BattleUnitSpec;
    /** 入场阵营；缺省 'enemy' */
    side?: Side;
}
```

`BattleEventType` 新增 **`reinforce`** 事件，data：`{ uid, side, name }`。
**进校验和**（与 `enrage` / `tactics` 同类：改变后续结算状态）；校验和算法本身不变，
只有实际发生援军的战斗事件流才会多出该事件——不配置 `reinforcements` 的战斗
（含全部既有 fixture 与基线样本）事件流与校验和逐位不变。

### 23.2 引擎语义（定稿候选）

1. **入场时点**：tick 推进内、当轮任何行动结算之前（入场先于行动；援军入场当 tick 不行动，
   `nextActionTick = atTick + 行动间隔`，行动间隔按其自身 spd 与 `baseActionIntervalTicks` 计算）。
2. **入场位置**：排入所属侧单位列表尾部（不抢占开场单位的 slot）；`uid` = `spec.unit.uid` 原样
   （装配层保证本场唯一）。若该侧存活+重伤单位已达 **12**（每侧硬上限，约 2 倍常规阵容），
   该援军按配置顺序**静默丢弃**（不产生事件——「什么都没发生」也是一种确定性结果）。
3. **入场条件**：到点时战斗未结束即入场；不检查入场者是否「还有队友」——援军单人入场合法。
4. **胜负判定**：未入场的援军**不计入**存活/全灭判定。速杀主将（ death 模式清场 /
   downed 模式对方全场重伤判胜）在下一波 `atTick` 之前结束时，该波不出现——
   与总表「单体分支适合快速压主将」的取舍一致。
5. **`BattleSummary.unitStats` 顺序契约扩展**：现有口径「顺序与 start 事件的 allies + enemies 一致」
   增补为「start 名单在前，其后按 `reinforce` 事件顺序追加援军」。结算器按 uid 聚合，
   既有战斗（无援军）顺序不变。
6. **确定性**：入场不消耗随机数（种子流不变）；同一 BattleInit + 同一指令时间线
   在 simulate 与分段推进下产生相同的事件流与校验和（§1 铁律沿用）。
7. **重伤/死亡语义沿用**：援军按 `BattleInit.lethalRule` 同规处理；
   downed 模式下援军倒地同样占位、可被治疗复活。

### 23.3 不做的事（本轮非目标）

- **HP/阶段触发的召唤**（总表 §4 华雄「半血召唤两名援军」）：需要监听另一单位生命阈值，
  与 `atTick` 是两种触发器。本轮只做时间触发；华雄半血召唤留待单独申请
  （届时可复用本节单位入场与 `reinforce` 事件，仅增触发器字段）。
- 召唤技（单位技能带出分身）：不做。
- 援军入场攻击/出场演出动效：播放层自行处理，本契约只定事件。
- 存档：`reinforcements` 是 BattleInit 运行时参数，不落存档、不改存档版本。

### 23.4 官渡装配口径（数值为提案，随实现评审）

- 装配层（`battle-adapter`）按粮营存活数注波：**0 破 → 两轮；1 破 → 一轮；2 破 → 无**
  （且保留现行「全破摘 `skill-e0590-shield`」不变）。`camps` 旗标已有，闸门点与现摘盾同处。
- 提案波次（待数值评审）：第一轮 `atTick ≈ 900`、第二轮 `atTick ≈ 1800`；
  每轮官渡护卫敌兵 2 名（e0601/e0602 系，数值由内容线按 Boss 战预算核定）。
- 战前提示（官渡粮营预览）补一句「粮营未全破时袁绍将获援军」，与 grid §16 预览口径合并。

### 23.5 影响哪些线

| 线 | 改动 |
|---|---|
| contract/battle.ts | `BattleInit.reinforcements`、`BattleReinforcementSpec`、事件类型 `reinforce`（集成方维护） |
| domain/battle 引擎 | 入场排程、单位 runtime 初始化、胜负判定排除未入场、unitStats 追加顺序、事件进校验和 |
| domain/battle-adapter | 官渡按粮营数注波（数值提案实现） |
| ui/BattleView | `reinforce` 事件表现：新单位立绘+血条入场、提示 toast（表现不参与结算） |
| 测试 | 引擎：入场时点/上限丢弃/速杀免援军/unitStats 顺序/校验和进位；官渡集成：0/1/2 破三态 |
| 存档/结算/塔 | 零改动 |

### 23.6 必测清单（实现时逐条落）

1. 不配置 `reinforcements` 时，既有基线样本校验和逐位不变（opt-in 铁律）。
2. `atTick` 到点入场先于当轮行动；援军当 tick 不行动、次间隔行动。
3. 侧达 12 上限时按顺序静默丢弃，不产生事件。
4. 下一波 `atTick` 前战斗已结束 → 该波不出现、无事件。
5. `unitStats` = start 名单 + 援军按入场顺序追加。
6. `reinforce` 事件进校验和：同一战斗含/不含该事件校验和不同；同 BattleInit 重放校验和一致。
7. 官渡 0/1/2 破三态：两轮/一轮/无援军；2 破同时摘盾。
8. downed 模式下援军倒地占位、可复活、结算 `downedAtEnd` 含援军。
