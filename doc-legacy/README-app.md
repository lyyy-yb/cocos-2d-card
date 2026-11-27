# 三国·放置卡牌 — 工程说明

竖屏 2D 放置·卡牌手游，对标《闪烁之光》《放置三国》《百龙霸业》。
题材为**三国**，主线按《三国演义》剧情推进，人物形象以演义为准，出处标注（演义/正史/虚构）为工程必填项。
**九宫格**布阵（≤5 张卡 + 1 张君主卡）；魏/蜀/吴/神/魔 阵营加成，每个单位只算一个阵营，魂卡与君主由玩家选阵营。
四职业（武将/谋士/辅助/护卫），所有卡统一 4 技能槽（常规 2 主动 + 2 被动）；同一人物可有多版本卡（如蜀/神/魂赵云）。
君主卡链接一张人物卡取等级与职业，消耗原始卡习得技能、按职业与槽位装配，无星级（自由加点代替）。
国内发行，官网包 + TapTap，免费下载 + 内购（支付开关默认关，需版号、实名认证、防沉迷）；单服起步、逻辑服架构可随时开新服。
安卓单端（APK），服务端 Java 权威计算，客户端 Cocos Creator 只做表现。

里程碑：M0 地基 → M1 战斗内核 → M2 养成 → M3 主线闭环 → **M4 MVP 出包** → M5 天梯/公会/公会战 → M6 皮肤/专属武器/战马 → M7 跨服/节日活动/合服。

---

## 文档索引

| 文档 | 内容 |
|---|---|
| [doc/00_项目总计划.md](../doc/00_项目总计划.md) | 定位、**已拍板决策**、系统清单、**九宫格阵型**、**君主系统**、**阵营**、**区服**、演义主线、M0~M7 里程碑、合规门槛、**人物规范** |
| [doc/01_技术架构.md](../doc/01_技术架构.md) | 拓扑、目录结构、确定性战斗、战报协议、配置管线、服务端模块、客户端分层、一致性门禁 |
| [doc/02_数据模型与数值.md](../doc/02_数据模型与数值.md) | 伤害/战力公式、成长曲线、核心表结构、配置表字段、数值迭代方法 |
| [doc/03_里程碑与风险.md](../doc/03_里程碑与风险.md) | 各阶段任务与验收、**当前进度**、风险登记表、质量门禁 |
| [doc/04_服务端开发计划.md](../doc/04_服务端开发计划.md) | **参考项目调研结论**、对现有设计的 5 处微调、S0~S8 分阶段服务端任务、分里程碑配置表预算、接口清单 |

---

## 技术栈

- **客户端**：Cocos Creator 3.8.x + TypeScript，2D，竖屏 750×1334，静态立绘 + 通用特效
- **服务端**：Java 17 + Spring Boot 3.2.5 + MySQL 8 + Redis 7
- **构建**：Maven 多模块 + Flyway
- **配置**：Excel（唯一数据源）→ 导表 → `shared-config` JSON，双端共用同一份，带版本号

---

## 全项目铁律

1. **战斗只算一次，在服务端。** 客户端永不计算伤害、永不决定掉落。
2. **数值只有一个来源。** 配置表是唯一真相，代码里不许写死数值。
3. **确定性优先。** 模拟器无并发、无浮点、无 Map 迭代顺序依赖；同 seed 必同结果。
4. **客户端只做表现。** 网络层只认协议，不认业务逻辑。
5. **资产只由 settle 改。** 所有给玩家加减资源的地方走唯一结算入口 + rid 幂等。
6. **配置版本不一致就不开打。** 服务端与客户端配置版本不同，绝不静默降级。
7. **每次改动可回滚。** 数据库只做向前兼容的迁移。
8. **文案走词条表。** 数值表里不出现字面量文案。
9. **配置表按里程碑分预算（MVP ≤ 18 张）。** 新表必须写理由，节日活动只用通用模板。
10. **玩家数据从第一天带 `server_id`。** 单服起步，随时可开新服。

---

## 当前状态（2026-10-15）

**M0 服务端完成、客户端未开工；M1 服务端引擎主体完成。** 逐项进度以 [00 §4.1 / §4.2](../doc/00_项目总计划.md) 为准，
交付细节见 [04 §9](../doc/04_服务端开发计划.md)。

| 模块 | 已交付 |
|---|---|
| `sim-core` | 确定性引擎（满值制 CTB、定点数）、物法防、`SkillExecutor` 6 触发 × 6 效果、Buff 挂载/生效/到期、九宫格 9 种目标类型、免死、战报 + FNV-1a checksum |
| `config-loader` | 8 张表严格加载 + 全表校验（阵营档位 / 君主模板 / 物法防 / 词条 / person 拆分等门禁均有负向测试）、三版本号对齐校验 |
| `game-server` | 统一协议与错误码、配置版本闸门、Flyway V1~V6 + `sqlVersion` 启动校验、登录/会话/顶号/实名 mock、rid 幂等、`SettleService` 唯一资产入口、敏感词、防沉迷、埋点、玩家初始化（卡牌实例 + 君主卡）、九宫格阵容、阵营加成快照、`SkillAssembler` |
| `tools` | Java ↔ TypeScript checksum 对拍（9 场 + 负向）、物法防配平批量验证 |
| `shared-config` | 11 张表：person 10 / role 17（10 武将 + 4 君主模板 + 3 小兵）/ skill 41 / buff 14 / camp 15 / term 145 / const 34 / chapter 1 / stage 3 / drop 4 |

**S3 首个切片已通**：第 1 章 3 关可打，`POST /api/battle/challenge` 返回战报并结算，`GET /api/stage/list` 返回进度。

**客户端已接通**（Cocos 3.8.8，见 [app/README.md](../app/README.md)）：web-mobile 构建在浏览器里跑通登录 → 建君主 → 五 Tab → 推关 → 战报播放，战报 checksum 客户端重算一致。

**Android 已出包**：`app/build/android/publish/debug/sanguo-debug.apk`（22 MB），步骤见 app/README「Android 出包」。

**第 3、4 章 + 第二道墙**：「官渡决战」考阵容——全物理阵容战力够也打不过，结算页提示「多带谋士 / 辅助」。

**抽卡**：常驻池单抽 / 十连、90 抽保底、十连必出 ★5、概率公示；抽到的卡一键布阵上场（同人物去重、按职业前后排）。

**第 2 章 + 战力 + 升级**：新号在「三英战吕布」前失败、结算页提示战力差，去「武将」升级后通关（Android 模拟器实测）。
已知问题：等级成长过平，墙附近胜负受运气影响较大（见 02 §2.5、03 R18）。

**挂机 / 体力恢复 / 扫荡**：离线收益（封顶 12 小时）、快速挂机（每日 3 次免费）、体力每 6 分钟 +1、已通关关卡一次扫荡最多 10 次（模拟器实测，截图 `doc/screens/idle-sweep.png`）。

**剧情对白 + 主线任务**：第 1~4 章 10 段对白（关前 / 首通后，可跳过）；15 个主线任务串起推关、养成、招募、挂机、扫荡与两道墙（模拟器实测，截图 `doc/screens/plot.png`、`main-task.png`）。

**功能开放 + 新手引导**：挂机、升级、招募、扫荡、快速挂机随通关逐个开放，开放时弹引导，未开放时显示预告；服务端各入口拦截（截图 `doc/screens/guide-unlock.png`、`guide-locked.png`）。M3 功能已齐，待做整条新手路线的验收实测。

**M3 验收通过**（2026-10-15，[05](../doc/05_M3验收报告.md)）：验收机器人照主线 + 引导玩新号，24 个号第一道墙全部首战失败、卡 3~12 小时，第二道墙 22/24 首战失败、卡 3~24 小时，全程 0.9~3.6 天（游戏内）；为此下调了初始资源、招募与快速挂机移到第一道墙之后、第 4 章敌人等级抬高。

**M0 验收通过**：APK 在 Android 14 模拟器上实测登录 → 建君主 → 五 Tab → 推关 → 结算全通。

**未完成（按优先级）**：确认时间设计口径 → 真机补测 →
治疗队偏强（03 R19）→ Excel 导表工具 → Redis 会话。

> 工程已纳入 git（2026-10-15），尚未配置远程仓库。

**全量测试 238 项全绿**（sim-core 59 + config-loader 69 + game-server 真库集成 110）。

当前版本：`configVersion=0.18.0`、`clientVersion=0.14.0`、`minClientVersion=0.1.0`、`sqlVersion=11`。

---

## 常用命令

```powershell
# 环境：本机 JAVA_HOME 若指向已不存在的 D 盘，先修正（用户级变量改完需新开终端）
$env:JAVA_HOME='C:\Program Files\Eclipse Adoptium\jdk-17.0.17.10-hotspot'
Set-Location E:\youxi\sanguo\serve

mvn test                              # 全量测试（227 项：sim-core 59 + 配置 66 + 真库集成 102）
mvn -DskipTests package               # 打包，出 game-server\target\game-server.jar（改完代码要重新打包才进 jar）
mvn -q -DskipTests install            # 装到本地仓库（tools 需要用到 sim-core）

# 注意：改过 .java 之后 test-compile 可能误报「Nothing to compile」，
# 此时加 clean 才能看到真实的编译错误：mvn clean test

# 启动 A：local profile，不依赖 MySQL/Redis（骨架验收用）
Set-Location game-server
java -jar target\game-server.jar --game.config-dir=E:/youxi/sanguo/shared-config

# 启动 B：db profile，连本机 MySQL，自动跑 Flyway 迁移并校验 sqlVersion
#   （集成测试也走这个 profile，所以 MySQL 必须开着）
java -jar target\game-server.jar --spring.profiles.active=db --game.config-dir=E:/youxi/sanguo/shared-config
# 健康检查应显示 configVersion / clientVersion / sqlVersion / roles / skills / buffs / terms
Invoke-WebRequest -Uri http://localhost:8080/health -UseBasicParsing | Select-Object -Expand Content

# 跨语言校验和对拍
mvn -q -pl tools dependency:build-classpath "-Dmdep.outputFile=tools\cp.txt"
$cp = Get-Content tools\cp.txt -Raw -Encoding UTF8      # 必须 UTF8，中文用户名会乱码
java -cp "tools\target\classes;$cp" com.game.tools.BattleDumpMain E:\youxi\sanguo\build E:\youxi\sanguo\shared-config
node serve\tools\verify-checksum.mjs E:\youxi\sanguo\build\battle-report.json
```

---

## 目录

```
.
├─ app/            Cocos 3.8.8 客户端工程（直接用 Dashboard 打开该目录）
├─ serve/          Java 服务端（Maven 多模块）
│  ├─ sim-core/       确定性战斗模拟器（零依赖）
│  ├─ config-loader/  配置加载与校验（含版本对齐校验）
│  ├─ tools/          导表工具、批量模拟、跨语言对拍
│  └─ game-server/    Spring Boot 应用
├─ shared-config/  配置 JSON（前后端共用）
│  ├─ version.json           三版本号 + 各表行数
│  ├─ version-baseline.json  上次定稿版本快照（构建期对齐校验用）
│  ├─ dict/                  敏感词库等词典文件（缺失即启动失败）
│  └─ person/role/skill/buff/camp/term/const  人物、数值、阵营、词条与常量表
├─ build/          对拍样例等临时产物
├─ doc/            规划文档
└─ readme/         本文件
```