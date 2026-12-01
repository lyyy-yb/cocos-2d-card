# 《三国模拟城池》战斗线交付报告（sg-1a-battle）

> 分支：sg-1a-battle　工作树：E:\youxiworkspace\game-sg-1a　基线：standalone-wechat-sgcity @ 552394e
> 任务：sg1a-1 战斗契约 · sg1a-2 战斗核心 · sg1a-3 存档引擎 · sg1a-4 报告
> 日期：2026-12-01

## 1. 做了什么

### 1.1 sg1a-1 战斗契约

- 新写 doc/contracts/sgcity-battle.md（13 节）：数值口径、目标规则、技能与效果联合、Boss 机制、能量规则、tick 内全序、回合口径、事件 data、校验和、引擎常量、出表须知、播放须知、变更记录。
- 定稿 app/assets/scripts/standalone/contract/battle.ts 的内部结构：
  - BattleEffectSpec 从占位 { type: string } 改成 14 种效果的可辨识联合（damage、aoeDamage、multiHit、heal、hot、shield、defDown、buff、dot、energyRefund、interruptCharge、delayDamage、dispel、reflect）；
  - BattleSkillSpec 增加 auto、target、intervalTicks、autoEnergyThreshold、priority、phase、phaseTable、charge 八个字段；
  - 新增 BattleTargetRule、BattleCondition、BattleChargeSpec、BattlePhaseSpec、BattleStackMode；
  - BattleEvent.data 的类型从 unknown 收窄为 BattleEventData 联合（15 种事件的 data 结构）。
- 没有动的对外形状：BattleEngine、BattleSession、BattleInit、BattleUnitSpec、BattleStats、BattleSummary、BattleView、BattleUnitView、BattleCommand、TimedCommand、CommandResult，以及 BattleEventType（15 个取值）与 CommandRejection（9 个取值）两个冻结枚举。

### 1.2 sg1a-2 战斗核心

- 新建 app/assets/scripts/standalone/domain/battle/ 共 8 个文件：
  - constants.ts（引擎常量）、rng.ts（xorshift32 确定性随机）、checksum.ts（FNV-1a 32 位校验和）、
  - state.ts（运行时状态与初始化）、target.ts（目标解析）、effects.ts（14 种效果的结算）、
  - engine.ts（tick 全序推进、会话、无头结算）、index.ts（导出 battleEngine）。
- 能力：固定步长（默认 30 tick/秒）、整数运算、种子化随机、自动普攻与职业线目标行为、能量与手动技、护盾、治疗、持续伤害与持续治疗、减防与增益、Boss 蓄力（可打断）、Boss 阶段切换、范围攻击与预警、延迟伤害、反弹、净化、完整事件日志、校验和。
- 不读表、不 import cc、没有模块级可变状态、不用 Math.random / Date / performance。
- 单测 4 个文件共 30 个用例，覆盖任务书要求的十条判据：确定性、分段推进一致、纯度、拒绝原因与状态不变、打断、边界、校验和敏感、无浮点、性能基线、手动不是假选择（三组阵容）。
- 基线样本 lab/fixtures/sgcity/battle/：三个可回归样本（case-01-duel、case-02-charge-interrupt、case-03-delay-burst）与性能基线 perf-baseline.json。

### 1.3 sg1a-3 存档引擎

- 新建 app/assets/scripts/standalone/save/ 共 3 个文件：schema.ts（SaveSchema 与信封）、store.ts（createSaveStore）、index.ts（导出面）。
- 机制：主档加备份两个槽；写入顺序是「校验 → 备份旧主档 → 写新主档」；任何一步失败都返回 false 且磁盘上至少有一份完整可用的存档；load 不抛异常，主档不可用回退备份并把 source 标成 backup；两槽都坏返回 unrecoverable，绝不用默认档覆盖；迁移逐版本执行，缺版即失败。
- 新写 doc/contracts/sgcity-save.md（9 节）：槽位与信封格式、写入顺序与失败语义、读取与恢复、迁移、错误语义表、给内容线与客户端线的须知。
- 单测 1 个文件 9 个用例，覆盖任务书要求的五条判据：掉电模拟、逐版迁移深相等、缺版迁移、存储超限、非法状态。

## 2. npm run check 的输出原文

~~~
> check
> npm run check:parse && npm run check:deps && npm run check:types && npm run test

> check:parse
> node tools/check-ts-parse.cjs

[check-ts-parse] 35 个文件，0 条解析诊断

> check:deps
> node tools/check-standalone-deps.cjs

依赖方向门禁通过：35 个文件，0 违规

> check:types
> node tools/check-standalone-types.cjs

类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）

> test
> vitest run

node.exe : (!) Your Vite config uses features that are unsupported by `configLoader: native`, which is planned to
become the default in a future major version of Vite:

  - ESM syntax in a file loaded as CommonJS (vitest.config.ts:1:1). Use a `.mjs` extension or set `"type": "module"` in
 the closest package.json
Set `VITE_CONFIG_NATIVE_IGNORE_WARNING=true` to suppress this warning.

 RUN  v5.1.2 E:/youxiworkspace/game-sg-1a/app

 Test Files  10 passed (10)
      Tests  50 passed (50)
   Start at  11:35:49
   Duration  1.08s (tests 42%, transform 29%, import 22%, worker 7%)
~~~

四项门禁全绿。输出里有一段 Vite 的 configLoader 警告，是 Node 与 Vite 版本组合的既有提示，与本次改动无关，退出码为 0。

## 3. 未决项

| # | 事项 | 现状 | owner |
|---|---|---|---|
| 1 | 战斗契约待评审 | doc/contracts/sgcity-battle.md 已定稿（v1.0 + 实现期修正），等集成方评审。任务书要求「评审意见出来后再改」，本线按要求先做完了 sg1a-2，实现期自行修正的四处都写进了契约第 13 节变更记录 | 集成方 |
| 2 | 集成分支已前进 | standalone-wechat-sgcity 比本分支多一个提交 5c7b045（sg1b-2 产物门禁）。它没有动 standalone/contract/ 与 app/tools/，与本分支无冲突面。按任务书「不推送、不合并」，本分支没有合并集成分支 | 集成方 |
| 3 | 新增脚本缺 .meta | domain/battle/ 与 save/ 下的新脚本没有 .meta：本线没有用 Creator 打开工程，不手写 .meta | 集成方（合并后在编辑器里生成） |
| 4 | 契约三处内部结构改动待确认 | BattleEffectSpec（改成可辨识联合）、BattleSkillSpec（加八个字段）、BattleEvent.data（unknown 收窄为联合）。都在契约允许定稿的范围内，BattleEventType 与 CommandRejection 两个冻结枚举未动。若认为 data 收窄要单独评审，请在评审里提出 | 集成方 |
| 5 | 门禁分组 | domain/battle 与 save 已落在现有 GROUPS 的 domain 与 save 分组内，门禁零违规，不需要改门禁脚本 | 无 |
| 6 | 性能基线是本机实测 | perf-baseline.json 的 4.5ms / 15ms 是本机实测值，换机器会变。判据是相对基线的 3 倍，不是绝对值 | 使用方知悉 |
| 7 | 能量常量写死在引擎 | ENERGY_ON_DEAL_DAMAGE=100、ENERGY_ON_TAKE_DAMAGE=60 等是引擎常量，不在配置表里。若内容线要按英雄调，需要在契约里加字段并走变更申请 | 内容线（如需要） |
| 8 | rounds 口径 | rounds = ceil(已执行 tick 数 / tickRate)，即战斗持续的逻辑秒数向上取整。Boss 挑战分按计划 §4.4 用「胜利回合数」，请内容线按这个口径算分 | 内容线 / 集成方确认 |
| 9 | 无头机器人全程跑未做 | 任务书 sg1a-2 只要求战斗线提供无头战斗基线。M2 的「从新档跑完切片全程」需要内容线的领域会话（sg1c-3）先落地，本线不越界 | 集成方 / 内容线 |

## 4. 给其他线的须知

### 4.1 出表须知（给内容线 WorkBuddy）

完整细则在 doc/contracts/sgcity-battle.md 第 3、10、11 节。这里是出表时最容易踩的几条。

**技能表（skill）一行对应一个 BattleSkillSpec**：

| 字段 | 类型 | 取值范围 |
|---|---|---|
| id | string | 单位内唯一 |
| name | string | 中文 |
| manual | boolean | true = 玩家手动释放并消耗能量 |
| energyCost | number | 千分比；手动技必填 |
| cooldownTicks | number | 单位 tick，不小于 0 |
| effects | 效果数组 | 14 种之一，type 判别 |
| auto | basicAttack / autoCast | 每个单位有且只能有一个 basicAttack |
| target | 目标规则 | 见下表 |
| intervalTicks | number | 行动间隔，缺省 30 |
| autoEnergyThreshold | number | 自动技能量门槛，缺省 0 |
| priority | number | 同 tick 就绪时的优先级，大者先放 |
| phase | number | 所属阶段，从 1 开始；只约束自动技 |
| phaseTable | 阶段表 | Boss 必填，index 从 1 连续 |
| charge | 蓄力配置 | 蓄力技必填，ticks 不小于 1 |

**属性口径**：hp 大于 0；atk 不小于 0；**def 是防御减免点，千分比，0~800**（100 = 减免 10%）；spd 不小于 1，基准值 100（行动间隔 = floor(intervalTicks * 100 / spd)）。

**目标规则以施法者为参照**：「敌方」指施法者的敌对阵营。所以我方单位的 frontEnemy 是敌方前排，Boss 的 frontEnemy 是我方前排，**Boss 打玩家全队用 allEnemies**，allAllies 对 Boss 来说指它自己那边。

| 规则 | 方向 | 用途 |
|---|---|---|
| currentTarget | 施法者的敌方 | 集火当前目标（猛将、谋士的普攻） |
| frontEnemy | 施法者的敌方 | 前排优先（护卫的普攻） |
| lowestHpEnemy | 施法者的敌方 | 残血优先（弓手、游侠的普攻） |
| backEnemy | 施法者的敌方 | 后排优先（黄忠的点杀） |
| randomEnemy | 施法者的敌方 | 随机（消耗引擎 RNG） |
| lowestHpAlly | 施法者的同阵营 | 最低生命队友（刘备的单体治疗） |
| allAllies | 施法者的同阵营 | 全队（张飞的护盾、刘备的群体治疗） |
| allEnemies | 施法者的敌方 | 敌方全体（Boss 的范围技） |
| self | 施法者 | 自身 |

**六职业线的自动行为**（普攻技能的 target）：护卫 frontEnemy、猛将 currentTarget、弓手 lowestHpEnemy、谋士 currentTarget、游侠 lowestHpEnemy、医者 currentTarget。

**14 种效果**（type 判别）：

| type | 作用 | 关键字段 |
|---|---|---|
| damage | 单体伤害 | power、flat、target、when |
| aoeDamage | 群体伤害 | power、flat、target、when |
| multiHit | 多段攻击 | power、flat、hits、target、when |
| heal | 单次治疗 | power、flat、target、when |
| hot | 持续治疗 | power、flat、durationTicks、intervalTicks、target、when |
| shield | 护盾 | power、flat、durationTicks、target、when |
| defDown | 减防 | value、durationTicks、stack、target、when |
| buff | 增益 | stat（atk / def）、value、durationTicks、stack、target、when |
| dot | 持续伤害 | power、flat、durationTicks、intervalTicks、stack、target、when |
| energyRefund | 能量返还 | value、target、onKillOnly、when |
| interruptCharge | 打断蓄力 | bossOnly、when |
| delayDamage | 延迟伤害 | power、flat、delayTicks、vsChargingBonus、target、when |
| dispel | 净化 | count、target、when |
| reflect | 反弹 | value、durationTicks、target、when |

**power 的基数**：除 shield 外都是施法者 atk 的千分比；shield 是受盾目标最大生命的千分比。flat 是绝对值附加。

**当条件 when**：always、casterHpBelow、casterHpAtLeast、targetHpBelow、targetHpAtLeast、targetIsCharging、targetIsBoss、selfIsTarget。条件不满足时效果静默跳过，不发事件。对 Boss 特化用 targetIsBoss 与 targetIsCharging 表达，不用另开效果。

**手动不是假选择的三条硬规则**（出表时逐条自查）：

1. autoEnergyThreshold ≥ 同英雄手动技的 energyCost；
2. 自动技强度低于同英雄手动技；
3. 每个英雄至少一个手动技，且与自动技在目标、时机或形态上至少有一项不同。

**Boss 出表**：phaseTable 至少两项（index 从 1 连续，hpPermille 是进入该阶段的生命千分比阈值）；Boss 技能用 phase 标阶段；范围技一律做成蓄力技（charge.ticks），预警靠 chargeStart。

**十二英雄的效果组合**（可直接照抄，数值另配）：张飞 shield(allAllies)；关羽 damage + interruptCharge；黄忠 damage(backEnemy)；刘备 heal(lowestHpAlly) + heal(allAllies)；赵云 multiHit + energyRefund(onKillOnly)；诸葛亮 aoeDamage(allEnemies) + defDown；夏侯惇 reflect + shield(self)；张辽 damage(when targetHpAtLeast 1000) + damage；曹操 buff(stat=atk, allAllies) + defDown；司马懿 delayDamage + vsChargingBonus；甘宁 damage + damage(when casterHpBelow 500)；大乔 dispel + hot(allAllies)。

**可用的调参参考**：lab/fixtures/sgcity/battle/ 三个样本带完整输入、指令时间线、期望 summary 与 checksum。改数值后重跑那两个单测就能看到差异；内容线调 Boss 强度时用它们做回归。

### 4.2 播放须知（给客户端线 Claude）

细则在 doc/contracts/sgcity-battle.md 第 6、8、12 节。

**建立会话与推进**：

- battleEngine.createSession(battleInit) 拿到会话；播放层持有它。
- 逻辑固定 30 tick/秒。每渲染帧调 advance(n)，n 取本帧经过的逻辑 tick 数（不足 1 先累计，攒够再推进）。引擎内部固定步长，帧率抖动不改变结果。
- advance 返回这段时间内产生的事件，已按 tick 升序。advance(0) 或负数按空推进处理，不改状态。战斗结束后 advance 返回空数组，summary 可读。
- session.tick 是**下一个要执行的 tick 序号**：战斗开始的 tick 是 0，第一次 advance(1) 执行 tick 0。

**事件顺序**：同一 tick 内的全序是「手动指令 → 蓄力推进 → 到期结算 → 行动阶段 → 状态过期 → 阶段检查 → 胜负」。播放层按事件流顺序播即可，不需要自己推断顺序。

**事件类型与要点**：

- start：开战，带 seed、tickRate、双方名单。
- attack：普攻动作（actor、target、skillId、skillName）。
- skill：技能释放（actor、skillId、skillName、manual）。
- damage：伤害结算（source、target、amount、shieldAbsorbed、hpAfter、overkill、kind、skillId）。kind 取 attack / skill / dot / reflect / delay。
- heal、shield：治疗与护盾，带 hpAfter / shieldAfter。
- state：状态施加与过期（state 取 defDown、atkUp、defUp、dot、hot、reflect、shield；action 取 apply / expire）。
- energy：能量变化（reason 取 deal / take / refund / cost）。
- death：单位阵亡，紧跟在造成它的 damage 之后，不用等 end。
- chargeStart：Boss 开始蓄力，**必须做成明确预警**（带 chargeTicks 与 releaseTick）。
- chargeInterrupt：蓄力被打断（actor 是打断方，target 是被打断的蓄力者）。
- chargeRelease：蓄力释放。
- phase：Boss 阶段切换（from、to、hpPermille）。
- rejected：指令被拒（uid、skillId、reason）。
- end：outcome、ticks、allyAlive、allyHpPermille、rounds。

**手动指令**：玩家点技能后调 session.command({ uid, skillId, targetUids })，返回 ok 或 reason。reason 直接对应 CommandRejection（over、unknown-unit、enemy-unit、unknown-skill、not-manual、dead、energy、cooldown、target），可直接映射成提示文案。被拒的指令会产生一条 rejected 事件，可用来抖按钮，但不要重复弹提示。战斗已结束（over 为真）时再下发指令，返回 reason = over 且不发事件。

**HUD**：view() 每帧读，units 里的 hp、maxHp、energy、alive、states 可直接绑。states 是状态标签数组，只做展示。

**硬约束**：表现层只读，不许改生命、伤害、掉落或胜负。奖励结算走领域层的 settlementKey，不要在播放层发奖。

**存档接线**：

- createSaveStore(backend, schema) 拿到 StatePersistence<GameState>，schema 由内容线提供（saveVersion、validate、migrate）。
- 启动时 load：source 为 backup 要提示「已从备份恢复」；带 migratedFrom 要提示存档已升级；reason 为 empty 开新档；reason 为 unrecoverable 要明确提示并引导，不能静默开新档。
- 每次结算后立即 save，切后台再 save 一次。save 返回 false 要记日志并提示玩家。
- 详细语义见 doc/contracts/sgcity-save.md。

## 5. git log --oneline standalone-wechat-sgcity..sg-1a-battle

~~~
b8f6fe7 feat(sg1a-3): 存档引擎——主档加备份、先备份后写主档、损坏回退与逐版本迁移
c7e1d12 feat(sg1a-2): 战斗核心固定步长推进——14 种效果、Boss 蓄力与阶段、确定性事件流与校验和
35df249 docs(sg1a-1): 战斗契约定稿——技能效果联合、Boss 机制、结算顺序与事件 data
~~~

本分支相对集成分支的改动面：standalone/contract/battle.ts（内部结构定稿）、standalone/domain/battle/（新建）、standalone/save/（新建）、app/tests/sg-battle-*.ts 与 app/tests/sg-save-*.ts（新建）、doc/contracts/sgcity-battle.md 与 sgcity-save.md（新建）、doc/reports/sg-1a-battle.md（本文件）、lab/fixtures/sgcity/battle/（新建）。没有改 app/tools、app/package.json、app/tsconfig、standalone/data、standalone/platform、standalone/ui、standalone/app、Boot.ts、serve/、protocol/、lab/runners。
