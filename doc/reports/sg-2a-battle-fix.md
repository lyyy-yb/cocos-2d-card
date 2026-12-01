# 《三国模拟城池》战斗线第二批修复报告（sg-2a-battle-fix）

> 分支：sg-2a-battle-fix　工作树：E:\youxiworkspace\game-sg-2a　基线：standalone-wechat-sgcity @ 98ca691
> 任务：sg2a-1 重要修复 · sg2a-2 次要修复 · sg2a-3 单位级能量参数 · sg2a-4 报告
> 日期：2026-12-01

## 1. 做了什么

三个提交，逐条对应集成评审 sg1b-6 §5 的清单 A1~A15 与第二批的 sg2a-3。

### 1.1 提交 028c91f `fix(sg2a-1)`：重要修复 A1~A6

| # | 问题 | 改法 | 回归测试 |
|---|---|---|---|
| A1 | dot 的 stack 模式只叠加展示用的 value，真正结算的每跳伤害不涨 | 叠加时同时累加 perTick | 【A1】dot 的 stack 模式叠加的是每跳伤害，不只是展示用的 value |
| A2 | 普攻的伤害事件 kind 是 skill，attack 从未出现 | 效果结算新增 kind 入参，普攻走 attack、技能走 skill | 【A2】普攻的伤害事件 kind 是 attack，技能才是 skill |
| A3 | 护盾被打空后过期时间没清，之后上盾沿用旧盾的到期时间 | 盾归零即清过期时间 | 【A3】护盾被打空后清空过期时间，之后再上盾按新盾自己的时长过期 |
| A4 | 手动蓄力技公告的 releaseTick 比实际释放晚 1 tick | 蓄力记录开始 tick，同 tick 不递减 | 【A4】手动蓄力技公告的 releaseTick 与实际释放 tick 一致 |
| A5 | 反弹对致死一击不生效（killUnit 先清了状态） | 反弹状态在伤害前抓出，结算顺序改为伤害→死亡→反弹 | 【A5】致死一击同样触发反弹 |
| A6 | 打断后同一 tick 就能重新蓄力，打断买不到停顿 | 打断后该蓄力技至少再冷却 30 tick（CHARGE_RETRY_LOCK） | 【A6】打断后蓄力技至少再冷却 30 tick，同一 tick 不能重新蓄力 |

### 1.2 提交 7d44263 `fix(sg2a-2)`：次要项 A7~A15

| # | 问题 | 改法 | 回归测试 |
|---|---|---|---|
| A7 | death 不紧跟 damage；濒死单位还从致死一击拿能量 | 事件顺序改为 damage → death → energy，被打死的一方不再拿受击能量 | 【A7】death 紧跟在 damage 后面，被打死的一方不再从这一击拿受击能量 |
| A8 | 指令 targetUids 有重复时单体效果按重复次数结算 | 目标集合去重 | 【A8】指令里的 targetUids 有重复时只结算一次 |
| A9 | 胜负已定后指令仍可能被接受 | 指令入口按存活数再判一次胜负 | 【A9】战斗已分出胜负后指令被拒，战斗状态不变 |
| A10 | damage.amount 含溢出，与注释「实际扣掉的生命」不符 | **改注释不改行为**：amount 是伤害总量（含溢出），overkill 是其中超出剩余生命的部分 | 【A10】damage.amount 是伤害总量，overkill 是其中超出剩余生命的部分 |
| A11 | 能量常量代码 100/60、契约写 60/40 | 取代码实际值 100/60，契约 §5 与 §10 同步改 | 【A11】能量常量与契约一致：造成伤害 +100，承受命中 +60 |
| A12 | session.summary 返回内部对象 | 返回副本 | 【A12】session.summary 返回副本，外部改动不污染会话 |
| A13 | start 事件回显浮点的 seed 与 tickRate | 开战时归一到整数 | 【A13】start 事件回显的 seed 与 tickRate 都是整数 |
| A14 | 被拒的指令进事件流并计入校验和 | rejected 只作界面反馈，不计入校验和（引擎与 computeChecksum 一致） | 【A14】被拒绝的指令不进校验和：交互会话与无指令结算同一校验和 |
| A15 | dot 不算敌方向效果，可指定自己人；攻击者被反弹打死后多段攻击仍继续 | dot 归入敌方向效果；多段循环检查施法者存活 | 【A15】dot 不能指定到自己人；施法者被反弹打死后多段攻击不再继续 |

### 1.3 提交 4c5f44e `feat(sg2a-3)`：单位级能量参数

BattleUnitSpec 增加两个可选字段，引擎照读：

- `startEnergy`：开场能量，千分比，缺省 0。
- `energyGainPermille`：该单位获得能量的倍率，千分比，缺省 1000（1000 = 不变）。作用于该单位获得的一切能量（打人、挨打、energyRefund 返还），不作用于能量消耗。

缺省时行为与此前完全一致：lab/fixtures/sgcity/battle/ 三个基线样本的校验和没有变，基线回归测试原样通过。

## 2. npm run check 的输出原文

~~~
> check
> npm run check:parse && npm run check:deps && npm run check:types && npm run test

> check:parse
> node tools/check-ts-parse.cjs

[check-ts-parse] 48 个文件，0 条解析诊断

> check:deps
> node tools/check-standalone-deps.cjs

依赖方向门禁通过：48 个文件，0 违规

> check:types
> node tools/check-standalone-types.cjs

类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）

> test
> vitest run

 RUN  v5.1.2 E:/youxiworkspace/game-sg-2a/app

 Test Files  17 passed (17)
      Tests  113 passed | 3 expected fail (116)
   Start at  13:28:40
   Duration  1.49s (tests 42%, transform 54%, import 18%, worker 3%)
~~~

四项门禁全绿，退出码 0。输出里那段 Vite 的 configLoader 警告是 Node 与 Vite 版本组合的既有提示，与本次改动无关。

测试总数说明：116 个用例里 113 个通过，3 个是集成方加的 `it.fails` 哨兵（数值未达标时它们应该失败，所以整体仍然是绿的）。本线新增 18 个带编号的回归测试，集中在 app/tests/sg-battle-fix.test.ts。

## 3. 未决项

| # | 事项 | 现状 | owner |
|---|---|---|---|
| 1 | A9 的原始复现步骤 | 我按「胜负已定后指令一律被拒」实现：指令入口除了看 over，还按双方存活数再判一次。但 over 在每个 tick 末尾就会置位，我没能复现评审里说的那个窗口。如果评审方手里有具体步骤，请给我，我照着补 | 集成方 |
| 2 | A10 我选了改注释不改行为 | 理由：客户端还没写伤害飘字，改行为会连带改基线校验和；而「这一击打出了多少」更符合飘字需求，overkill 单独留给表现层做击杀特效。若内容线或客户端想改成「实际扣血」，我改行为并重算基线 | 内容线 / 客户端线 |
| 3 | lab/fixtures/sgcity/battle/ 三个基线样本被我重新生成了 | 严格说 lab/ 不在第二批提示词的「只允许改动」清单里，但它是第一批战斗线自己的目录、且第二批提示词点名要用它做回归。A2 与 A7 改了事件语义，样本不重算门禁就是红的，所以每次改事件语义我都会重算并在提交里写明 | 集成方确认 |
| 4 | 集成分支已前进一个提交 | standalone-wechat-sgcity 现在是 c551cbd（数值目标按用户拍板定稿），比本分支多一个提交，只动了 docs/任务书.md，与本线文件零重叠。按提示词「不合并」，本分支没有合并集成分支 | 集成方 |
| 5 | 能量常量定为 100 / 60 | 取代码实际值，契约 §5 与 §10 已同步。理由：更高的获取速度让手动技在短战斗里就能用出来，而单位级倍率（sg2a-3）给了内容线更细的旋钮 | 内容线知悉 |
| 6 | A6 的 30 tick 停顿值 | 我定的初值。内容线觉得短就说一声，常量在 domain/battle/constants.ts，改一行即可 | 内容线 |
| 7 | 三条哨兵仍未成立 | 集成方加的三条 it.fails 哨兵（初始阵容全自动打不过首图 Boss 等）在我这批修复后仍然是「应该失败」的状态。数值是内容线的事，我没为了让它们变绿去改引擎行为 | 内容线 |
| 8 | 性能基线未重测 | perf-baseline.json 还是第一批的实测值（4.5ms / 15ms）。本批改动没有改变事件量级，性能门禁（不超过基线 3 倍）仍通过，所以没有改它 | 无 |

## 4. 给其他线的须知

### 4.1 给内容线（WorkBuddy）

**新字段怎么用**（sg2a-3 的主要目的就是给数值调整留旋钮）：

| 字段 | 单位 | 缺省 | 用途 |
|---|---|---|---|
| startEnergy | 千分比 | 0 | 开场能量。手动技在第一场小战斗里就能用，不必先攒 |
| energyGainPermille | 千分比 | 1000 | 该单位获得能量的倍率。1000 = 不变，2000 = 两倍，500 = 一半 |

- 两者都在英雄表（hero）一行里，缺省不填就是旧行为。
- energyGainPermille 作用于**获得能量的一方**：倍率配在张飞身上，张飞打人挨打攒得快；对面的敌人不受影响。
- energyRefund 的返还也吃这个倍率；能量消耗不吃。

这一批改了几条会影响出表的规则：

- **dot 是敌方向效果**：手动 dot 不能指定自己人（会被拒，reason = target）。
- **dot / hot 的 stack 模式叠加的是每跳伤害**，两条 dot 叠在同一个目标上，每一跳伤害翻倍。出表时 stack: stack 要当成「再叠一层」来算强度。
- **护盾被打空就失效**，之后的上盾按新盾自己的时长算，不要按旧盾的到期时间理解。
- **打断后 Boss 的蓄力技至少再冷却 30 tick**：打断买得到停顿，首图 Boss 的打断教学成立。
- **反弹按伤害总量计算，不按剩余生命截断**：致死一击也能反弹出可观的伤害，夏侯惇的定位成立。
- **能量常量是 100 / 60**（打人 / 挨打），不是 60 / 40。
- **多段攻击在施法者死亡后停止**：手上有反弹的单位不会再被连段打死的人反打全套。

数值目标（任务书第二批，用户已按建议值拍板为定稿）里的「能量（startEnergy、energyGainPermille）」这一条现在有了引擎支持，可以直接用。

### 4.2 给客户端线（Claude）

这一批改了 7 处播放层能看见的语义：

| # | 变化 | 播放层要怎么做 |
|---|---|---|
| A2 | 普攻的 damage.kind 现在是 attack，技能才是 skill | 普攻音效/挥击动画按 kind === attack 触发。之前这个分支永远不成立，普攻音效不会响 |
| A7 | death 紧跟在 damage 后面，不再被能量事件隔开 | 死亡表现可以在 death 事件立刻播，不用等 end |
| A10 | damage.amount 是伤害总量（含溢出），overkill 是其中超出剩余生命的部分 | 飘字用 amount；overkill > 0 时可以加成击杀特效 |
| A14 | rejected 事件仍在事件流里（界面可以抖按钮），但不计入校验和 | 不要再拿校验和比对两次交互会话的完整事件流 |
| A12 | session.summary 返回副本 | 改动拿到的 summary 不会污染会话，但每次读都是新对象，别用引用相等做判断 |
| A13 | start 事件回显的 seed 与 tickRate 都是整数 | 界面回显这两个值不用再取整 |
| A4 / A6 | chargeStart 公告的 releaseTick 就是实际释放那一 tick；打断后蓄力技至少再冷却 30 tick | 蓄力条的倒计时可以直接用 releaseTick 算，不用自己减一 |

另外两条不变但要知道的：能量常量 100 / 60；目标规则仍然以施法者为参照（Boss 打玩家全队用 allEnemies）。

## 5. git log --oneline standalone-wechat-sgcity..sg-2a-battle-fix

~~~
4c5f44e feat(sg2a-3): 单位级能量参数——startEnergy 与 energyGainPermille，为数值调整铺路
7d44263 fix(sg2a-2): 战斗线次要项 A7-A15——事件顺序、目标去重、胜负判定、rejected 不进校验和、dot 阵营与多段打断
028c91f fix(sg2a-1): 战斗线重要修复 A1-A6——每跳伤害叠加、普攻 kind、护盾过期、蓄力 tick 一致、致死反弹、打断停顿
~~~

本分支相对集成分支的改动面：standalone/contract/battle.ts（BattleUnitSpec 两个新字段、damage.amount 注释）、standalone/domain/battle/（checksum、constants、effects、engine、state 五个文件）、app/tests/sg-battle-fix.test.ts（新建，18 个用例）、doc/contracts/sgcity-battle.md（正文更新 + 变更记录追加三行）、doc/reports/sg-2a-battle-fix.md（本文件）、lab/fixtures/sgcity/battle/ 三个基线样本重算。

没有改 app/tools、app/package.json、app/tsconfig、standalone/save、standalone/data、standalone/platform、standalone/ui、standalone/app、contract 的其他文件、Boot.ts、serve/、protocol/、lab/runners、tests/sg-integration-*.test.ts、tests/sg-testkit.ts。存档引擎本批没有需要修的项。
