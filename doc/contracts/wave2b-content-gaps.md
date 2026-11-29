# 波 2b 内容缺口契约（2c-wave2b）

- 基线：main `33d9b37`；分支：`2c-wave2b`
- 范围：只改 `shared-config/**`、`config-excel/**`、`lab/**`、本报告与契约；**不改 `app/**`、`serve/**`**
- 状态：经验 / 曲线 / enemyPower / Boss 分档 / 擂台词条已在表内生效；装备道具为**待启用草案**（见 §3）

---

## 1. 经验来源：用 `dungeon.json` 的独立 `exp` 字段

**裁决：不走 drop 道具，走副本表独立字段。**

| 方案 | 结论 | 理由 |
| --- | --- | --- |
| `drop.json` 加 `itemKey=exp` | ❌ | `ConfigValidator.validateDrops` 只认 `ItemKeys.CURRENCIES`（coin/silver/stamina/diamond）；写 `exp` 会被导表门禁拦下。即便放开，结算会把它落进 `player_item`，而不是 `player.exp`——见 `doc/reports/2a-wave1-1-日常副本.md` §6.1 |
| `dungeon.json` 加 `exp` | ✅ | `DungeonDef.Row.exp` 在 main 已是可选 `long`；胜利/扫荡按 `exp` 执行 `UPDATE player SET exp = exp + ?`，读表时对未配置档逐条 WARN。内容线只需填列 |

已填值（9 档全部 >0，消除原来的 9 条 WARN）：

| 副本 | 101 | 102 | 103 | 201 | 202 | 203 | 301 | 302 | 303 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| exp | 300 | 1200 | 3600 | 60 | 240 | 720 | 80 | 320 | 960 |

经验副本为主来源，金币/装备副本给少量补充经验。经验仍**不写 `asset_log`**，来源只能看战报里的 `expGained`（既有口径，未变）。

## 2. 等级经验曲线：`const.json` 四个常量

```
expToNext(L) = player.exp_base
             + player.exp_step × (L − 1)
             + floor(player.exp_quad_pct × (L − 1)² / 10000)
```

- `L ∈ [1, player.max_level − 1]`；`player.max_level = 100`，到 99→100 为止，满级不再需要经验。
- 四项常量：`player.exp_base=200`、`player.exp_step=30`、`player.exp_quad_pct=300`（万分比）、`player.max_level=100`。
- 锚点：1→2 = 200；40→41 = 1415；1→40 累计 = 30582；1→100 累计 = 174841（次档差 3428）。
- 与副本解锁的节奏：只打 101（300×3/日）约 1 天到 5 级、9 天到 20 级；开了 102（1200×3/日）再 4 天到 35 级；103 开了后到 40 级不足 1 天。

> **导表源表漂移（本包顺手修）**：`config-excel/const.xlsx` 的 `battle.def_const` 仍是旧值 20000，
> 而 main 的权威表 `const.json` 已是 Claude 定稿的 6000。直接导表会把已定稿数值回退，
> 触发 `BattleFixtureConsistencyTest` / `CompatChecksumBaselineTest` 的 checksum 失败。
> 本包已把 Excel 源表改回 6000 并重导，导表后 `const.json` 除新增 4 行外与 main 逐字节一致。

**接入手（转 MiniMax）**：服务端目前只有 `grantExp` 在累加 `player.exp`，没有任何一处推进 `player.level`（见 `doc/reports/2a-wave1-5-副本对齐.md` §三·3、`2a-wave2-2-排行榜.md` §6）。在 `grantExp` 同事务里按上述曲线做「循环升级 + 扣经验」，升级时写 `rank:level:{serverId}`（波 2 等级榜写点）；`playerLevelOf` 的 `max(player.level, 君主等级)` 过渡口径到那时才会自动跟随。曲线常量只在 `const.json`，客户端 `app/tools/sync-config.cjs` 的 TABLES 尚未包含 const——若客户端要显示「还差多少经验」，由 Claude 侧加同步或由服务端接口下发。

## 3. 装备副本 drop：方案 + 待启用表（严格不改 serve）

**现状冲突**：`SettleService` 已支持非货币 key 落 `player_item`，但 `ConfigValidator.validateDrops` 在道具表落地前只认四种货币；把装备 key 直接写进 `drop.json` 会让 `ExportMain` 与 `config-loader` 测试全部失败。按用户裁决，本轮不改 `serve/**`，只交付内容草案：

- `shared-config/item-proposal.json`：12 件装备，key `equip.{weapon|armor|accessory}.t{1..4}`，含 slot、tier、nameTerm（复用 18007~18009 锻造谷词条，避免新增孤立词条）。
- `shared-config/equip-drop-proposal.json`：9213/9214/9215/9216/9217/9218 六行，保留原有货币项，各追加一件装备。
- 正式 `drop.json` **未改动**，门禁中有一项专门锁定「启用前只含货币」。

**MiniMax 启用步骤（E4 提单）**：
1. 增 `ItemDef` + 把 `item-proposal.json` 接入 `ConfigLoader` 与 `version.json`；
2. 放宽 `ConfigValidator.validateDrops`：非货币 key 必须能在 item 注册表找到，且 nameTerm 可解析；
3. 把 `equip-drop-proposal.json` 六行覆盖进 `drop.json`，同步导表；
4. 删掉 `check-wave2b-content.cjs` 的「正式 drop.json 未启用品道具键」判据，改为逐行比对草案。

## 4. `enemyPower` 口径统一：表值 = 服务端现算值

副本表的 `enemyPower` 原来是内容线手估（101=90000），服务端同时下发手估 `enemyPower` 与现算 `enemyPowerCalc`（101=186296），两个数打架。本轮把表值改成现算值，字段语义统一为**推荐战力**；服务端不需改动，响应里的两个字段此后相等。塔的 `enemyPowerInTable` / `enemyPower` 本来就是分开下发的，本轮不动。

| id | 表值=现算 | id | 表值=现算 | id | 表值=现算 |
| --- | --- | --- | --- | --- | --- |
| 101 | 186296 | 102 | 627886 | 103 | 1283076 |
| 201 | 204464 | 202 | 1017597 | 203 | 1334652 |
| 301 | 1533773 | 302 | 2021411 | 303 | 2080543 |

复算工具：`lab/tools/PowerProbe.java`，复刻 `LineupService.enemySide → toUnits → PowerCalculator.teamPower`，不依赖 DB：

```bash
cd serve && mvn -q -pl game-server -am -DskipTests install \
  && mvn -q -pl game-server dependency:build-classpath -Dmdep.outputFile=/tmp/cp.txt
CP="game-server/target/classes;config-loader/target/classes;sim-core/target/classes;$(cat /tmp/cp.txt)"
javac -encoding UTF-8 -cp "$CP" -d /tmp/probe lab/tools/PowerProbe.java
java -cp "/tmp/probe;$CP" PowerProbe <shared-config 绝对路径>
```

`check-wave2b-content.cjs` 把 9 个值逐行锁死；改敌人、等级、`power.*` 权重或 `growth.*` 后必须重算并同步表与门禁。`wave1-balance-runner.cjs` 旧的「档间 3~6 倍」判据已改为「严格递增 + 首末 ≥1.3 倍」（EQUIP 三档是同一批怪，只提等级，达不到 3 倍）。

## 5. 世界 Boss 伤害分档字段

`world-boss.json` 每行新增 `damageTierThresholds`（万分比，降序），与既有 `rankDropIds` **一一对应**：

```
[5000, 2000, 1000, 500, 100]  // 50% / 20% / 10% / 5% / 1% of boss.hp
```

服务端当前按**名次**结算（`WorldBossRankSettler`：`rankDropIds[rank-1]`），`@JsonIgnoreProperties(ignoreUnknown=true)` 会忽略新字段，因此本轮零回归。语义：分档阈值是「按伤害占比结算」的备选口径，启用后与名次口径二选一，不可叠加发两份；是否需要启用由 MiniMax 在 E4 评审时定，未启用前契约仍以 `rankDropIds` 为准。

## 6. 擂台配套词条/掉落

- `arena.json` 新增 `botTierBands`（5 档覆盖 `botTier=0..19`，与 `ArenaService` 的 0-based 档位一致）与 `seasonRewardTiers`（3 档，dropId 与 `seasonRewardDropIds` 逐项对齐）。
- `term.json` 新增 18601~18608 共 8 条（424→432），全部被 `arena.json` 的 `nameTerm` 引用，孤立词条门禁通过。
- 掉落仍是上一波已出的 9830~9838；注意 MiniMax 工作树里的 `ArenaDef` Javadoc 还写着旧的 9801/9802/9810~9812，合 main 后要按表更新，别按注释改表。

## 7. guest / device 口径

当前协议与库里**没有 `device` 字段**；`AuthService.login(phone, serverId, guest)` 在 `guest=true` 时每次 `generateGuestPhone()` 随机生成 11 位号码并新建账号，所以冷启必然是新号。这是服务端问题，已转 MiniMax（计划 §七 #5）。内容线确认：契约里**不应**现在就写 `deviceId`——凭空加字段会让客户端与服务端各写一份、口径再度漂移；等 MiniMax 定下「设备号从哪来、与 account 怎么绑定、换机是否继承」后，由其在 `auth.proto` / 契约里落字段，内容线只跟随。
