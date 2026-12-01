# 战斗轨交付报告（sg-4a-battle-mech · 第四批 4.0 垂直切片）

> 执行者：原定 Claude 战斗轨被抽走，由 WorkBuddy 接手（用户 2026-12-01 指示「现在只有你一个干活儿了」）。
> 工作树 `E:\youxiworkspace\game-sg-4a`，分支 `sg-4a-battle-mech`，起点 `1b7a24e`。
> 只提交到本地，未推送、未合并、未改写历史。集成由本报告 §5 的步骤在集成分支执行。

## 1. 做了什么

五项按任务书顺序交付，每项一次提交。

| 任务 | 提交 | 内容 |
|---|---|---|
| sg4a-0 契约先行 | `f95425f` | `contract/battle.ts` 新增：`BattleSummary.downedCounts / downedAtEnd / unitStats`、`BattleUnitSummary`、`BattleSkillRule` / `BattleAttackPreference` / `BattleTactics`、`BattleInit.baseActionIntervalTicks / lethalRule / manualQueue`、`BattleUnitView` 四个新读数、`downed` / `revive` 事件、`queued` rejection。契约第 14 节补定义与示例 |
| sg4a-1 重伤与可解释摘要 | `13f803a` | 重伤态（倒地/50% 闪避/不行动/可被治疗/30% 复活/击倒计数）、`downed` 与 `revive` 事件、先判胜后结算、全队重伤判负、摘要写入战果统计与重伤名单、`BattleDamageEventData.dodged`、`BattleUnitView.downed` |
| sg4a-2 力速比与间隔基准 | `b1267a4` | 间隔只由速度决定（`floor(基准 × 100 / 速度)`，下限 1），基准间隔可由 `BattleInit` 注入，`view` 出 `attackIntervalTicks` / `attacksPerSecondPermille` / `powerSpeedRatioPermille` |
| sg4a-4 最小战术规则 | `8a20864` | 技能始终/关闭、治疗阈值与只治疗不攻击、攻击目标偏好、手动大招排队（不重置读条）、统一判定顺序（排队大招 → 打断蓄力 → 阈值治疗 → 始终释放 → 普攻） |
| sg4a-3 异常与抗性 | `edf521b` | `ailment` 效果类型（流血/中毒/灼烧/瘟疫）、`BattleResist` 两层作用（触发率 + 效果强度）、瘟疫只压治疗、重伤期间持续伤害暂停、异常计数进摘要 |
| sg4a-5 本报告 | 本文件 | — |

### 1.1 向后兼容的硬约束（本批最重要的一条设计决定）

所有新能力都是**可选字段**，缺省时引擎行为与 sg4a 之前逐位一致。三个开关：

| 开关 | 缺省 | 打开后的变化 |
|---|---|---|
| `BattleInit.lethalRule` | `'death'` | `'downed'` 启用重伤态 |
| `BattleInit.manualQueue` | `false` | `true` 手动技改为排队语义 |
| `BattleUnitSpec.tactics` | 不填 | 填了才走新的战术判定顺序（不填仍按 priority 选自动技） |

这样做的收益是可验证的：`lab/fixtures/sgcity/battle/` 的三份基线样本校验和**一个都没变**，历史对局回放也不受影响。代价是领域层必须显式打开三个开关，见 §4.1。

## 2. 门禁原文

```
> check:parse
[check-ts-parse] 59 个文件，0 条解析诊断
依赖方向门禁通过：59 个文件，0 违规
类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）
 Test Files  25 passed (25)
      Tests  175 passed (175)
   Duration  1.92s
```

基线为 21 文件 / 140 用例；本批新增 4 个测试文件 / 35 条用例：

| 文件 | 用例 | 覆盖 |
|---|---|---|
| `sg-battle-downed.test.ts` | 10 | 重伤不行动、闪避率区间、30% 复活边界、击倒累加与不重复累计、全队重伤判负、同时倒地先判胜、战果统计、death 模式摘要形状 |
| `sg-battle-speed.test.ts` | 7 | 速度加倍间隔减半、间隔恒为正整数（spd 1~2000）、基准间隔注入、力量与间隔无关、三读数自洽、同刻排序稳定、分段推进一致 |
| `sg-battle-tactics.test.ts` | 11 | 关闭技能永不释放、治疗阈值边界、只治疗不攻击、目标偏好、规则改变结果、同种子一致、排队不立刻释放、不重置读条、重复排队被拒、非排队模式旧语义、分段推进一致 |
| `sg-battle-ailment.test.ts` | 7 | 抗性 0 必中 / 1000 必不中、抗性单调、四种异常、到期停跳、瘟疫只压治疗、重伤暂停跳伤、异常计数 |

### 2.1 数值测试有没有变红

没有。三条哨兵与两张测量表的输出与改动前逐字一致——因为切片特性全部 opt-in，既有配置表里没有 `lethalRule` / `tactics` / `ailment`，走的是旧路径。

**这意味着本批没有替内容线做数值判断**：真正的节奏变化（重伤让战斗变长、基准间隔调整、排队大招改变出手分布）会在领域层打开开关之后才出现，所以 sg4c-8 的重标定必须在本分支合入、且领域层接好三个开关之后再跑。

## 3. 未决项

| # | 未决项 | owner | 说明 |
|---|---|---|---|
| 1 | 领域层未打开三个开关 | 内容线（本批同人，已在 §4.1 给出接法） | 不打开 `lethalRule` / `manualQueue` / `tactics`，切片实际玩的仍是旧行为。这是刻意留的接缝，不是遗漏 |
| 2 | 敌我双方都只剩重伤单位时的残局 | 战斗线 | 目前「无人能行动」直接判胜负，所以不会拖到 maxTicks。但若将来引入「无法造成伤害的僵局」（例如双方全挂 1000 抗性），会走 timeout。切片配置不会出现 |
| 3 | 重伤闪避对 dot / 延迟伤害是否生效 | 战斗线 | 目前只对直接伤害掷闪避（`dealDamage` 入口统一处理），dot 与延迟伤害也走同一入口所以同样会掷。若认为「倒地不该闪避毒伤」，需要一条规则；本批按「统一走入口」处理并写进契约第 14.2 节 |
| 4 | 瘟疫与复活阈值的耦合 | 内容线 | 瘟疫先削减治疗量，再判 30% 复活线。所以被瘟疫压制的单位更难救起来——这是有意的，但意味着「草药恢复」的数值要按最坏情况估 |
| 5 | 战术面板的「偶尔释放」 | 第五批 | 切片按计划只做始终/关闭。`BattleSkillRule.mode` 只留两个值，扩展时新增取值即可，不需要改结构 |
| 6 | 战中长按改面板 | 第五批 | 规则只在开战时读入。战中修改需要新的 `BattleSession` 方法，本批不做 |
| 7 | Boss 挂异常 | 4.2 与第五批 | 结算与测试已就绪，切片里张角只用蓄力 |
| 8 | 异常抗性对「触发率」的样本量 | 战斗线 | 抗性单调性用 5 档 × 300 tick 验证，不是统计检验。若要给出「R=300 时实际触发率」的置信区间，需要专门的蒙特卡洛脚本，本批未做 |

## 4. 给两条线的须知

### 4.1 内容线（sg-4c-grid）：三个开关怎么接

在 `domain/battle-adapter.ts` 里（该文件属内容线，本轨未改动）：

```ts
return {
    seed: hash32(`${expedition.seed}:${node.id}:${expedition.attempt}`),
    tickRate: config.balance.tickRate,
    maxTicks: config.balance.battleMaxTicks,
    baseActionIntervalTicks: config.balance.baseActionIntervalTicks, // 缺省 30，改节奏不动引擎
    lethalRule: 'downed',      // 打开重伤：这是「永远不死、回城养伤」的地基
    manualQueue: true,         // 手动技改为排队
    allies,                    // 每个 ally 带上 tactics（HeroState.tactics 落档值）
    enemies,
};
```

战后重伤层数：

- 读 `summary.downedAtEnd` 得到「结束时仍重伤」的 uid 名单；
- 读 `summary.downedCounts[uid]` 得到该 uid 本场被击倒次数，封顶 3 写成 `HeroState.injured`；
- **不要**用 `allyAlive` 判「全员重伤」——重伤单位在 `alive` 口径下仍算存活。用 `downedAtEnd.length === 上阵人数`。

术语对齐（重要）：契约里「重伤」是战斗内状态，「击倒次数」是本场归零次数，领域层的 `injured = 1~3` 就是 `downedCounts` 封顶后的值。同一个数，两个层的叫法不同，报告与存档字段统一用 `injured`。

### 4.2 客户端线：页面怎么读

- **倒地不是死亡**：`downed` 事件播倒地（躺下、灰化、仍可点选），`death` 只会在敌方真阵亡时出现（切片里我方永远不会真阵亡）；
- `view().units[].downed` 为真时，血条显示见底但仍可点选治疗；
- 战术面板的规则类型就是 `BattleSkillRule`（mode / healThresholdPermille / healOnly）与 `BattleAttackPreference`，不需要另定一套；
- 手动技按钮文案改「排入大招」，点击后读 `view().units[].queuedSkillId` 显示已排队态，再用 `reason: 'queued'` 提示「已排入」；
- 力速比、行动间隔、每秒出手次数三个数直接读 `view()`，**UI 不得另算**（计划 §3.4 的硬要求）。`attacksPerSecondPermille` 已经按 `tickRate` 折算；
- 战后页：`summary.unitStats[]` 直接给每人一行（行动次数/伤害/治疗/承伤/被击倒/异常命中与被抵抗）；`lastDownedBy` 给出「主要致死来源」；
- 受击闪避：`damage` 事件带 `dodged: true` 时表示闪掉了（amount 为 0），要播「闪避」而不是「无损命中」。

## 5. 集成步骤（给集成方）

```bash
cd E:\youxiworkspace\game-sg     # 集成分支 standalone-wechat-sgcity
git merge sg-4a-battle-mech      # 战斗语义先合（计划 §4.0 的第一次中途集成）
cd app && npm run check
```

合入后必须复跑一次门禁：领域层的 `sg-integration-*` 与 `sg-data-*` 会在这个工作树里运行，战斗轨分支上没有它们，所以本轨无法提前验证「战斗语义 + 领域层」的组合。若出现红，按 §3 的未决项 1 先确认三个开关是否被误开。

## 6. git log

```
edf521b feat(sg4a-3): 异常与抗性结算——四种异常/两层抗性公式/瘟疫压治疗/重伤暂停跳伤
8a20864 feat(sg4a-4): 最小战术规则与手动排队——始终/关闭/治疗阈值/目标偏好/排队不重置读条/统一判定顺序
b1267a4 feat(sg4a-2): 力速比与行动间隔基准——间隔只由速度决定/基准间隔可注入/view 三个读数
13f803a feat(sg4a-1): 重伤态与可解释摘要——倒地/闪避/复活/击倒计数/先判胜后结算/单位战果统计
f95425f feat(sg4a-0): 契约先行——摘要战果/战术规则/重伤模式/出手间隔基准/排队语义，全为可选字段
```
