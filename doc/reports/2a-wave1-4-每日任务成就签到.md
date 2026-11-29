# 2a-wave1 工作包 4：每日任务 / 成就 / 签到（服务端）

- 状态：**完成**。三个服务 + 6 个接口 + 2 个集成测试类（12 个用例）全部落地，真连本机 MySQL 全绿。
- 分支：`2a-wave1`（基线 main `28162a1`），未做任何 git 写操作。
- 本包不含客户端、不含协议（WS）改动；只动服务端三个新包 + 一份新配置 + 两个测试类 + 本报告。

---

## 1. 做了什么

### 1.1 三个服务各自的口径

| 服务 | 包 | 业务口径 | 进度/状态真相来源 | 落库的东西 |
|---|---|---|---|---|
| 每日任务 | `com.game.wave1.daily` | 每天一组任务，做完领奖，零点重置 | 进度**现查**（见 §1.2） | `daily_task_record` 只记「今天哪条领过奖」 |
| 成就 | `com.game.wave1.achievement` | 一次性达成、一次性领奖，不按天重置 | 进度**现查** | `achievement_record`：`claimed` 是真相，`progress` **只是缓存快照** |
| 签到 | `com.game.wave1.signin` | 每天点一次，按月记已签天数，跨月保留连续天数 | `signin_record` 自己 | `signin_record`：`sign_days`/`streak`/`last_day` |

**进度一律现查，不落进度值**（与主线任务 `TaskService` 同一思路）：进度本来就能从玩家真实数据推出来，
落一份进度就多一份会和真相不一致的机会——玩家升了级、进度表还停在上次快照，那份表就成了玩家投诉时的证据。

唯一例外是 `achievement_record.progress`，因为迁移脚本已经定义了这一列。
它的定位写死在代码注释里：**判定「能不能领」读的是现查值，`progress` 列只在领奖那一刻写一份快照**，给运营看趋势用。
如果有一天有人拿这一列去做判定，会出现「已达成的成就领不了」。

### 1.2 进度口径与现查数据源

| type | 含义 | 现查 SQL / 数据源 | 每日任务 | 成就 |
|---|---|---|---|---|
| `SIGNIN` | 今日是否已签到 | `signin_record.last_day == 今天`（经 `SigninService.signedToday`） | ✅ | ❌（成就不看签到） |
| `LEVEL` | 玩家等级 | `SELECT level FROM player WHERE id = ?` | ✅ | ✅ |
| `STAGE_CLEAR` | 累计通关次数 | `SELECT SUM(clear_count) FROM player_stage WHERE player_id = ?` | ✅ | ✅ |
| `TOTAL_BATTLE` | 累计战斗次数 | `SELECT COUNT(*) FROM battle_report WHERE player_id = ?` | ✅ | ✅ |

type 写成**字符串**而不是枚举：表是内容线写的，他们把 `SIGNIN` 写成 `SIGN_IN` 时，
报错必须直接说「这个进度类型不认识」，而不是让 Jackson 抛一个跟业务无关的栈。
服务端在读表时校验类型值域，不认识的类型抛 `ErrorCode.CONFIG_VERSION_MISMATCH`。

### 1.3 三个服务之间的复用关系

```
DailyTaskService ──依赖──> SigninService.signedToday(playerId)
        │                     （「今天签没签」只有一个真相来源：signin_record）
        └── 其它三类型进度：自己现查 player / player_stage / battle_report

AchievementService ──独立──>  自己现查 player / player_stage / battle_report
SigninService ──独立──>     自己写 signin_record
```

复用点（与主线任务 `TaskService`/`TaskController` 完全一致的三条）：

1. **判定口径**：进度现查，不存进度；
2. **发奖**：一律走 `SettleService.settle(playerId, changes, reason, rid)`，一条事务内记账 + 写 `asset_log` 流水，
   新增三个 reason 常量：`DAILY_TASK` / `ACHIEVEMENT` / `SIGNIN`；
3. **幂等**：三个 claim 接口都用 `rid` 走 `IdempotentService.claim/complete/release`，业务失败必须 `release`。

> ⚠️ **口径重复的已知点**：`LEVEL`/`STAGE_CLEAR`/`TOTAL_BATTLE` 三段现查 SQL 在 `daily` 与 `achievement` 两个包里各存一份。
> 原因是本工作包的边界只允许新建 `daily/**`、`achievement/**`、`signin/**` 三个包，没有第四个「公共包」可放。
> 抽公共包属于波 1 收口时的清理项，见 §8 遗留。

### 1.4 关键规则（写进了注释，评审可直接核对）

**签到「第几天」**：以**本月累计签到次数**为准（`sign_days`），第 N 次签到对应
`day = ((N-1) % cycleDays) + 1` 那一档。也就是周期在月内循环（签满 7 天后第 8 次又拿第 1 档），跨月重新从第 1 档开始——
月卡式奖励，和 V17 迁移里「按月记」的注释一致。

**连续签到（streak）跨月**：streak 存在每个玩家每月那一行里，跨月时上个月那行还在，规则是「**最近一次签到日 == 昨天**才续连」：

- 最近一次签到日 == 昨天 → `streak + 1`（跨月时上个月的最后一天就是昨天，天然命中）；
- 其它情况 → `streak` 重置为 1（中间断了就是断了，**不补签、不预签**）。

实现上等价于「上个月最后一天是昨天则续连」，但写成「最近一次签到日 == 昨天」后，
同月与跨月走同一条分支，少一个「是不是跨月」的分支，也少一类只会在月初出现的 bug。

**「今天是否已签到」的并发安全**：靠条件更新看影响行数，不做「先查再插」：

```sql
UPDATE signin_record SET sign_days = sign_days + 1, streak = ?, last_day = ?
WHERE player_id = ? AND period = ? AND last_day <> ?
```

影响行数 != 1 就是「今天已经签过了」。主键 `(player_id, period)` 再兜一层：一个月只有一行。

**成就「已领过」**：同样是条件更新（`WHERE claimed = 0`）看影响行数，不做「先查再改」。

**每日任务「今天已领过」**：靠主键冲突（`(player_id, task_id, period)` 主键）拦，不靠「先查再插」。

---

## 2. 文件清单

### 2.1 新建（服务端主代码）

| 文件 | 内容 |
|---|---|
| `serve/game-server/src/main/java/com/game/wave1/daily/DailyTaskDef.java` | `dailytask.json` 的形状：`tasks[]` / `Task` / `Reward` |
| `serve/game-server/src/main/java/com/game/wave1/daily/DailyTaskService.java` | 今日任务列表 + 领奖；`REASON_DAILY_TASK` |
| `serve/game-server/src/main/java/com/game/wave1/daily/DailyTaskController.java` | `/api/daily-task/list`、`/api/daily-task/claim` |
| `serve/game-server/src/main/java/com/game/wave1/achievement/AchievementDef.java` | `achievement.json` 的形状 |
| `serve/game-server/src/main/java/com/game/wave1/achievement/AchievementService.java` | 成就列表 + 领奖；`REASON_ACHIEVEMENT` |
| `serve/game-server/src/main/java/com/game/wave1/achievement/AchievementController.java` | `/api/achievement/list`、`/api/achievement/claim` |
| `serve/game-server/src/main/java/com/game/wave1/signin/SigninDef.java` | `signin.json` 的形状：`cycleDays` / `days[]` |
| `serve/game-server/src/main/java/com/game/wave1/signin/SigninService.java` | 签到状态 + 领奖 + `signedToday()`；`REASON_SIGNIN` |
| `serve/game-server/src/main/java/com/game/wave1/signin/SigninController.java` | `/api/signin/state`、`/api/signin/claim` |

### 2.2 新建（配置 / 测试 / 文档）

| 文件 | 说明 |
|---|---|
| `serve/game-server/src/main/resources/wave1/dailytask.json` | **本工作包新建**的 provisional 每日任务表（4 条任务，覆盖 4 种 type） |
| `serve/game-server/src/test/java/com/game/biz/DailyTaskAchievementSigninIntegrationTest.java` | 每日任务 + 成就，6 个用例 |
| `serve/game-server/src/test/java/com/game/biz/SigninIntegrationTest.java` | 签到，6 个用例 |
| `doc/reports/2a-wave1-4-每日任务成就签到.md` | 本报告 |

### 2.3 只读、未改动

`Wave1Config.java`、`Wave1Time.java`、`wave1/achievement.json`、`wave1/signin.json`、`V17__wave1_achievement_signin.sql`、
`biz/TaskService.java`、`biz/BattleService.java`、`shared-config/**`、`serve/config-loader/**`、`serve/sim-core/**`。

---

## 3. 接口清单

统一外壳 `ApiResponse.ok(rid, data)`；鉴权头 `X-Auth-Token`（与 `TaskController` 一致）。

### 3.1 GET `/api/daily-task/list`

```json
{
  "period": "2026-11-29",
  "tasks": [
    {
      "id": 1, "name": "每日登录", "nameTerm": null, "descTerm": null,
      "type": "SIGNIN", "target": 1,
      "progress": 1, "completed": true, "claimed": false, "claimable": true,
      "rewards": [{"key": "silver", "count": 100}]
    }
  ]
}
```

### 3.2 POST `/api/daily-task/claim`

请求 `{"rid":"<uuid>","taskId":1}` → 响应 `{"taskId":1,"period":"2026-11-29","rewards":[...],"balances":{"coin":..,"silver":..}}`

- 未完成 → `BizException(BIZ_ERROR, "每日任务尚未完成（需要 N，当前 M）")`
- 今天已领 → `BizException(BIZ_ERROR, "该每日任务奖励今天已经领过了")`
- 同 rid 重放 → 回放同一份结果，不发第二次奖

### 3.3 GET `/api/achievement/list`

```json
{
  "achievements": [
    {"id":1,"name":"初露锋芒","nameTerm":null,"descTerm":null,"type":"LEVEL","target":5,
     "progress":1,"completed":false,"claimed":false,"claimable":false,
     "rewards":[{"key":"silver","count":500}]}
  ]
}
```

### 3.4 POST `/api/achievement/claim`

请求 `{"rid":"<uuid>","achievementId":1}` → 响应 `{"achievementId":1,"progress":5,"rewards":[...],"balances":{...}}`

- 未达成 → `BizException(BIZ_ERROR, "成就尚未达成（需要 N，当前 M）")`
- 已领过 → `BizException(BIZ_ERROR, "该成就奖励已经领过了")`

### 3.5 GET `/api/signin/state`

```json
{
  "period": "2026-11",
  "signDays": 1,
  "streak": 1,
  "signedToday": true,
  "canSign": false,
  "cycleDays": 7,
  "cycleDay": 2,
  "cycleProgress": 1,
  "cycleRound": 0,
  "todayRewards": [{"key": "silver", "count": 150}],
  "lastDay": "2026-11-29"
}
```

- `cycleDay`：今天签到会落到周期第几天（= `(signDays % cycleDays) + 1`）
- `cycleProgress`：本月已走完的周期内天数（`signDays % cycleDays`）
- `cycleRound`：本月已完成的完整轮数（`signDays / cycleDays`）

### 3.6 POST `/api/signin/claim`

请求 `{"rid":"<uuid>"}` → 响应 `{"period":"2026-11","signDays":1,"streak":1,"day":1,"lastDay":"2026-11-29","rewards":[...],"balances":{...}}`

- 今天已签 → `BizException(BIZ_ERROR, "今天已经签到过了，明天再来")`
- 同 rid 重放 → 回放同一份结果，不发第二次奖

---

## 4. 数据表用法

| 表 | 写入时机 | 读取时机 | 关键点 |
|---|---|---|---|
| `daily_task_record` | 领奖成功时 INSERT（`claimed=1`, `claimed_at=NOW()`） | 列今日领奖集合 | 主键 `(player_id, task_id, period)`，`period=yyyy-MM-dd` → **零点自动重置**，昨天的记录仍在（查得到「我昨天领过了」） |
| `achievement_record` | 领奖时 UPSERT 行 + 条件更新 `claimed=1` | 列已领集合 | 主键 `(player_id, achievement_id)` → **一次性，不按天重置**；`progress` 是缓存快照 |
| `signin_record` | 领奖时建行 + 条件更新 | 状态、`signedToday`、streak 继承 | 主键 `(player_id, period)`，`period=yyyy-MM`；`sign_days`=本月累计、`streak`=连续天数（跨月保留）、`last_day`=最近签到日 |

三个服务的领奖记录与发奖**在同一个事务**里：记录写成功但发奖失败，会留下一个「领过却没收到」的状态，那是查不出来的客诉。

---

## 5. 配置契约（给 WorkBuddy）

### 5.1 读取规则（已实现，勿改）

`Wave1Config.read(name, type)`：

1. 优先读 `shared-config/<name>.json`（内容线的权威表）；
2. 没有则读 jar 内 `classpath:wave1/<name>.json`（provisional 兜底）。

所以内容线只要把同名文件放进 `shared-config/`，服务端**零改动**自动切换。

### 5.2 `shared-config/dailytask.json`（本工作包新建，等内容线覆盖）

```json
{
  "tasks": [
    {
      "id": 1,
      "name": "每日登录",
      "nameTerm": null,
      "descTerm": null,
      "type": "SIGNIN",
      "target": 1,
      "rewards": [{"key": "silver", "count": 100}]
    },
    {
      "id": 2,
      "name": "每日练级",
      "type": "LEVEL",
      "target": 5,
      "rewards": [{"key": "silver", "count": 200}]
    },
    {
      "id": 3,
      "name": "每日闯关",
      "type": "STAGE_CLEAR",
      "target": 3,
      "rewards": [{"key": "coin", "count": 30}]
    },
    {
      "id": 4,
      "name": "每日征战",
      "type": "TOTAL_BATTLE",
      "target": 5,
      "rewards": [{"key": "silver", "count": 300}]
    }
  ]
}
```

字段说明：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `tasks[]` | 数组 | ✅ | 任务列表；顶层允许多余键（如 `table`/`note`），服务端忽略未知字段 |
| `id` | int | ✅ | 任务 id，唯一；领奖记录主键的一部分 |
| `name` | string | 建议 | **占位文案**。正式表建议改用 `nameTerm`（铁律 8：数值表里不许写字面文案） |
| `nameTerm` | int? | 可选 | 标题词条 id（term.json）。与 `name` 同时给时以 `nameTerm` 为准 |
| `descTerm` | int? | 可选 | 描述词条 id（term.json），一条任务建议再给一个 |
| `type` | string | ✅ | `SIGNIN` / `LEVEL` / `STAGE_CLEAR` / `TOTAL_BATTLE` 四选一，写错启动即报错 |
| `target` | int | ✅ | 目标值；进度 `>= target` 即完成。`SIGNIN` 类固定 1 |
| `rewards[]` | 数组 | ✅ | 领奖物品，**不能为空**、`count` 必须为正 |
| `rewards[].key` | string | ✅ | 资源 key：`coin`/`silver`/`stamina`/`diamond` 或道具 id（走 `ItemKeys` 口径） |
| `rewards[].count` | int | ✅ | 数量，必须 > 0（0 会被判成配置错误） |

### 5.3 `shared-config/achievement.json`（**已存在 provisional**，等内容线覆盖）

现形状：`{"achievements":[{"id":1,"name":"初露锋芒","type":"LEVEL","target":5,"rewards":[...]}]}`
服务端已支持 `nameTerm`/`descTerm` 两个可选字段（与 dailytask 同名字段）。
type 值域收窄为 `LEVEL` / `TOTAL_BATTLE` / `STAGE_CLEAR`（成就不看签到）。

### 5.4 `shared-config/signin.json`（**已存在 provisional**，等内容线覆盖）

现形状：`{"cycleDays":7,"days":[{"day":1,"rewards":[...]}, ..., {"day":7,"rewards":[...]}]}`
- `cycleDays`：一轮签到的周期长度，必须 > 0；
- `days[]`：周期内每天的奖励档位，`day` 从 1 开始，**必须覆盖 1..cycleDays**（缺档位会报配置错误，不会默默发空奖）；
- 服务端已支持给 `days[]` 加 `nameTerm`（可选，签到第 N 天的展示名）。

### 5.5 一条铁律要提醒

`ConfigValidator` 强制「数值表里不许出现字面文案，只能写 `*Term` 词条 id」，
而 `TermDef.TYPES`（config-loader）是**白名单**：新增词条类型必须同时改 `TermDef.TYPES` 与导出脚本。
本工作包不能动 `serve/config-loader/**`，所以词条类型的选择留给内容线（见 §6）。

---

## 6. 词条缺口：需要内容线补的 termId 清单

现状：`shared-config/term.json` 现有词条到 **17106** 为止，**没有任何任务系 / 成就系 / 签到系词条**：

| 现有段 | type | 用途 |
|---|---|---|
| 10001+ | `NAME` | 角色名 |
| 16001–16015 | `TASK_DESC` | **主线任务**描述（已被主线占满） |
| 17001–17006 | `FEATURE_NAME` | 功能名 |
| 17101–17106 | `GUIDE_DESC` | 引导文案 |

需要补的词条（按 provisional 表的条数给的量，内容线改条数后按同样规则顺延）：

### 6.1 每日任务（4 条 → 8 个）

每条任务占 **2 个连续 id**：`nameTerm` 取奇数、`descTerm` 取偶数，起点 **16101**，按表顺序排。

| id | type | 用途 |
|---|---|---|
| 16101 / 16102 | `TASK_DESC` | 任务 1（SIGNIN）标题 / 描述 |
| 16103 / 16104 | `TASK_DESC` | 任务 2（LEVEL）标题 / 描述 |
| 16105 / 16106 | `TASK_DESC` | 任务 3（STAGE_CLEAR）标题 / 描述 |
| 16107 / 16108 | `TASK_DESC` | 任务 4（TOTAL_BATTLE）标题 / 描述 |

### 6.2 成就（3 条 → 6 个）

每条成就占 2 个连续 id：`nameTerm` 奇数、`descTerm` 偶数，起点 **16111**。

| id | type | 用途 |
|---|---|---|
| 16111 / 16112 | `TASK_DESC` | 成就 1（LEVEL）名称 / 描述 |
| 16113 / 16114 | `TASK_DESC` | 成就 2（TOTAL_BATTLE）名称 / 描述 |
| 16115 / 16116 | `TASK_DESC` | 成就 3（STAGE_CLEAR）名称 / 描述 |

### 6.3 签到（无逐条任务文案 → 11 个）

| id | type | 用途 |
|---|---|---|
| 17111 | `GUIDE_DESC` | 签到面板标题 |
| 17112 | `GUIDE_DESC` | 连续签到天数说明 |
| 17113 | `GUIDE_DESC` | 周期奖励 / 补签规则说明 |
| 17114 | `FEATURE_NAME` | 「签到」功能名 |
| 17115–17121 | `GUIDE_DESC` | 周期第 1–7 天的展示名（可选，配合 `signin.json` 的 `days[].nameTerm`） |

### 6.4 两条前置说明

1. **字段名必须与服务端一致**：`nameTerm` / `descTerm`（数字表里）；`signin.json` 的 `days[].nameTerm`（可选）。
   改字段名要同步改 `DailyTaskDef` / `AchievementDef` / `SigninDef` 三个 record。
2. **词条 type 的选择**：上表先按**复用现有 type**（`TASK_DESC` / `GUIDE_DESC` / `FEATURE_NAME`）给，
   这样不用动 `TermDef.TYPES`。如果内容线想要语义更准的类型（如 `ACHIEVEMENT_NAME` / `SIGNIN_DAY_NAME`），
   需要**同时**改 `serve/config-loader/.../TermDef.TYPES` 与导出脚本——那不在本工作包边界内，请另开一个工作包。

---

## 7. 验收命令与实测输出

### 7.1 编译（验收标准 2）

```
cd E:\youxiworkspace\game-2a-wave1\serve
mvn -B -pl game-server -am compile -DskipTests
```

实测：
```
[INFO] Reactor Build Order:
[INFO] Building sanguo-server 0.1.0-SNAPSHOT [1/5]
[INFO] Building sim-core 0.1.0-SNAPSHOT [2/5]
[INFO] Building config-loader 0.1.0-SNAPSHOT [3/5]
[INFO] Building protocol 0.1.0-SNAPSHOT [4/5]
[INFO] BUILD SUCCESS
```

### 7.2 两个测试类（验收标准 1）

```
cd E:\youxiworkspace\game-2a-wave1\serve
mvn -B test -pl game-server -am "-Dtest=SigninIntegrationTest,DailyTaskAchievementSigninIntegrationTest" "-Dsurefire.failIfNoSpecifiedTests=false"
```

实测（surefire 原文）：
```
[INFO] Running com.game.biz.DailyTaskAchievementSigninIntegrationTest
[INFO] Tests run: 6, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 8.154 s -- in com.game.biz.DailyTaskAchievementSigninIntegrationTest
[INFO] Running com.game.biz.SigninIntegrationTest
[INFO] Tests run: 6, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 0.289 s -- in com.game.biz.SigninIntegrationTest
[INFO] Tests run: 12, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

> ⚠️ **交付说明里给的 `+` 写法在本机 surefire 3.2.5 下是静默空跑**：
> `mvn -B test -pl game-server "-Dtest=DailyTaskAchievementSigninIntegrationTest+SigninIntegrationTest" "-Dsurefire.failIfNoSpecifiedTests=false"`
> 的实测输出里**一条 `Tests run` 都没有**（只有 `BUILD SUCCESS`）——因为 `+` 不是 surefire 的多类名分隔符，
> 而 `failIfNoSpecifiedTests=false` 又让它不报错。**必须用逗号**，否则会以为测过了其实一个都没跑。
> （同一工作树上其他工作包若也用了 `+`，请复核。）

### 7.3 真连本机 MySQL 的证据

Flyway 把波 1 的三份迁移都打上了（`application-db.yml` → `jdbc:mysql://127.0.0.1:3306/sanguo`）：

```
installed_rank version description              success
15            15       wave1 dungeon tower      1
16            16       wave1 worldboss           1
17            17       wave1 achievement signin 1
```

测试跑完库里留下的痕迹：

```
daily_task_record   1 行
achievement_record  1 行
signin_record       9 行

asset_log 按 reason 聚合：
SIGNIN      8 笔  delta 合计  900
DAILY_TASK  1 笔  delta 合计  100   （任务 1 的 silver 100）
ACHIEVEMENT 1 笔  delta 合计  500   （成就 1 的 silver 500）
```

### 7.4 测试用例清单（正例 / 负例一一对应）

| 用例 | 断言要点 |
|---|---|
| `SigninIntegrationTest.firstSignin` | state 未签可签 → 签一次 → signDays=1、streak=1、lastDay=今天、余额按第 1 档增加、有流水 |
| `SigninIntegrationTest.streakContinuesWhenSignedYesterday` | 昨天签过 → streak 3→4 |
| `SigninIntegrationTest.streakResetsAfterGap` | 断了 3 天 → streak 重置为 1，不补签 |
| `SigninIntegrationTest.streakCarriesOverMonthBoundary` | 上个月最后一天签过 → streak 5→6 跨月继承 |
| `SigninIntegrationTest.sameRidGrantsOnce` | **同 rid 重放只发一次奖**（控制器层），回放同一份结果，流水只 1 条 |
| `SigninIntegrationTest.duplicateSigninIsRejected` | **今天重复签到被拒**，余额不变、流水不增加 |
| `DailyTaskAchievementSigninIntegrationTest.dailyTaskProgressIsLive` | 没签到 SIGNIN 进度 0；签到后进度现查变 1、可领 |
| `DailyTaskAchievementSigninIntegrationTest.dailyTaskClaimPaysOut` | 领奖 → 余额按配置增加 + 落 `daily_task_record` + 有流水；同一天再领被拒 |
| `DailyTaskAchievementSigninIntegrationTest.dailyTaskNotCompletedIsRejected` | **未完成领奖被拒**，不留领奖记录 |
| `DailyTaskAchievementSigninIntegrationTest.achievementProgressFollowsRealLevel` | LEVEL 类进度按玩家真实等级给，等级改了进度跟着变 |
| `DailyTaskAchievementSigninIntegrationTest.achievementClaimPaysOut` | 领奖 → 余额增加 + 落 `achievement_record.claimed=1` + 有流水；再领被拒 |
| `DailyTaskAchievementSigninIntegrationTest.achievementNotReachedIsRejected` | **未达成领奖被拒**，不发钱不落记录 |

测试里的「制造进度」一律走真实数据（`UPDATE player SET level`、插 `player_stage`/`signin_record`），
不 mock 服务层；断言里同时校验余额（`SettleService.walletOf`）与库里的领奖记录。

---

## 8. 边界与遗留

1. **词条缺口**（§6）：任务 / 成就 / 签到文案需要 termId，`term.json` 当前没有任务系词条（本包给了完整清单与号段），**归内容线补**。
2. **provisional 表里的中文字面量**：`wave1/dailytask.json` 的 `name` 是占位文案，违反铁律 8 的「数值表不写字面文案」。
   provisional 表不经过 `ConfigValidator`，所以不会拦截；但**内容线出 `shared-config/dailytask.json` 时必须改成词条 id**。
3. **进度 SQL 重复**：见 §1.3 的提示，波 1 收口时抽 `wave1` 公共包（本次工作包边界不允许新建第四个包）。
4. **成就 progress 列是缓存**：判定一律现查；若将来有人改成读这一列，会出现「已达成却领不了」。
5. **没有客户端、没有 WS 协议**：本包只做服务端 REST。`/api/*` 三个前缀与现有 `/api/task/main` 一族并存。
6. **签到不补签**：连续天数断了就断（规则写进 §1.4）。若产品要「补签卡」，需要新增配置字段与扣道具逻辑，本包没做。
7. **跨月 streak 的边界**：判定用「最近一次签到日 == 昨天」。若玩家改机器时间，
   服务端按 `Wave1Time` 的 Asia/Shanghai 口径算，改机器时间仍会算到别的 day——这是所有按天玩法共有的风险，本包不额外防护。
8. **并行构建干扰（本工作树特有，不是代码问题）**：多个 worker 在同一工作树跑 maven，会在
   `serve/protocol/target`、`serve/game-server/target` 上互相踩（实测到过
   `Unable to clean up temporary proto file directory` 与「找不到 net.Stage / battle.Battle」）。
   判定「是不是我的锅」的方法：**看错误行落在谁的文件上**——本次所有此类报错都落在 `wave1/dungeon/`（别人的包），
   我的三个包在整轮里零报错。

---

## 9. 给下一棒的三句话

1. 内容线只要把 `dailytask.json` / `achievement.json` / `signin.json` 放进 `shared-config/`，服务端零改动生效。
2. 跑测试请用**逗号**分隔测试类名：`-Dtest=A,B`；用 `+` 会静默 0 测试。
3. 词条按 §6 的号段补即可（16101–16108 每日任务、16111–16116 成就、17111–17121 签到），
   先复用现有 type，不用动 config-loader。
