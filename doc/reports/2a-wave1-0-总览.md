# 2a 阶段 2 波 1 服务端总览

- 日期：2026-11-29
- 分支：`2a-wave1`（worktree `E:\youxiworkspace\game-2a-wave1`，基线 main `28162a1`）
- 执行者：MiniMax（2a 线）｜工作包并行施工，骨架与总验收由主线收口
- 状态：**四个工作包全部落地并跑通真库集成测试**；数值为 provisional，等内容线补表

---

## 一、这一波交了什么

| # | 工作包 | 报告 | 接口 | 测试 |
| --- | --- | --- | --- | --- |
| 1 | 日常副本 3 种（经验 / 金币 / 装备） | `2a-wave1-1-日常副本.md` | `GET /api/dungeon/list`、`POST /api/dungeon/challenge` | `DungeonServiceIntegrationTest` 7 条 |
| 2 | 试炼塔 100 层（爬塔规则 / 奖励 / 记录） | `2a-wave1-2-试炼塔.md` | `GET /api/tower/info`、`POST /api/tower/challenge` | `TowerServiceIntegrationTest` 9 条 |
| 3 | 世界 Boss（周 3 次，全服伤害结算） | `2a-wave1-3-世界Boss.md` | `GET /api/worldboss/list`、`POST /api/worldboss/challenge` | `WorldBossServiceIntegrationTest` 4 条 |
| 4 | 每日任务 / 成就 / 签到（复用 task 骨架） | `2a-wave1-4-每日任务成就签到.md` | `GET /api/daily-task/list`、`POST /api/daily-task/claim`、`GET /api/achievement/list`、`POST /api/achievement/claim`、`GET /api/signin/state`、`POST /api/signin/claim` | `DailyTaskAchievementSigninIntegrationTest` 6 条 + `SigninIntegrationTest` 6 条 |
| 5 | 新 BattleMode 真实战报 fixtures（交 lab） | 本报告第五节 | — | 客户端 checksum 复算 16/16 OK |

代码量：wave1 主代码 132.9KB，新测试 65.3KB；新增 9 张表（V15~V17）。

---

## 二、共享骨架（四个包都建在上面）

骨架由主线统一写死，四个包只读引用——**共用实现只有一份**，这是这一波最重要的结构决定。

| 文件 | 职责 |
| --- | --- |
| `serve/game-server/src/main/java/com/game/wave1/Wave1Mode.java` | 战斗模式 id（1 PVE / 2 经验副本 / 3 金币副本 / 4 装备副本 / 5 试炼塔 / 6 世界 Boss）。**只能追加不能改写**：id 进战报表也参与种子派生 |
| `serve/game-server/src/main/java/com/game/wave1/Wave1Config.java` | 配置读取：优先 `shared-config/<name>.json`，没有则读 jar 内 `wave1/<name>.json`（provisional） |
| `serve/game-server/src/main/java/com/game/wave1/Wave1Time.java` | 周期口径：日 / 月 / ISO 周，全部按 `Asia/Shanghai`（与数据库连接时区一致，不跟机器时区漂） |
| `serve/game-server/src/main/java/com/game/biz/BattleService.java` → `challengeWave1(...)` | **波 1 共用的开战入口**：阵容就绪校验、敌方属性计算、种子派生、引擎模拟、胜利结算、战报落库（`battle_mode=玩法 id`、`stage_id=0`） |

三条关键取舍：

1. **战报装配只有一份**。战报外形、种子派生、结算与落库如果各写一遍，早晚长出两份不一样的战报，客户端回放与 checksum 复算就会对不上。
2. **敌方属性走主线同一套算法**（`LineupService.enemySide`）。副本 / 塔 / Boss 的敌人不是另起一套数值——只把「这关有哪些怪」换掉。
3. **配置两层**：内容线的权威表没落位时，服务端用内置 provisional 也能起来、能测；但 provisional 只是占位，上线前必须由 `shared-config` 同名文件覆盖。

### 新增表（V15 / V16 / V17）

| 迁移 | 表 | 记什么 |
| --- | --- | --- |
| V15 | `dungeon_record` | 副本每日次数与通关数（period 进主键，按天重置） |
| V15 | `dungeon_floor_log` | 副本每层首通（首通奖励的判定依据） |
| V15 | `tower_record` | 塔的当前层 / 历史最高层 / 今日次数 |
| V15 | `tower_floor_log` | 塔每层挑战记录（输赢都留） |
| V16 | `world_boss_record` | 世界 Boss 本周累计：伤害 / 次数 / 单次最高 |
| V16 | `world_boss_battle` | 世界 Boss 每次挑战明细（全服排行从这里 SUM） |
| V17 | `daily_task_record` | 每日任务领奖（按天重置，不动已冻结的 `task_record`） |
| V17 | `achievement_record` | 成就进度与领奖 |
| V17 | `signin_record` | 签到（按月行，连续天数跨月保留） |

> `task_record` 主键是 `(player_id, task_id)`，每日任务要按天重置，硬塞进去就得改主键、会牵动已冻结的主线任务记录——所以另起一张表，主线那套一行不动。

---

## 三、配置契约（交给 WorkBuddy）

服务端读 `shared-config/<name>.json`，字段名与内置 provisional 完全一致，内容线出同名文件即覆盖：

| 文件 | 内容线要补什么 |
| --- | --- |
| `dungeon.json` | 三种副本各自的层数、每层敌人（slot / roleId / level）、经验、常规与首通奖励、每日次数、体力消耗 |
| `tower.json` | 100 层：显式 `floors` 优先，未列出的层按 `pattern` 公式推导（enemySlots / roleIds / baseLevel / levelStep / 奖励步长）——补全时可以把公式展开成显式 100 条 |
| `worldboss.json` | Boss 的血量/等级、奖励、每周次数、多个 Boss 的配置 |
| `achievement.json` | 成就条目（type 三选一：LEVEL / TOTAL_BATTLE / STAGE_CLEAR）、目标值、奖励 |
| `signin.json` | 7 天（或 N 天）周期的每日奖励 |
| `dailytask.json` | 每日任务条目（type：SIGNIN / LEVEL / STAGE_CLEAR / TOTAL_BATTLE）、目标值、奖励 |

**词条缺口**：任务 / 成就 / 签到的文案需要 termId，而 `term.json` 现有 212 条全是 10001+，
任务系词条（100~115 一带）缺失——这块归内容线补，各包报告里列了各自要的 termId 清单。

---

## 四、验收

```powershell
cd E:\youxiworkspace\game-2a-wave1\serve
mvn -B -pl game-server -am test
```

| 项 | 结果 |
| --- | --- |
| 全量回归 | **Tests run: 176, Failures: 1, Errors: 0** |
| 五个新测试类 | **32 条全绿**（7 + 9 + 4 + 6 + 6） |
| 唯一失败 | `BattleServiceIntegrationTest.secondWallNeedsMagic`（**既有测试，非本波引入**，见第六节） |

### 那一条失败怎么定性

- 该测试文件与 main **逐字节一致**，`shared-config` 除 `version.json` 的 `sqlVersion` 外也一致 → 本波改动没有碰它；
- **同一份代码连跑两次会翻面**：第一次 12/12 全绿，第二次就在同一条断言上红；
- 原因：战斗种子由 `DeterministicRandom.deriveSeed(playerId, ...)` 派生，`playerId` 是数据库自增 id，
  所以这条用例的胜负**依赖库里已有多少玩家**；断言又正好卡在临界点（三法术阵容 50 级能否过第二道墙）；
- 叠加 `def_const` 从 20000 降到 6000（减伤 3~5% → 10~17%）之后，**第二道墙从「考阵容」变成了「考数值」**：
  三法术阵容 50 级现在只能赢约一半，墙的位置没后移（403 仍在），但难度性质变了。

这条要回给数值归属方（Claude 的 2c-3-retry / 内容线）裁决，本波不动数值。

---

## 五、fixtures 交付（交 lab）

生成器：`serve/tools/src/main/java/com/game/tools/Wave1FixtureMain.java`
（与 `BattleV2SampleMain` 同一套做法：**只新增 fixture 与同目录 .md 索引，不改 lab 侧脚本与索引文件**）。

| 文件 | 玩法 | 模式 id | 胜负规则 | 结果 |
| --- | --- | --- | --- | --- |
| `lab/fixtures/battle/wave1-dungeon-exp-v2.json` | 日常副本 | 2 | ANNIHILATE | WIN，1 回合，伤害 7484 |
| `lab/fixtures/battle/wave1-tower-v2.json` | 试炼塔 | 5 | ANNIHILATE | WIN，2 回合，伤害 27279 |
| `lab/fixtures/battle/wave1-world-boss-v2.json` | 世界 Boss | 6 | DAMAGE_RANK | WIN，2 回合，伤害 22285 |

- 全部标注 `"engine": true`、`"synthetic": false`：**真实引擎跑出来的战报**，不是按契约手写的合成战报
  （单位属性取 role.json + 成长曲线，技能与 buff 走真实配置，事件流与 checksum 由 sim-core 真跑产出）；
- `wave1-world-boss-v2.json` 额外带 `damageDealt` 字段，作为服务端「从事件流累加伤害」口径的对照值；
- 自验：用实验室 checksum runner 同一条链（客户端 `BattleChecksum.ts`）重算，
  **16 个 fixture 全部 OK**（含原有 13 个 + 新增 3 个），新增样例被 runner 自动收编。

---

## 六、跨线待办

| # | 事项 | 归属 |
| --- | --- | --- |
| 1 | 副本 / 塔 / Boss / 任务 / 成就 / 签到的数值表与词条（第三节的字段契约） | WorkBuddy |
| 2 | 任务系词条缺失（term.json 只有 10001+，缺 100~115 一带） | WorkBuddy |
| 3 | 第二道墙难度性质变化（`def_const=6000` 后 50 级三法术阵容打不过 403）——位置未后移，但「考阵容」变成了「考数值」 | 数值归属方裁决 |
| 4 | `BattleServiceIntegrationTest.secondWallNeedsMagic` 的种子依赖自增 playerId，天然会翻面 | 数值归属方 / 后续加固 |
| 5 | `shared-config/version.json` 的 `sqlVersion` 由 14 改为 **17**（本波加 V15~V17 的机械联动：每加一个迁移脚本加 1；不改的话服务起不来）。**非数值改动** | 知会内容线 |
| 6 | 客户端（Claude）按 §2.6 框架层搭副本 / 塔 / Boss / 任务 / 签到界面；本波 12 个接口的字段以各包报告为准 | Claude |
| 7 | 副本的「经验」奖励不走结算（结算只认 coin/silver/stamina/diamond + 道具 id），exp 是单独 UPDATE `player.exp`——经验曲线要进 const 表时归内容线 | 内容线 |

---

## 七、复现

```powershell
# 全量回归
cd E:\youxiworkspace\game-2a-wave1\serve
mvn -B -pl game-server -am test

# 单包测试
mvn -B test -pl game-server -am -Dtest=DungeonServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=TowerServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=WorldBossServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=DailyTaskAchievementSigninIntegrationTest+SigninIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false

# 重出波 1 fixtures（数值表换了之后刷新）
mvn -q -pl tools -am compile -DskipTests
mvn -q -pl tools exec:java -Dexec.mainClass=com.game.tools.Wave1FixtureMain -Dexec.args=E:/youxiworkspace/game-2a-wave1
```

> 测试要连**真库**（本机 MySQL `sanguo`，root 空密码），会自己造新号；
> 验收机器人（两道墙）单独跑：
> `mvn -B test -pl game-server -am -Dsurefire.excludedGroups= -Dsurefire.failIfNoSpecifiedTests=false -Dtest=AcceptanceTest`