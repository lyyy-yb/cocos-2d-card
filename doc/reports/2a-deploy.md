# 2a 公网部署复核与归档（E1-1）

- 日期：2026-11-28
- 范围：`8.145.55.171` 上的 game-server（main `ea8010e` / `7cc6139`）+ shared-config 0.20.0
- 执行者：MiniMax（2a 服务端线）
- 状态：**部署通过复核，无需回滚**；复核中发现 1 个服务端缺陷，已定位并修复（**未部署**，见第五节）

> 本报告是**服务端侧独立复核**的归档。模拟器侧的端到端证据在 `phase1-prod-e2e.md`（Claude，14:28 提交）；
> 两份不重复：那份证明"客户端能玩"，这份证明"服务器上跑的确实是 main 那份、配置与数据库都是 0.20.0"。

---

## 一、结论

| 复核项 | 结果 |
| --- | --- |
| 部署物是否为 main 的构建产物 | ✅ sha256 与本地 `serve/game-server/target/game-server.jar` **逐字节一致** |
| 配置是否为 0.20.0 | ✅ 服务器 `shared-config` 16 个文件与本地 main **逐字节一致** |
| Flyway 迁移 | ✅ V13/V14 成功，14 行全 `success=1`，**无失败行** |
| 服务健康 | ✅ `/health` 200 且报 `configVersion=0.20.0 / sqlVersion=14` |
| 公网接口 | ✅ `/health`、`/api/version`、`/api/server/list`、`/api/auth/login`、`/api/ws/ticket` 全 200 |
| 备份是否就位 | ✅ 旧 jar 与旧 shared-config 都在（`*.bak-0.19.0`） |
| 资源占用 | ✅ game-server 230.5MiB / MySQL 375.3MiB / Redis 4.4MiB，系统可用 626MiB，**swap 未动用** |
| 运行时缺陷 | ⚠️ 发现 1 个（空位写成空串 → 开战 500），**已修未部署** |

---

## 二、部署物取证

| 项 | 值 |
| --- | --- |
| 服务器 jar | `/srv/sanguo/app/game-server.jar`，40,617,023 字节，mtime 2026-11-28 14:18:19 |
| jar sha256 | `ccca5647b16bcbfc23f0ef371be606fc24c414fa467548f833b705953bf3bf82` |
| 本地构建产物 | `game-main/serve/game-server/target/game-server.jar`，40,617,023 字节，构建于 2026-11-28 14:17:40 |
| 本地 sha256 | **完全相同** → 线上跑的就是 main 的构建产物，无二次打包、无替换 |
| 旧 jar 备份 | `game-server.jar.bak-0.19.0`，40,488,303 字节，sha256 `08f77925992cdb2a8bf094a8b38d07573c361a6dd70e342b03c00bbc66e19cf5` |
| 旧配置备份 | `shared-config.bak-0.19.0`（132K，含全部 16 个文件） |

启动日志（容器内时区 UTC，CST = UTC+8）：

```
2026-11-28 06:18:48.212 INFO  org.flywaydb.core.FlywayExecutor - Database: jdbc:mysql://mysql:3306/sanguo (MySQL 8.0)
2026-11-28 06:18:48.415 INFO  o.f.core.internal.command.DbMigrate - Migrating schema `sanguo` to version "13 - battle report"
2026-11-28 06:18:48.530 INFO  o.f.core.internal.command.DbMigrate - Migrating schema `sanguo` to version "14 - battle report msec"
2026-11-28 06:18:49.067 INFO  c.g.config.SharedConfigConfiguration - 配置加载完成 dir=/app/shared-config configVersion=0.20.0 clientVersion=0.16.0 minClientVersion=0.1.0 sqlVersion=14 roles=32 skills=79 buffs=37 terms=212
2026-11-28 06:18:51.436 INFO  com.game.GameServerApplication - Started GameServerApplication in 9.092 seconds
```

数据库迁移历史（`flyway_schema_history` 全表 14 行，`success=1`，无失败行）：
V1 init → V12 idem fix（2026-11-27）→ **V13 battle report、V14 battle report msec（2026-11-28 06:18:48）**。

## 三、配置一致性

服务器 `/srv/sanguo/app/shared-config` 与本地 `game-main/shared-config` **16/16 文件 sha256 完全一致**，
包含 `version.json`（`configVersion=0.20.0`）、`const.json`、`role.json`、`skill.json`、`buff.json`、`term.json`、`stage.json` 等。
服务端实际加载条数与表内容一致：**武将 32 / 技能 79 / buff 37 / 词条 212**。

## 四、接口探针

| 接口 | 结果 |
| --- | --- |
| `GET /health` | 200 `{"status":"UP","configVersion":"0.20.0","clientVersion":"0.16.0","sqlVersion":14,"roles":32,"skills":79,"buffs":37,"terms":212}` |
| `GET /api/version` | 200 `{"configVersion":"0.20.0","sqlVersion":14,"minClientVersion":"0.1.0",...}` |
| `GET /api/server/list` | 200 |
| `POST /api/auth/login` | 200 |
| `POST /api/ws/ticket` | 200 |

> `clientTooOld: true` **不是缺陷**：它按**请求参数** `clientVersion` 判（`ConfigVersionGuard#clientTooOld`，不传 = 未上报 = 需热更）。
> 我探针时没带版本号所以为 true；客户端带 `clientVersion=0.16.0` 时为 false。

数据面：`battle_report` 已有 5 行真实战报（模拟器 E2E 打的），`formation` 表 8 行（player 7~14）。

---

## 五、复核发现：空位写成空串 → 开战必崩（服务端缺陷，已修未部署）

### 5.1 现象

容器日志（2026-11-28 06:34:55 UTC = 14:34:55 CST）：

```
ERROR [] com.game.ws.WsCommandRouter - WS cmd 处理失败 cmd=1060 rid=rec-1795847695172-ws-1060-129
java.lang.NumberFormatException: For input string: ""
    at java.base/java.lang.Long.parseLong
    at com.game.biz.LineupService.playerSide(LineupService.java:69)
    at com.game.biz.BattleService.challenge(BattleService.java:90)
    at com.game.ws.WsCommandRouter.challenge(WsCommandRouter.java:284)
```

cmd=1060 就是"挑战关卡"。玩家点开战 → 服务端 500，战斗起不来。

### 5.2 真凶在库里

```
mysql> select player_id, type, slots_json from formation;
player_id  type  slots_json
11         MAIN  ["LORD", "", "", "", "", "", "", "", ""]
12         MAIN  ["LORD", "6", null, null, null, null, null, null, null]
13         MAIN  ["LORD", "7", null, null, null, null, null, null, null]
```

player 11（引导期新号）把空位存成了 **空字符串**，其余玩家存的是 `null`。

### 5.3 根因链（三处，缺一不可）

1. **`FormationService.save`（校验放过、落库没归一）**
   校验时 `cell == null || String.valueOf(cell).isBlank()` → 空串被当"空位"放过；
   但落库那句是 `writeJson(slots)`——**原样写回原始列表**，空串原样进库。
2. **`FormationService.requireBattleReady`（自检把空串当"已填"）**
   只 `if (cell == null) continue;`，空串被计成"这一格有东西"，所以开战自检放行。
3. **`LineupService.playerSide`（解析时炸）**
   同样只跳过 `null`，剩下的空串进 `Long.parseLong(String.valueOf(cell))` → `NumberFormatException`。

同一处还有一颗未爆的雷：**`FormationService.cardUidsOf`** 对非 LORD 的格子同样直接 `parseLong`。

### 5.4 影响面

- 客户端用 `""` 表示空位时，该玩家的"挑战"（cmd 1060）必崩，**且永远打不了关**；新手引导阶段最容易命中。
- 用 `null` 存盘的玩家不受影响（player 12/13/14 正常）。
- 不涉及数据丢失或越权，属可用性缺陷。

### 5.5 修复（分支 `2a-serve-fix`，worktree `game-2a`）

| # | 改动 | 位置 |
| --- | --- | --- |
| 1 | 新增 `normalizeSlots`：空白格（`""` / 全空格）归一成 `null` | `FormationService` |
| 2 | `save()` 落库前归一 → 不再写脏数据 | `FormationService` |
| 3 | `load()` 读出后归一 → **存量脏数据自动治好**，不必手工 UPDATE | `FormationService` |
| 4 | `playerSide` 跳过空白格；非数字格子改抛业务错误（PARAM_INVALID）而不是 500 | `LineupService` |
| 5 | 回归测试 2 条：`blankSlotsAreNormalizedOnSave`、`legacyBlankRowsAreTolerated` | `FormationServiceIntegrationTest` |

验证：`FormationServiceIntegrationTest` **15 条全绿**（含新增 2 条）。

### 5.6 跨线提示（给 Claude / 客户端）

客户端布阵时空位建议发 `null` 而不是 `""`（协议里空位本就有三种写法，服务端已做兜底，但客户端按 `null` 发最省事）。

### 5.7 状态

**修复在 `2a-serve-fix` 分支，未提交、未部署。**
是否随 WorkBuddy 的数值修复（E3）一起刷公网，等用户拍板——合成一次部署比刷两次省事。

---

## 六、回滚预案（本次未触发）

```bash
# 服务器上恢复旧 jar + 旧配置
cd /srv/sanguo/app
cp game-server.jar.bak-0.19.0 game-server.jar
rm -rf shared-config && cp -r shared-config.bak-0.19.0 shared-config
cd /srv/sanguo && docker compose restart game-server
# 校验：/health 应回到 configVersion=0.19.0、sqlVersion=12
```

数据库侧无需回滚：Flyway 只向前，V13/V14 可保留（旧 jar 不认识这两张表，多余列不影响）。

---

## 七、复现方法

```bash
# 服务器侧
ssh -i ~/.ssh/id_ed25519_claude root@8.145.55.171
docker compose -f /srv/sanguo/docker-compose.yml ps
docker logs sanguo-game-server 2>&1 | grep -E "Migrating|配置加载完成|Started"
curl -s http://127.0.0.1:8080/health
sha256sum /srv/sanguo/app/game-server.jar
docker exec sanguo-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" sanguo -e "select version,success from flyway_schema_history order by installed_rank;"'

# 本地侧：确认线上 jar == 本地构建产物
Get-FileHash game-main\serve\game-server\target\game-server.jar -Algorithm SHA256
```

## 八、后续

1. 本次部署动作由用户侧先行完成，本报告按 §7 新口径改为**复核 + 归档**；后续每次 main 合并后按第七节流程刷公网 + 模拟器冒烟，纳入 D5 常规动作。
2. 第五节的缺陷修复待用户决定是否部署；部署后 player 11 的脏数据会被 `load()` 自动归一。
3. WorkBuddy 的数值修复（E3）落地后，公网 `shared-config` 需要再刷一次才生效（配置与 jar 一起走）。

---

## 九、第二轮部署复核（2026-11-29：公网已刷到 `db5b0e1`）

> 第一轮复核的是 `ea8010e`（0.20.0 首刷）。这一轮公网刷到了 `db5b0e1`
> （含第五节的阵容空位修复 + 数值终态），复核两件事：**部署物是不是 main 那份**、
> **修复在公网真的生效吗**。

### 9.1 部署物同源核对（逐条比对，不靠整包哈希）

| 项 | 结果 |
| --- | --- |
| 线上 jar | sha256 `e20e1e8c8b58ec8c52a5781a4318b39dfa1f54f05c9c3bb94e2ae054fb7e347b`，40,617,441 字节，mtime 2026-11-28 16:29:29 |
| 本地构建 | main `28162a1` 现编 `mvn -pl game-server -am package -DskipTests` → 40,617,441 字节 |
| 整包 sha256 | **不同**——jar 内嵌构建时间戳，整包本来就不可复现，所以改用条目级比对 |
| 条目集合 | 线上 287 条 / 本地 287 条，**完全同集合**（无多余、无缺失） |
| 条目内容 | **286 / 287 条字节相同**；唯一不同的是 `BOOT-INF/lib/protocol-0.1.0-SNAPSHOT.jar` |
| 嵌套 protocol jar | 内含 411 条目，**内容零差异**（集合一致），差的只是它自己的 zip 时间戳 |
| 关键类字节码 | `FormationService` / `LineupService` / `BattleService` / `WsCommandRouter` **逐条相同** |
| **结论** | **线上 jar 与当前 main 的服务端代码同源**，第五节的阵容空位修复确实在跑 |

补充一条更硬的证据：`git diff db5b0e1..main -- serve/ shared-config/` **零差异**
（main 之后的提交只动了 `app/assets`、`tools`、`doc`），
所以"部署的是 `db5b0e1`"与"跑的是当前 main 的服务端"就是同一份东西。

### 9.2 配置一致性

服务器 `/srv/sanguo/app/shared-config` 与 main 的 `shared-config/` **16 / 16 文件 sha256 逐字节一致**，
含本轮改过的 `const.json`（def_const=6000）、`skill.json`（HEAL coef）、`buff.json`（502 / 506）。

`/health`：`configVersion=0.20.0 / clientVersion=0.16.0 / sqlVersion=14 / roles=32 / skills=79 / buffs=37 / terms=212`。

### 9.3 阵容空位修复链路 REST 复现（独立复现，不复用 Claude 的号）

链路：游客登录 → player-init → 保存**空串格式**阵容 → 读回 → 挑战关卡 101。

| 步骤 | 结果 |
| --- | --- |
| ① `POST /api/auth/login {guest:true, serverId:1}` | ✅ playerId=17，token 签发 |
| ② `POST /api/player/init {rid, profession:WARRIOR, camp:SHU}` | ✅ code=0，君主 90001，初始人物卡 10001（cardUid=10） |
| ③ `GET /api/card/list` | ✅ 1 张卡 |
| ④ `POST /api/formation/save`，空位传**空字符串** `["LORD","10","","","","","","",""]` | ✅ code=0，**响应 slots 已是 `["LORD","10",null×7]`** |
| ⑤ `GET /api/formation?type=MAIN` | ✅ code=0，读回 `["LORD","10",null×7]`，**空串残留 0** |
| ⑥ `POST /api/battle/challenge {rid, stageId:101, configVersion:0.20.0}` | ✅ code=0，**WIN**，firstClear=true，奖励 元宝+50 / 银两+1000+300 |

**修复前**的第 ⑥ 步必然 500：`LineupService.playerSide` 对空串 `Long.parseLong("")` → `NumberFormatException`
（WS cmd 1060 与 REST `/api/battle/challenge` 是同一个坑）。
现在**落库前归一 + 读出后归一**双保险生效：写进去的是 null，读存量脏数据也会被归一。

### 9.4 本轮结论

第二轮复核**通过**：部署物与 main 同源、配置逐字节一致、阵容空位修复端到端可复现、数值终态已在公网生效。