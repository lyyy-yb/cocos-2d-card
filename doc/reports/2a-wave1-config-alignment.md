# 2a 波 1 配置读取器对齐内容线权威表

- 日期：2026-11-29
- 分支：`integration/wave1`（worktree `E:\youxiworkspace\game`，未提交，等验收）
- 执行者：Claude（服务端 Java）
- 裁决：两线并行开发的契约撞车，**以内容线权威表（`shared-config/*.json`）为准，服务端读取器（`serve/game-server/src/main/java/com/game/wave1/**`）适配**
- 状态：**已对齐，五个玩法测试类全绿（40 条），全量测试只剩已知例外 `secondWallNeedsMagic`**；`AcceptanceTest` 的 403 首战过墙是上游重导表后已有的偏移，对照实验见 §7.3

---

## 一、结论

撞车的根因只有一处：服务端 provisional 读取器认的是 `modes[] / floors[]+pattern / bosses[] / achievements[] / tasks[] / days[]` 六种自定义容器，内容线落盘的是清一色的 `rows[]` + `dropId`。权威表合入工作树后，`AchievementService` 构造器直接炸（"achievement.json 里一条成就都没有"），整个 Spring 上下文起不来，**全量 176 条测试 168 条报错**（基线日志 `/tmp/wave1-baseline.log`）。

这次把六个读取器全部改成权威 schema，奖励统一走 `dropId → SharedConfig.dropItems`，modeId 改成内容线冻结值，世界 Boss 的显式 hp/atk/def 真正落到了引擎单位上。没有改 `shared-config/**`、`app/**`、`lab/**`。

---

## 二、改动清单（文件 × 字段）

### 2.1 共用骨架

| 文件 | 改动 |
| --- | --- |
| `wave1/Wave1Mode.java` | 常量改成内容线冻结口径：`DUNGEON_EXP=11 / DUNGEON_COIN=12 / DUNGEON_EQUIP=13 / TOWER=21 / WORLD_BOSS=31`（原 2/3/4/5/6）；`DUNGEON_GOLD` 改名 `DUNGEON_COIN`（权威表 `type=COIN`）；新增 `isDungeon(modeId)`；注释写明"为什么这次可以改写 id"（未上线，旧 id 只在开发库测试战报里） |
| `wave1/Wave1Config.java` | 只改注释与文件名口径：`read(name, type)` 的 `name` 以内容线文件名为准（`world-boss`、`daily-task` 连字符），类路径兜底文件用同一个名字，两层文件名不可能再对不上。读取逻辑不变 |
| `wave1/Wave1Progress.java`（**新增**） | cond → 进度的唯一映射：校验 cond 是否在支持集里；`SIGNIN` 问 `SigninService.signedToday`；其余全部委托 `TaskService.progress(playerId, cond, target)`（与主线任务逐字节同一条 SQL）。成就与每日任务都从这一个口子取进度 |
| `biz/TaskService.java`（边界外，见 §九） | 原 `progress(playerId, TaskDef)` 改为委托新的 **public** `progress(playerId, cond, target)`；行为不变。另给 `CLEAR_STAGE` 补了 `target=0` 分支（任意关卡累计通关次数），见 §三 |
| `biz/LineupService.java`（边界外，见 §九） | `enemySide`：敌方落在 `camp=ANY` 的 role 行上时按 `DEMON` 计（内容线把君主模板行 90001~90003 当"神魔卡"配进了塔 91~100 层 / 装备副本三档 / 全部 Boss，`ANY` 进阵营加成会直接抛异常）。主线 stage.json 没用到 ANY 行，对主线零影响 |
| `biz/BattleService.java`（`challengeWave1` 敌方构造） | 新增 `Wave1Enemy(slot, roleId, level, hp, atk, def)` 记录，`Wave1BattleRequest.enemies` 由 `List<StageDef.Monster>` 改为 `List<Wave1Enemy>`；新增 `applyEnemyOverrides`：敌方先走主线算法（含阵营加成）算完，再把权威表显式给的 hp/atk/def **盖在 `UnitDef` 上**（盖在阵营加成之前会被 DEMON 1 人档 +8% hp 乘成 1.296 亿，实测） |

### 2.2 日常副本 `dungeon.json`

| 文件 | 原（provisional） | 现（权威表） |
| --- | --- | --- |
| `dungeon/DungeonDef.java` | `DungeonDef(modes[])` → `Mode(modeId,key,name,dailyLimit,staminaCost,maxRounds,levels[])` → `Level(level,exp,rewards[],firstRewards[],enemies[])` | `DungeonDef(rows[])` → `Row(id,type,nameTerm,descTerm,unlockLevel,stamina,dailyCount,modeId,maxRounds,enemyPower,monsters[{slot,roleId,level}],dropId,firstDropId)`。`monsters` 直接映射 `StageDef.Monster`（字段同名） |
| `dungeon/DungeonService.java` | 按 `modes[]` 消费 | 读一次 `rows` 后按 `type` 分组成 `Mode(type, modeId, dailyCount, tiers)`；`level`（档位号）= 同 type 内按 id 升序的序号（101/102/103 → 1/2/3）；同 type 各档的 `modeId / dailyCount` 必须一致，不一致启动即炸；奖励 `dropId / firstDropId → dropItems`；`firstDropId=0` 时首通不再"额外再发一份常规"；`unlockLevel` 原样下发**不拦截**（§八）；**删掉了 `exp` 发放**（权威表没有 exp 字段，见 §八） |
| `dungeon/DungeonController.java` | Javadoc：modeId 2/3/4 | Javadoc：modeId 11/12/13、`level` = 档位号 |
| 接口字段变化 | `modes[].key/name`、`levels[].exp`、`expGained/exp/playerLevel` | 改为 `modes[].type`、`levels[].{id,nameTerm,descTerm,unlockLevel,staminaCost,maxRounds,enemyPower,enemyPowerCalc,monsters,dropId,firstDropId,rewards,firstRewards}`；挑战响应去掉 `expGained/exp/playerLevel`，加 `type/dungeonId` |

### 2.3 试炼塔 `tower.json`

| 文件 | 原（provisional） | 现（权威表） |
| --- | --- | --- |
| `tower/TowerDef.java` | `TowerDef(maxFloor,dailyAttemptLimit,maxRounds,teamSize,enemySize,floors[],pattern)` | `TowerDef(rows[])` → `Floor(id,nameTerm,enemyPower,enemyRoles[],level,modeId,maxRounds,dropId)` |
| `tower/TowerService.java` | 显式层 + `pattern` 公式推导 | 只有表里的层：`floorOf` 按行 id 取，表里没有返回 null；总层数 = 最大 id；每层自己的 `maxRounds`（20/22/25），`<=0` 回落 `battle.max_rounds`；奖励 `dropId → dropItems`；敌人按 `enemyRoles` 顺序落 0~8 号槽，超过 9 个截断（§八）；每日次数表里没有 → 常量 `DEFAULT_DAILY_ATTEMPT_LIMIT=5`；胜负规则按表注改成 `SURVIVE_ROUNDS`（§四）；`FloorDef` 增加 `maxRounds / enemyPowerInTable` |
| 接口字段变化 | `info.enemyPower`（现算） | 保留现算 `enemyPower`，另给 `enemyPowerInTable`（表里的估值，给内容线对账）、`modeId`；挑战响应加 `maxFloor` |

### 2.4 世界 Boss `world-boss.json`

| 文件 | 原（provisional） | 现（权威表） |
| --- | --- | --- |
| `worldboss/WorldBossDef.java` | `WorldBossDef(weeklyAttempts,maxRounds,bosses[])` → `Boss(bossId,name,weeklyAttempts,maxRounds,rewards[],enemies[])` | `WorldBossDef(rows[])` → `Boss(id,nameTerm,descTerm,roleId,level,hp,atk,def,weeklyAttempts,openDays[],modeId,maxRounds,bossPhases[{hpPctBelow,buffId}],rankDropIds[],participateDropId)` + `Phase`；`Boss.openOn(date)` |
| `worldboss/WorldBossService.java` | 读 `worldboss`、Boss 用 enemies 列表 | 读 `world-boss`；敌方 = 一个 `Wave1Enemy(slot 4, roleId, level, hp, atk, def)`；`bossPhases → BattleMode.BossPhase`；参战奖励 `participateDropId → dropItems`（不论胜负都发）；`openDays/open/rankRewards[]/hp/atk/def/bossPhases` 下发；配置读一次缓住（与副本 / 塔同口径） |
| 接口字段变化 | `bosses[].name`、挑战响应 `bossName`、顶层 `weeklyAttempts` | 改为 `nameTerm/descTerm`（权威表只有词条 id，服务端不解析 term-wave1.json） |

### 2.5 成就 `achievement.json` / 每日任务 `daily-task.json` / 签到 `signin.json`

| 文件 | 原（provisional） | 现（权威表） |
| --- | --- | --- |
| `achievement/AchievementDef.java` | `achievements[]` → `{id,name,nameTerm,descTerm,type,target,rewards[]}` | `rows[]` → `{id,nameTerm,descTerm,category,cond,target,goal,dropId}` |
| `achievement/AchievementService.java` | `type ∈ {LEVEL,TOTAL_BATTLE,STAGE_CLEAR}`，自写 SQL | `cond` 走 `Wave1Progress`（§三）；奖励 `dropId → dropItems`；同一 `(cond,target)` 一次列表只查一次库（POWER 那条会现算战力）；进度按 goal 封顶下发（与主线任务面板同口径） |
| `daily/DailyTaskDef.java` | `tasks[]` → `{id,name,nameTerm,descTerm,type,target,rewards[]}` | `rows[]` → `{id,descTerm,cond,target,goal,activity,dropId}` |
| `daily/DailyTaskService.java` | `type ∈ {SIGNIN,LEVEL,STAGE_CLEAR,TOTAL_BATTLE}`，自写 SQL | `cond` 走 `Wave1Progress`；奖励 `dropId`；`activity` 逐条下发并汇总（已领的才算）；读 `daily-task` |
| `signin/SigninDef.java` | `SigninDef(cycleDays,days[])` → `Day(day,rewards[])` | `SigninDef(rows[])` → `Day(day,nameTerm,dropId,makeupCost)` |
| `signin/SigninService.java` | `cycleDays` 读表 | 周期长度 = 行数（构造时校验 day 必须是 1..N 连续）；奖励 `dropId → dropItems`；`makeupCost / nameTerm` 随状态下发（补签接口不接，§八） |

### 2.6 jar 内 provisional 表（`src/main/resources/wave1/`）

`dailytask.json → daily-task.json`、`worldboss.json → world-boss.json`（git mv），六个文件全部改写成**权威表 schema 的最小样例**（处置理由见 §五）。

### 2.7 测试

| 测试类 | 改动 |
| --- | --- |
| `DungeonServiceIntegrationTest` | 8 条：modeId 11/12/13、档位号、`dropId/firstDropId` 对账（期望值从 `dropItems` 取）、3 档按表、非副本 modeId 被拒；去掉 exp / 装备进背包断言（§八） |
| `TowerServiceIntegrationTest` | 10 条：battle_mode 21、第 1 层按表（2 敌 / 1 级 / 0、1 号槽 / drop 9301 / 20 回合）、91 层 10 角色截 9、表外层为 null、总层数 100 |
| `WorldBossServiceIntegrationTest` | 4 条：battle_mode 31、**战报里 Boss 的 maxHp/atk = 表里的 120000000 / 80000**、slot 4、weeklyAttempts/openDays/bossPhases/rankRewards 按表、参战奖励按 `participateDropId` |
| `DailyTaskAchievementSigninIntegrationTest` | 8 条：10 条任务 / 20 条成就按表下发；LORD_LEVEL = 链接卡等级；LINEUP_SIZE 上阵后现查；CLEAR_STAGE 两种 target 用法；表外 cond 报 `CONFIG_VERSION_MISMATCH`；领奖按 dropId 对账 |
| `SigninIntegrationTest` | 7 条：第 1 天 / 第 7 天按表（dropId 9901 / 9907）、周期 7 天、makeupCost；流水笔数改按 rid 去重（一次签到发多种资源会写多行 asset_log） |

---

## 三、cond → 进度映射表

权威表 `achievement.json`（20 行）与 `daily-task.json`（10 行）的全部 cond 取值如下；进度查询**只有一份**，在 `TaskService.progress(playerId, cond, target)`，`Wave1Progress` 只做校验和 `SIGNIN` 分支。服务端原来的 `LEVEL / TOTAL_BATTLE / STAGE_CLEAR / SIGNIN` 四个自造类型全部作废。

| cond | achievement 用到 | daily-task 用到 | 进度查询 | 说明 |
| --- | --- | --- | --- | --- |
| `LORD_LEVEL` | 3 行（goal 5/10/20） | 1 行（goal 1） | `MAX(c.level) FROM player_lord l JOIN player_card c ON c.card_uid = l.linked_card_uid` | 君主等级 = 链接卡等级（与主线任务同口径）。原 `LEVEL` 读的 `player.level` 从不更新，作废是对的 |
| `POWER` | 3 行（goal 10 万 / 100 万 / 250 万 / 500 万） | 1 行（goal 1 万） | `lineups.refreshPlayerPower` 现算并落库 | 原来没有；`player.power` 只在升级时刷新，读库会是旧值 |
| `CLEAR_STAGE` | 4 行（target 101/203/303/403，goal 1） | 2 行（target 0 / goal 3；target 101 / goal 1） | target = 关卡 id → `player_stage` 里那关 `clear_count>0` 记 1；**target = 0 → `SUM(clear_count)`**（本次补的分支） | 原 `STAGE_CLEAR` 是"累计通关次数"，与 `CLEAR_STAGE` 的"这关通了没有"不是一回事；内容线两种都在用 |
| `SWEEP` | 1 行（goal 10） | 2 行（goal 1 / 3） | `COUNT(DISTINCT rid) FROM asset_log WHERE reason='SWEEP'` | 原来没有；按 rid 去重才是"次数"（一次扫荡写多行） |
| `GACHA_DRAWS` | 3 行（goal 1/10/50） | 1 行（goal 1） | `SUM(total_draws) FROM player_gacha` | 原来没有 |
| `LINEUP_SIZE` | 2 行（goal 3/6） | 1 行（goal 1） | 主线阵容非空格数 | 原来没有 |
| `IDLE_CLAIM` | 3 行（goal 1/10/50） | 2 行（goal 1/3） | `COUNT(DISTINCT rid) FROM asset_log WHERE reason IN (IDLE, QUICK_IDLE)` | 原来没有 |
| `SIGNIN` | — | — （权威表未用） | `SigninService.signedToday` | 保留映射（内容线随时可加），权威表当前没写 |

> **计数口径是终身累计，不是"当日"**：`daily-task.json` 表注写"goal 为当日累计目标"，但项目里没有按天的通关 / 扫荡 / 抽卡计数表（`player_stage.clear_count`、`asset_log` 都是终身），主线任务也是这么算的（`TaskDef` 类注释："计数类条件统计的是终身累计"）。老玩家当天上来这些每日任务会直接显示已完成。要做成真"当日"，需要内容线 / 产品定"按天记在哪"，再补迁移。见 §八。

---

## 四、modeId 对照（内容线冻结口径）

来源：`shared-config/dungeon.json / tower.json / world-boss.json` 的 `modeId` 列 + 表注 + `doc/contracts/schema-change-wave1-content.md` §2.4。

| 玩法 | 原 provisional id | 现 id（`Wave1Mode`） | winRule | allowEnergy | allowAlternate | maxRounds |
| --- | --- | --- | --- | --- | --- | --- |
| PVE 主线 | 1 | 1（不动） | ANNIHILATE | false | false | 关卡表 |
| 日常副本 · 经验 | 2 | **11** `DUNGEON_EXP` | ANNIHILATE | false | false | 20/25（逐档） |
| 日常副本 · 金币 | 3 | **12** `DUNGEON_COIN` | ANNIHILATE | false | false | 20/25（逐档） |
| 日常副本 · 装备 | 4 | **13** `DUNGEON_EQUIP` | ANNIHILATE | false | false | 25/30（逐档） |
| 试炼塔 | 5 | **21** `TOWER` | **SURVIVE_ROUNDS**（原 ANNIHILATE，按表注改） | false | false | 20/22/25（逐层） |
| 世界 Boss | 6 | **31** `WORLD_BOSS` | DAMAGE_RANK | **true**（原 false，按表注"允许能量"改；当前没有技能配 energyCost，行为上是空操作） | **true**（原 false，按表注"允许替补"改） | 30（逐 Boss） |

战报 id 段随之变化：副本 `modeId×1000 + 档位号`（11001~ / 12001~ / 13001~）、塔 `900 000 + 层`（不变）、Boss `31 000 + bossId`（原 6001~）。三段与主线关卡 id（101~403）互不重叠。

`SURVIVE_ROUNDS` 与 `ANNIHILATE` 的差别只在**回合耗尽**时：前者先比存活人数再比剩余血量%，后者直接比血量%；一方全灭提前结束的判定两者一样。塔第 1~5 层测试仍是稳赢。

---

## 五、provisional 处置：保留，但改成权威 schema 的最小样例

**没有删**，理由三条：

1. **`Wave1Config` 的兜底层靠它**。默认 `game.config-dir=../shared-config` 是相对进程工作目录的，从 `serve/game-server` 起进程时解析不到；`local` 档 / 不带 `game.config-dir` 的用例靠类路径 `wave1/` 起得来。删掉等于把"权威表没落位也能起"这条设计拿掉。
2. **形状必须一致，否则就是这次撞车的翻版**。两层用同一个读取器，文件形状一旦分叉，"shared-config 在时绿、不在时炸"只会在最糟的时候被发现。所以样例不是手写，是**从权威表原样拷行**（dungeon 101/102/201/301、tower 1~3、world-boss 1、achievement 1/4/6、daily-task 1/2/5/8、signin 全 7 行），并脚本校验过：六个文件的字段集合与权威表逐字段相等、每一行都是权威表里真实存在的行。
3. **数值会过期，这是兜底表的固有代价，不是理由**。样例的 `note` 写明"权威表存在时优先生效，本表只为测试独立"。它引用的 dropId / roleId / buffId 都在 `shared-config` 的 drop / role / buff 表里真实存在（provisional 自己不带这些表）。

---

## 六、权威表没给、服务端必须定的口径（都是"表里没有就不编"）

| 项 | 口径 | 位置 |
| --- | --- | --- |
| 副本档位号 | `level` = 同 type 内按 id 升序的序号；每日次数按 type（= modeId）记，不按档 | `DungeonService.group` |
| 塔每日次数 | 常量 5（表里没有） | `TowerService.DEFAULT_DAILY_ATTEMPT_LIMIT` |
| 塔敌人站位 | `enemyRoles` 第 i 个站 i 号槽（表里只有角色列表） | `TowerService.enemiesOf` |
| 敌方 `camp=ANY` | 按 `DEMON` 计（主线怪物全是 DEMON） | `LineupService.ENEMY_ANY_CAMP` |
| Boss 站位 | 九宫格正中 slot 4（与 provisional 一致） | `WorldBossService.BOSS_SLOT` |
| Boss `def` → 物防 / 法防 | `pdef = mdef = def`（项目拆防御时的既定口径，见 `RoleDef` 类注释） | `BattleService.applyEnemyOverrides` |
| 签到周期长度 | = 表里的行数（构造时校验 day 连续 1..N） | `SigninService` 构造器 |

---

## 七、验收结果

命令均按 `cd E:\youxiworkspace\game\serve` 执行。

### 7.1 五个玩法测试类（改断言后）+ 顺手回归

```
DungeonServiceIntegrationTest              Tests run: 8,  Failures: 0, Errors: 0, Skipped: 0
TowerServiceIntegrationTest                Tests run: 10, Failures: 0, Errors: 0, Skipped: 0
WorldBossServiceIntegrationTest            Tests run: 4,  Failures: 0, Errors: 0, Skipped: 0
DailyTaskAchievementSigninIntegrationTest  Tests run: 8,  Failures: 0, Errors: 0, Skipped: 0
SigninIntegrationTest                      Tests run: 7,  Failures: 0, Errors: 0, Skipped: 0
TaskIntegrationTest（TaskService 改了签名，顺手回归）  Tests run: 3, Failures: 0, Errors: 0, Skipped: 0
```

### 7.2 全量 `mvn -q test -pl game-server -am`

```
Tests run: 180, Failures: 0, Errors: 0, Skipped: 0      （第一次全量，补 CLEAR_STAGE target=0 测试之前）
BUILD SUCCESS

Tests run: 181, Failures: 1, Errors: 0, Skipped: 0      （第二次全量，多出 1 条每日任务测试之后）
BattleServiceIntegrationTest.secondWallNeedsMagic:160  带三名法术的阵容 50 级还打不过，墙成了数值墙 ==> expected: <true> but was: <false>
```

唯一红的是**已知例外** `secondWallNeedsMagic`：它用 `teamWins(403, TEAM_MIXED, 50, 6)` 开 6 个新号各打一场，种子派生自自增 `playerId`，多出一条会建号的测试就会把这 6 个 playerId 整体平移，`>=5/6` 就翻面。与本次改动无关（主线 `BattleService.challenge` 未改，`enemySide` 的 ANY→DEMON 对主线是空操作），第一次全量它是绿的；单独跑 `BattleServiceIntegrationTest` 时它也绿过一次（12/12）。

### 7.3 验收基线 `AcceptanceTest`（两道墙）

```
mvn -q -pl game-server -am test -Dtest=AcceptanceTest -Dsurefire.failIfNoSpecifiedTests=false -Dsurefire.excludedGroups=
Tests run: 1, Failures: 1, Errors: 0, Skipped: 0
问题：
- 403：6 个号里 4 个首战就赢了，墙卡不住          （判据：首战就赢的号数 ≤ 1）
```

连跑 3 次都是 3 / 3 / 4 个号首战过 403，不是偶发。**这不是本次对齐造成的**——做了对照实验：

1. `git stash` 掉本次全部 `serve/**` 改动，让服务端回到 provisional 读取器；
2. 把 `shared-config` 拷到临时目录、删掉六张波 1 权威表（旧读取器只认 provisional 形状，带着它们上下文起不来），`AcceptanceTest` 临时指向该目录；
3. 跑出来的结果**一模一样**：`403：6 个号里 4 个首战就赢了，墙卡不住`（第一道墙 203 这次是 5/6 输）。

也就是说 403 的平衡基线在本工作树上是**上游内容重导表之后**就偏了：`shared-config` 在 11-28 被整表重导（`skill.json +1799 / -…`、`buff.json`、`const.json`、`role.json` 全部重排，`version 0.20.0`），机器人到 403 时已是 33~40 级、战力 354~378 万、阵容里有貂蝉 / 诸葛亮 / 华佗三名法系，而 `doc/reports/1a-3-数值验收基线.md` 的基线是"6/6 首战失败（君主 34 级 战力 354 万，归因 POWER）"。`configVersion` 字串没变（0.20.0），种子口径没动，变的是技能 / buff 数值本身。这条要交数值线（MiniMax 2a / 内容线）复验，不在"配置读取器对齐"的范围内；本次没有改任何影响主线战斗的代码。

> 对照实验结束后已 `git checkout` 还原 `AcceptanceTest.java`、`git stash pop` 还原全部改动，并用 `git diff --quiet` 确认测试文件与 HEAD 一致。

---

## 八、没能对齐 / 需要裁决的点

| # | 项 | 现状 | 建议 |
| --- | --- | --- | --- |
| 1 | **塔 91~100 层给了 10 个 `enemyRoles`**，九宫格最多 9 个（`BattleInput` 硬校验 slot 0~8 且不重复） | 服务端截到前 9 个，测试 `tenEnemyRolesAreCappedToNine` 钉住 | 内容线改成 9 个，或给第 10 个走替补位（契约里塔是"无替补"，两者只能选一） |
| 2 | **君主模板行 90001~90003 当敌人用**（`camp=ANY`、无技能） | 服务端把敌方 ANY 按 DEMON 计 | 内容线给这几行一个具体阵营，或另开怪物行；否则塔 91~100 层 / 装备三档的阵营加成口径由服务端定 |
| 3 | **`dungeon_record.mode_id` 列注释还是 `2=经验 3=金币 4=装备`**（V15 迁移） | 没动迁移（改已执行脚本会让 Flyway 校验失败；新迁移超出本次边界） | 下一版迁移 `MODIFY COLUMN ... COMMENT '11/12/13'` |
| 4 | **副本 `unlockLevel` 只下发不拦截** | 服务端没有维护中的"玩家等级"（`player.level` 从不更新，君主等级 = 链接卡等级） | 产品拍板按哪个等级拦（建议链接卡等级），再加一行校验 |
| 5 | **副本不再发玩家经验** | 权威表没有 `exp` 字段，drop 里也没有 exp 这种资源（非货币 key 会落 `player_item`）；响应去掉 `expGained/exp/playerLevel` | 经验副本的"经验"从哪发，需内容线 / 产品定 |
| 6 | **装备副本不发装备**：drop 9213 = coin 120，9214 = coin 60 + silver 4000 | 按表发货币 | 内容线把装备道具配进 drop（`ItemKeys` 之外 的 key 会落 `player_item`，服务端已支持） |
| 7 | **世界 Boss `openDays` 不拦截**，`rankDropIds` 不结算 | 下发 `openDays/open/rankRewards`；次数仍是"每周 3 次任意天"（原口径），名次奖励没有结算任务 | 开放日（周一/三/五各一次？）与周结算规则是产品规则，定了再接 |
| 8 | **世界 Boss "全服共享血条"没有跨玩家共享**：每场战斗 Boss 都是满血 1.2 亿，"单次伤害上限 = hp/10"表注里的规则也没实现 | 每场独立，只记伤害排行 | 要做共享血条需要一张 `world_boss_hp(server_id, boss_id, period)` + 伤害入账时扣减，另立工作包 |
| 9 | **每日任务"当日累计"实为终身累计**（§三注） | 与主线任务同口径 | 需要按天的计数表才能做成真"当日" |
| 10 | **签到 `makeupCost` 不接补签**，**`daily-task.activity` 不接活跃度宝箱**（`activity-box.json` 不在本次六张表里） | 只下发 | 另立工作包 |
| 11 | **词条只在 `term-wave1.json`，未并入主 `term.json`**，服务端 `ConfigLoader` 不加载它 | 响应只给 `nameTerm/descTerm`，不再给中文 `name` | 内容线提单里的"MiniMax 合并 term-wave1.json"属于 config-loader 工作，不在本次范围 |
| 12 | **`BattleServiceIntegrationTest.secondWallNeedsMagic` 依赖自增 playerId** | 已知例外，本次翻面 | 把该测试的种子改成不依赖 playerId（或固定 playerId 段），另立小任务 |
| 13 | **`AcceptanceTest` 两道墙：403 首战 4/6 赢（判据 ≤ 1）** | 对照实验证明与本次改动无关（§7.3），是 11-28 整表重导后的平衡偏移 | 交数值线复验 403（技能 / buff 数值），本次不动 |

---

## 九、边界外改动说明（三处，都是"只加不改"）

任务边界是"wave1 包 + Wave1Mode + 必要的 BattleService.challengeWave1 敌方构造 + 测试"。为了不复制实现，多碰了三个 `biz` 文件，每处都是最小增量、可单独回退：

| 文件 | 为什么必须动 | 改了什么 | 对既有行为的影响 |
| --- | --- | --- | --- |
| `biz/TaskService.java` | 原 `progress(playerId, TaskDef)` 是包私有、且绑定 `TaskDef`；成就 / 每日任务的 cond 与 `TaskDef.CONDS` 同口径，不公开就只能把 7 条 SQL 复制进 wave1 | 加 public `progress(playerId, cond, target)`，原方法委托给它；`CLEAR_STAGE` 加 `target=0` 分支 | 零（主线 task.json 的 CLEAR_STAGE 都带关卡 id，走不到新分支；`TaskIntegrationTest` 3 条绿） |
| `biz/LineupService.java` | 敌方唯一的构造处；ANY 阵营在这里抛异常，`challengeWave1` 拿不到 Side 就谈不上覆盖 | `enemySide` 里 ANY → DEMON 一行 | 零（主线 stage.json 没有 ANY 行） |
| `biz/BattleService.java` | 就是边界里说的"敌方构造" | `Wave1Enemy` 记录 + `applyEnemyOverrides`；`Wave1BattleRequest.enemies` 换类型 | 主线 `challenge` 未改；`challengeWave1` 的三个调用方同步改 |

如果评审认为 `TaskService` / `LineupService` 不能碰，退路是：把 `progress(cond,target)` 搬进 `Wave1Progress` 自带 SQL（复制 7 条查询），以及给 `enemySide` 加一个"指定阵营"的重载——都能做，代价是多一份实现。
