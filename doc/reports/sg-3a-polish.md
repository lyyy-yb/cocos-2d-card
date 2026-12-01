# 《三国模拟城池》战斗线第三批小任务报告（sg-3a-polish）

> 分支：sg-3a-polish　工作树：E:\youxiworkspace\game-sg-3a　基线：standalone-wechat-sgcity @ b9d179a
> 日期：2026-12-01

## 1. 做了什么

只有一项改动：`view()` 暴露手动技的剩余冷却。

- BattleUnitView 增加可选字段 `cooldowns?: Record<string, number>`：键是配置了冷却（cooldownTicks > 0）的手动技 id，值是剩余冷却 tick 数，0 表示已就绪。
- 只统计手动技（战斗页只显示手动技的冷却遮罩）；没有冷却的技能与自动技都不出现在表里。
- 字段可选，不读它的地方行为不变；引擎其余行为、事件流与校验和全部没动（基线样本原样通过）。
- 契约 doc/contracts/sgcity-battle.md 的 §8 追加了 view 结构说明、§12 追加了播放层读法、变更记录追加第 6 条。
- 回归测试 app/tests/sg-battle-view.test.ts，3 个用例：冷却中返回正数且随 tick 递减、就绪后归 0；只统计手动技；剩余冷却是整数。

## 2. npm run check 的输出原文

~~~
> check
> npm run check:parse && npm run check:deps && npm run check:types && npm run test

> check:parse
> node tools/check-ts-parse.cjs

[check-ts-parse] 59 个文件，0 条解析诊断

> check:deps
> node tools/check-standalone-deps.cjs

依赖方向门禁通过：59 个文件，0 违规

> check:types
> node tools/check-standalone-types.cjs

类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）

> test
> vitest run

 RUN  v5.1.2 E:/youxiworkspace/game-sg-3a/app

 Test Files  21 passed (21)
      Tests  137 passed (137)
   Start at  15:43:29
   Duration  2.17s (transform 66%, tests 22%, import 10%, worker 2%)
~~~

四项全绿。集成分支上的三条数值哨兵已经是普通测试，全部通过；我没有动它们。

## 3. 未决项

| # | 事项 | 现状 | owner |
|---|---|---|---|
| 1 | 工作树原本不存在 | 任务书写「已从集成分支切好」，但 E:\youxiworkspace\game-sg-3a 与分支 sg-3a-polish 都不存在。我按任务书的意图用 `git worktree add -b sg-3a-polish standalone-wechat-sgcity` 建在 b9d179a 上 | 集成方确认 |
| 2 | 依赖是拷的，不是 npm ci | 新工作树里没有 node_modules，我从集成工作树 game-sg 拷了一份（同机同平台，vitest 可用）。要严格按流程的话跑一次 `npm ci` 即可 | 无 |
| 3 | sg2 集成报告 §6 的默认路线是「客户端自行倒计时，不改契约」 | 第三批任务书把 sg3a-1 派给了战斗线，所以我按任务书加了字段。客户端 sg3b-1 那条「等 sg3a-1 的字段落地后可切换到引擎数据」现在可以切了 | 客户端线 / 集成方 |

没有别的未决项：本任务没有触及数值、事件语义或存档。

## 4. 给客户端线的字段说明

```ts
interface BattleUnitView {
    ...
    /**
     * 手动技的剩余冷却 tick。键是技能 id，值是剩余 tick（0 = 已就绪）。
     * 只列配置了冷却（cooldownTicks > 0）的手动技；没有冷却的技能与自动技不出现。
     */
    cooldowns?: Record<string, number>;
}
```

- 读法：`view().units[i].cooldowns?.[skillId]`，拿到的就是还剩几 tick。值大于 0 就画遮罩，等于 0 或取不到就不画。
- 键就是技能 id，和技能表里的 id 一致；只有配置了冷却的手动技会出现，**自动技与没配冷却的技能不出现**，页面可以只遍历这张表画遮罩。
- 冷却结束的那个 tick 值会变成 0（条目保留）。冷却遮罩画到 0 就收掉。
- 剩余是整数 tick，逻辑 30 tick/秒，遮罩按 `剩余 / 技能冷却 tick` 做比例即可。
- 字段是可选的：不读它的地方完全不受影响。
- 引擎事件流没变，战报与校验和不受影响。

## 5. git log --oneline standalone-wechat-sgcity..sg-3a-polish

~~~
ec2e99e feat(sg3a-1): view 暴露手动技剩余冷却，供战斗页画冷却遮罩
~~~

改动面：app/assets/scripts/standalone/contract/battle.ts（BattleUnitView 加一个可选字段）、app/assets/scripts/standalone/domain/battle/engine.ts（buildView 填冷却表）、app/tests/sg-battle-view.test.ts（新建，3 个用例）、doc/contracts/sgcity-battle.md（§8、§12 与变更记录各一行）。其他文件一律没动。
