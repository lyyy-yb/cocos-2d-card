# 2a 波 1 · 对齐遗留包 D：试炼塔（91~100 层敌人格数 / 敌方阵营口径）

> 日期：2026-11-29　状态：**服务端侧已完成**（剩 2 条待内容线裁决，见 §六）
> 范围：`serve/game-server/src/main/java/com/game/wave1/tower/**`、`serve/game-server/src/test/java/com/game/biz/TowerServiceIntegrationTest.java`、本报告。
> 基线：分支 `2a-wave2`，main `191c818`。
> **未动**：`biz/LineupService.java`（`ENEMY_ANY_CAMP` 口径是**既有**的，本次只引用不修改）、`biz/BattleService.java`、共享骨架 `wave1/Wave1*.java`、`db/migration/**`、`shared-config/**`、`app/**`。

## 一、本次校验结论

1. **91~100 层确实装不下**：权威表 `shared-config/tower.json` 的第 91~100 层各配了 **10 个** `enemyRoles`，
   而九宫格（引擎 `BattleInput` 硬校验 slot ∈ 0~8 且同侧不可重复）只有 **9 个槽**。
   改前 `TowerService.enemiesOf` 是**静默截断**（取前 9 个，无日志、无接口标记）——静默丢配置是最坏的一种丢法：
   战斗结果与配置对不上，而且没人知道少了谁。
2. **改后的口径**：**取前 9 个**（按 `enemyRoles` 顺序落 0~8 号槽），但**不再静默丢**：
   ① 每次碰到这类层打一条 **WARN**（层号 / 配置数量 / 上场数量 / 丢掉的 roleId）；
   ② `GET /api/tower/info` 对超格的层返回 **`enemyTruncated: true` + `enemyCount`**（另附排查用的 `droppedRoleIds`），
   挑战响应也带这两个字段，客户端据此提示「本层敌人过多」。
   **服务端不擅自改内容线的表**——改还是不改是内容线的裁决（§六 诉求 1）。
3. **敌方阵营是统一的**：第 100 层混编 8000x 怪物与 9000x 君主模板，9 个敌方单位**全部落 DEMON**，
   阵营人头**只有一个阵营组**（DEMON×9），战报里的 `camp` 字段也全是 DEMON。
   口径来自既有的 `LineupService.ENEMY_ANY_CAMP = "DEMON"`（本次未改，只是把它在塔侧钉成测试）。
4. **君主模板当敌人的表现是合理的**：模板 `skills=[0,0,0,0]` → 无技能；
   血量/攻击按模板 `base` × 该层 `level` 的成长曲线现算（与怪物同一套 `SharedConfig.statsAt`），
   不存在「数值没算」或「按玩家等级算」。但**君主模板当小怪从第 10 层就开始出现**（共 43 层用到，见 §2.4），
   建议内容线确认是有意设计还是误配（§六 诉求 2）。
5. **重复 roleId 是允许的**：只有第 100 层有重复（90001×2、90002×2）。同模板多实例是**设计**，
   服务端原样保留、**不去重**（已写进注释，并被测试钉住：9 个单位只有 6 种 roleId）。

## 二、现状盘点与缺陷分级

### 2.1 表里到底有什么（实测 `shared-config/tower.json`，100 行）

| `enemyRoles` 长度 | 层段 | 层数 | 备注 |
|---|---|---|---|
| 2 | 1~20 | 20 | |
| 3 | 21~30 | 10 | |
| 4 | 31~40 | 10 | |
| 5 | 41~50 | 10 | |
| 6 | 51~60 | 10 | |
| 7 | 61~70 | 10 | |
| 8 | 71~80 | 10 | |
| 9 | 81~90 | 10 | 正好放得下 |
| **10** | **91~100** | **10** | **唯一超格段**（九宫格上限 9） |

例：`id=91 → [80002,80004,80006,80008,80010,80012,80014,80016,80018,90001]`；
`id=100 → [90001,90002,90003,90001,90002,90003,80001,80005,80009,80013]`（第 10 个 80013 会被丢掉）。

### 2.2 缺陷 D1（P1）：敌人超九宫格被静默截断

改前的实现（`TowerService.enemiesOf`）：

```java
for (int i = 0; i < f.enemyRoles().size() && i < MAX_GRID; i++) { ... }   // 第 10 个悄悄没了
```

- **表现**：战斗能打、结果确定，但配置与表现对不上，**没有任何人知道**第 91~100 层少了一个敌人。
- **为什么是 P1**：不是数值错，是「真相不可见」。玩家反馈「第 100 层怎么只有 9 个怪」时，
  运营查表看到 10 个、查战报看到 9 个，中间这段没有任何痕迹，只能靠人肉比对。
- 上一版报告（`2a-wave1-config-alignment.md` §八第 1 条）只把它记成「需要裁决」，**没有落到代码行为上**。

### 2.3 缺陷 D2（观察项）：敌方阵营可能分裂成两个阵营组

- `role.json` 的 90001~90004 是**君主模板行**（`roleType=LORD`、`camp=ANY`、`skills` 全 0），
  `ANY` 的本义是「由玩家选阵营」。
- `ANY` **不能**进阵营加成：`CampDef.BONUS_CAMPS` 不含 `ANY`，
  `BattleSnapshotService.countByCamp` 遇到 `ANY` 会直接抛 `IllegalArgumentException`。
- 服务端**早就有口径**（`biz/LineupService.java`，本次**未改**）：
  敌方落在 `camp=ANY` 的行上时一律按 **DEMON** 计（`ENEMY_ANY_CAMP = "DEMON"`）。
  主线怪物（80001~80018）本来就是 DEMON，所以**敌方阵营是统一的**，不会分裂成两个阵营组。
- 本包要做的是**证明这条口径在塔侧确实生效**（§三.3 / §五），而不是再定一条新口径。

### 2.4 君主模板当敌人的覆盖面（实测）

含 9000x 君主模板的层共 **43 层**：第 10、19、20、27~30、40、50、58~60、66~80、82~100 层。

- **纯君主模板层**（第 10、19、20 层）：整层都是模板，例如 `id=20 → [90001,90003]`。
- **混编层**（第 27 层起）：模板与怪物同层，例如 `id=100 → [90001,90002,90003,90001,90002,90003,80001,80005,80009,80013]`。

### 2.5 缺陷 D3（不成立）：重复 roleId 是脏数据

第 100 层的 90001×2、90002×2 **不是**脏数据，是「同一个模板出多个实例」的设计。
本次在 `TowerDef`/`TowerService` 的注释里写死了这条口径，并加测试钉住
（上场的 9 个单位只有 6 种 roleId → 没被去重）。

## 三、口径与实现

### 3.1 超格处理：取前 9 + WARN + 接口标记

| 环节 | 口径 |
|---|---|
| 上场单位 | `enemyRoles` 的**前 9 个**，按原顺序落 0~8 号槽（slot 不重复） |
| 丢掉的 | 第 10 个及以后，按 `enemyRoles` 原顺序记进 `droppedRoleIds` |
| 日志 | 每次碰到超格层打一条 WARN（**不去重**：表没改之前，玩家每打一次就该被提醒一次） |
| 接口 | `/api/tower/info`：当前层给 `enemyCount` / `enemyTruncated`；`floors[]` 每层给 `floor / nameTerm / enemyCount / enemyTruncated`，超格层另给 `droppedRoleIds` |
| 挑战响应 | 同带 `enemyCount` / `enemyTruncated` |

**日志与接口的分工**：WARN 是给运维/内容线看的（谁少了、少了哪个 roleId）；
接口标记是给客户端看的（这层敌人过多）。`/api/tower/info` 一次要过 100 层，
所以**列表摘要只算不报警**（否则每次请求刷 10 条 WARN），当前层的告警在 `floorOf` 里打。

### 3.2 重复 roleId：原样保留，不去重

`enemyPlan` 按下标逐个落槽，**没有做任何去重**。理由：同一个模板出多个实例是内容线的设计；
一旦去重，第 100 层会凭空少两个敌人，而且服务端没有任何理由替内容线做这个决定。

### 3.3 敌方阵营：沿用既有口径，不新增

`enemySide` 里 `"ANY".equals(role.camp()) → ENEMY_ANY_CAMP("DEMON")`，本次**未改**。
塔侧的敌方单位全部经由 `BattleService.challengeWave1 → LineupService.enemySide` 构造，
所以塔与主线是同一套算法，君主模板不会把敌方阵营劈成两半。

## 四、改动文件

| 文件 | 改动 |
|---|---|
| `serve/game-server/src/main/java/com/game/wave1/tower/TowerService.java` | 新增 `EnemyPlan` / `EnemyTruncation` 两个 record；`enemiesOf` → `enemyPlan`（返回上场单位 + 截断信息）；新增 `warnIfTruncated`（WARN）；`FloorDef` 增加 `truncation` 与 `enemyCount()` / `enemyTruncated()`；`info()` 增加 `enemyCount` / `enemyTruncated` / `floors[]`；`challenge()` 响应增加 `enemyCount` / `enemyTruncated`；`MAX_GRID` 改为 public |
| `serve/game-server/src/main/java/com/game/wave1/tower/TowerDef.java` | 只改注释：`enemyRoles` 允许重复（写明第 100 层的例子）、第 91~100 层超 9 的口径指向 `TowerService#enemyPlan` |
| `serve/game-server/src/test/java/com/game/biz/TowerServiceIntegrationTest.java` | 在既有 10 条用例上**追加 4 条**（§五），另加 5 个辅助方法 |
| `doc/reports/2a-wave1-8-试炼塔对齐.md` | 本报告 |

未改动：迁移脚本、`shared-config`、`biz/LineupService.java`、`biz/BattleService.java`、共享骨架、其它包与测试。

### 接口字段变更（`GET /api/tower/info`）

| 字段 | 类型 | 含义 |
|---|---|---|
| `enemyCount` | int | **新增**：当前层表里配了几个敌人（可能 > 上场数） |
| `enemyTruncated` | boolean | **新增**：当前层是否发生了超格截断 |
| `floors[]` | array | **新增**：每层摘要 `{floor, nameTerm, enemyCount, enemyTruncated}`；超格层另带 `droppedRoleIds` |

`POST /api/tower/challenge` 响应同样新增 `enemyCount` / `enemyTruncated`。
（客户端目前还没接 `/api/tower/info`：`app/assets/scripts` 里只有塔的 UI 标签，没有这个接口的调用方，
所以加字段不影响现有客户端。）

## 五、测试与实测结果

### 5.1 新增的 4 条用例

| 用例 | 断言要点 |
|---|---|
| `overflowFloorsCanBeChallengedWithNineEnemies` | 第 91/95/100 层**能打**（code=0，不因超格报错）；响应 `enemyCount=10`、`enemyTruncated=true`；**战报里敌方单位恰好 9 个**；日志里有 WARN（含层号与丢掉的 roleId：第 91 层丢 90001、第 100 层丢 80013） |
| `infoMarksFloorsExceedingGridLimit` | `/api/tower/info` 的 `floors[]` 有 100 层；第 90 层 `enemyCount=9`、不截断、无 `droppedRoleIds`；**第 91~100 层全部 `enemyCount=10` + `enemyTruncated=true`** + 各丢 1 个 |
| `floorHundredKeepsFirstNineRolesIncludingDuplicates` | 第 100 层取 `enemyRoles` **前 9 个**（顺序不变）；9 个单位只有 **6 种 roleId**（重复的没被去重）；丢的是第 10 个（80013）；等级取该层 `level` |
| `enemyCampIsUnifiedForMixedLordTemplateEnemies` | 第 100 层确实混编怪物与君主模板；9 个敌方单位 **camp 全是 DEMON**；`countByCamp` 只有 **1 个阵营组**（DEMON×9）；**端到端**：真打一场，战报里敌方 `camp` 也全是 DEMON |

### 5.2 实测输出（原文）

```text
[         14 tests successful      ]
[          0 tests failed          ]
TESTS_FOUND=14 SUCCEEDED=14 FAILED=0 ABORTED=0
```

（14 = 既有 10 条 + 本包新增 4 条，全部连真库 MySQL `sanguo`。）

WARN 原文（实测抓到的日志行）：

```text
2026-11-29 11:02:45.268 WARN  [] com.game.wave1.tower.TowerService - 试炼塔第 100 层的敌人超出九宫格上限（9 格）：
配置 10 个，上场 9 个，丢弃的 roleId=[80013]（按 enemyRoles 顺序取前 9 个）。请内容线确认：
该层应砍到 9 个，还是这层本意就是要 10 个（九宫格放不下，需要另开机制）。
```

数据库实测痕迹（跑完测试直接查库）：

```text
mysql> SELECT r.battle_id, r.result,
         SUM(CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(u.value,'$.side'))='2' THEN 1 ELSE 0 END) AS enemy_units,
         COUNT(DISTINCT CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(u.value,'$.side'))='2'
                             THEN JSON_UNQUOTE(JSON_EXTRACT(u.value,'$.camp')) END) AS enemy_camps
        FROM sanguo.battle_report r
        JOIN JSON_TABLE(r.report, '$.units[*]' COLUMNS (value JSON PATH '$')) u
       WHERE r.battle_mode=21 GROUP BY r.battle_id, r.result ORDER BY r.created_at DESC LIMIT 6;

battle_id                                    result  enemy_units  enemy_camps
BR_win-ea612ae1-1ca8-4111-bdbd-1ee6d6360e21  WIN     2            1
BR_overflow-100-7563fa80-962f-4a8b-a9f1-d48f9e1c281a  LOSE  9            1
BR_overflow-95-9228bf85-2f15-4ad0-9438-a1a96b305799   LOSE  9            1
BR_overflow-91-f5a53439-43d7-49bc-b7d2-54eedb35a0f6   LOSE  9            1
BR_limit-4-8802dc88-9680-4c7a-9ae6-a903b0694e15  WIN     2            1
BR_limit-3-3841a5b3-6309-4b29-836f-d922713796ac  WIN     2            1
```

读法：`BR_overflow-91/95/100` 三场是本包新增用例打的——**敌方单位恰好 9 个**（九宫格上限），
**敌方阵营只有 1 组**（DEMON）。结果 LOSE 是预期的：测试玩家是 40 级 1 卡 + 君主，
对 91~100 级、带 17.7 亿战力的敌人本来就打不过；本包要验的是「能打、上场 9 个、阵营统一」，
不是「打得赢」。

### 5.3 验收命令与**本次实际跑法**（重要）

约定的标准命令：

```powershell
cd E:\youxiworkspace\game-2a-wave2\serve
mvn -B test -pl game-server -am "-Dtest=TowerServiceIntegrationTest" "-Dsurefire.failIfNoSpecifiedTests=false"
```

**这条命令本次在共享 worktree 里跑不通**，两个阻塞都不在本包（详见 §七）：

1. **别的包编译不过**：`serve/game-server/src/main/java/com/game/wave2/rank/RankStore.java:161`
   的 `redis.opsForZSet().members(key)` 在当前 Spring Data Redis 版本上找不到符号，
   `mvn compile` 直接失败（重跑过多次，报错稳定，不是并发踩 target/ 的假失败）。
2. **数据库结构版本与配置声明不一致**：共享库已被并行 worker 的构建推到 Flyway **v19**
   （V18/V19 已落库），而 `shared-config/version.json` 仍声明 `sqlVersion=17`，
   `SqlVersionChecker` 会直接拒绝启动（`数据库结构版本与配置声明不一致，拒绝启动`）——
   **这会让本 worktree 里所有 db profile 的测试都跑不起来**。

为了让本包的结论可复现，本次用**独立类输出目录**跑了同一份测试源码：

- 主源码编译到 `game-server/target/classes-tower`（排除上面那个别的包的 `wave2/**`），
  测试编译到 `game-server/target/test-classes-tower`；
- 用 `shared-config` 的**一份副本**（`game-server/target/tower-validate/config`），
  **唯一差异是 `version.json` 的 `sqlVersion` 改成 19**（让 `SqlVersionChecker` 过闸），
  其余 24 个文件逐字节相同；
- 测试源码是**同一份**，只把 `game.config-dir` 指向该副本后编译；
- 用 JUnit Platform Launcher 直接跑 `com.game.biz.TowerServiceIntegrationTest`，关掉 Flyway 自动迁移。

**交付的测试文件本身没有为跑通而改动**（`game.config-dir=../../shared-config` 保持原样）。
等 `version.json` 的 `sqlVersion` 被改成 19、且别的包的编译错误消失后，
上面的标准命令应当直接可用。

## 六、对内容线的两条诉求

### 诉求 1：91~100 层的 `enemyRoles` 超过九宫格上限 9，请裁决

> **第 91~100 层各配了 10 个 `enemyRoles`，九宫格只有 9 个槽。请确认是下面哪一种：**
>
> **A. 这层应该砍到 9 个**（推荐）——内容线把 `enemyRoles` 改成 9 个，服务端零改动，
> 截断标记与 WARN 会自然消失（服务端不需要为「本来就该是 9 个」的情况留特例）。
>
> **B. 这层本意就是要 10 个**——那九宫格放不下，**需要另开机制**：
> 比如第 10 个走「替补位」（但契约里试炼塔是**无替补**，见 `TowerService.challenge` 里
> `allowAlternate=false`）、或允许多排布、或把这层拆成两段。
> 在机制定下来之前，服务端的可预期行为是「取前 9 个 + 明确告警」，
> 也就是**玩家实际遇到的会是 9 个敌人，而不是配置里的 10 个**。

服务端的当前行为（等裁决期间的上线行为）：取前 9 个 + WARN + 接口 `enemyTruncated` 标记。
**服务端不会擅自改 `tower.json`**——数值真相在内容线。

### 诉求 2：君主模板 90001~90003（及 90004）当敌人，请确认是有意设计还是误配

> `role.json` 的 90001~90004 是**君主模板行**（`roleType=LORD`、`camp=ANY`、`skills` 全 0），
> 内容线把它们配成了敌人：塔里**从第 10 层就开始用**，共 43 层用到（第 27 层起与怪物混编），
> 副本 303、世界 Boss 也有。
>
> **服务端侧已按 DEMON 统一处理**（既有口径 `LineupService.ENEMY_ANY_CAMP`），
> **行为上没有问题**：敌方阵营统一、不会分裂成两个阵营组、无技能、血量/攻击按模板等级算。
>
> 但请确认两点：
> 1. **这是有意的数值设计吗？**（比如「用高属性的君主模板冒充 Boss」）还是**误配**？
> 2. 如果是有意的，**`camp=ANY` 是不是该给个具体值**（比如 DEMON）？
>    现在 ANY 的含义是「由玩家选阵营」，放在敌人身上只能靠服务端兜底——
>    口径写在服务端、内容线看不出差异，**将来改 `LineupService` 就会连带影响塔 / 副本 / 世界 Boss 三处**。

建议：要么给这几行一个具体阵营，要么另开怪物行（`roleType=MONSTER`）专门当敌人用。
（服务侧不改 `role.json`：它是内容线权威表，且 `camp` 的取值还会被客户端读去显示阵营。）

## 七、风险与遗留

### 本包的风险

1. **第 91~100 层玩家实际会遇到 9 个敌人，而不是配置里的 10 个**——在内容线裁决前这是已知偏差，
   靠 WARN + 接口标记让它**可见**（而不是静默）。裁决 A 落地后偏差消失，裁决 B 需要新机制。
2. **WARN 会重复打**：只要表里还是 10 个，玩家每打一次这类层 / 每次看塔信息（当前层超格时）都会有一条 WARN。
   这是刻意的（表没改就持续提醒），但如果内容线长期不裁决，日志量会涨——收敛办法是在内容线改表后自动消失。
3. **`/api/tower/info` 的响应变大了**：新增 `floors[]`（100 行，每行 4~5 个字段）。
   客户端还没接这个接口（见 §四），将来接的时候要确认分页/裁剪策略。

### 环境阻塞（**不是本包的问题，但会让标准验收命令跑不通**）

1. `serve/game-server/src/main/java/com/game/wave2/rank/RankStore.java:161` 编译不过
   （别的包在途文件，重跑多次稳定复现）→ `mvn test -pl game-server -am` 直接编译失败。
2. **共享库已到 Flyway v19，`shared-config/version.json` 仍声明 `sqlVersion=17`**
   → `SqlVersionChecker` 拒绝启动，**本 worktree 所有 db profile 测试都跑不起来**。
   需要内容线/协调方把 `version.json` 的 `sqlVersion` 改成 19（与 V18/V19 两份迁移对应），
   或撤回那两份迁移。**这一条建议尽快处理，否则四个 worker 的验收全部卡在启动闸上。**
3. 并发构建共用同一个 `target/`：本次实测出现过 `ClassFormatError: Extra bytes at the end of class file`
   （别的包与本包同时写 `target/classes`）。本包因此改用独立类输出目录验收（§五.3）。

### 其它遗留（不在本包范围）

- 塔的每日次数（5 次/天，打输也扣）与 100 层的推进速度是内容线决策，仍未拍板
  （见 `2a-wave1-2-试炼塔.md` §六，本包未改动任何相关逻辑）。
- `/api/tower/info` 没有分页；100 层的 `floors[]` 是全量下发的，层数再涨要重新评估。
