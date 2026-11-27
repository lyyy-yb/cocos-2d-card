# 0a-3 依赖清理 + CI 门禁 完成报告

> 分支：`0a-server` ｜ 执行：MiniMax ｜ 日期：2026-11-27
> 任务书：`doc/协作任务书-阶段0.md` §1 · 0a-3

## 结论

**完成。** MyBatis-Plus 已彻底移除，默认 profile 改 `db`，
CI 门禁两版脚本（bash / PowerShell）就位并在 Windows 上实跑通过。

门禁第一次跑就抓出一个真问题：删掉 MyBatis-Plus 之后，
它**顺带带进来**的 spring-jdbc 也没了，整个 service 层没有 `JdbcTemplate`。
这正是要门禁的原因——这种依赖是隐形的，人肉 review 看不出来。

---

## 一、依赖清理

| 依赖 | 改前 | 改后 | 说明 |
|---|---|---|---|
| mybatis-plus-spring-boot3-starter | 根 pom 的 dependencyManagement + game-server 依赖 | 全删 | 全仓 0 处使用（grep `mybatis` / `baomidou` = 0 命中） |
| spring-boot-starter-jdbc | 隐式（被 MyBatis-Plus 顺带带入） | **显式声明** | 删掉 MyBatis-Plus 后编译直接失败，必须补 |
| poi / poi-ooxml | 声明在 `tools` 模块，但 tools 一次都没用 | 挪到 `config-pipeline` | 0a-4 真用；留在 tools 只是让每个构建白下一遍 jar |
| spring-boot-starter-data-redis | 保留 | 保留 + 注释标注「P1 启用」 | 会话当前走 session 表，Redis 是多实例下的优化项 |

文件:行号：

- `serve/pom.xml`：删除 mybatis-plus 版本属性与 dependencyManagement 条目；
  新增 `exec-maven-plugin` 版本属性与 pluginManagement 条目（CI 要单独跑 BattleDumpMain）
- `serve/game-server/pom.xml`：删除 mybatis-plus 依赖；新增显式 `spring-boot-starter-jdbc`；
  Redis 依赖加「P1 启用」说明
- `serve/tools/pom.xml`：移除 POI 依赖
- `serve/game-server/src/main/resources/application.yml`：默认 profile `local` → `db`

### 默认 profile 改 db 的理由

`local` profile 明确排除了数据源与 Flyway。拿它当默认值，
就会让人拿着一个假的环境以为数据库通了——而一旦开始写 DAO，
这层假象就会变成线上事故。`local` 保留给「无外部依赖的骨架冒烟」，
用 `--spring.profiles.active=local` 显式切。

---

## 二、CI 门禁

两个脚本，同一套门禁：`scripts/ci.sh`（Git Bash / Linux）与 `scripts/ci.ps1`（Windows）。
任一步失败即 exit 1，后面的步骤不再跑。

| # | 门禁 | 怎么验的 |
|---|---|---|
| 1 | 编译零告警 | javac 的 warning 一条都不许有（按 `.java:行号: warning` 精确匹配，不误伤别的 WARN） |
| 2 | 全量测试 | `mvn clean test`：sim-core + config-loader + config-pipeline + game-server（连真库） |
| 3 | 确定性 | 同 seed 必同结果（DeterminismTest，含在全量测试内） |
| 4 | 对拍正向 | 重新生成战报 → `verify-checksum.mjs`：Java 与 TypeScript 的校验和逐场一致 |
| 5 | 对拍负向 | `verify-negative.mjs`：故意改坏战报，校验脚本必须 FAIL |
| 6 | 配置全表校验 | 启动期 ConfigValidator 全量校验（覆盖在全量测试内） |
| 7 | 版本对齐 | 三版本号规则 VersionAlignmentChecker（覆盖在全量测试内） |
| 8 | 导表幂等 | 重新导出 person/term 后 `git diff --exit-code shared-config` 必须为空（0a-4 加的） |

### 关键设计：对拍必须用刚编出来的代码

脚本先 `mvn -pl tools -am install -DskipTests` 再跑 `BattleDumpMain`：
tools 依赖的 sim-core / config-loader 必须用**刚编出来的**这份。
直接 `exec:java` 会从本地仓库解析依赖——那里躺着的是旧 jar，
对拍会拿旧引擎跟新客户端比，比出个假的「一致」。

### 脚本在 Windows PowerShell 5.1 下的四个坑（都踩过并修好了）

1. **.ps1 必须带 UTF-8 BOM**：没有 BOM 时 PS 5.1 按 GBK 读，
   中文字节被误解码，脚本直接解析失败（`The string is missing the terminator`）。
2. **原生命令往 stderr 写东西会被当成终止性错误**：
   `java -version` 就是写 stderr 的，`$ErrorActionPreference=Stop` 下整个脚本挂掉。
   办法：原生命令期间把偏好放宽成 `Continue`，成功与否只看退出码。
3. **`Select-Object -First N` 会掐死上游进程**：
   管道一停，上游的 java/mvn 被终止，退出码变成 -1，看着像命令失败。
   办法：先把输出收进变量再打印。
4. **`-Dxxx=...` 不加引号会被从点号处切开**：
   PowerShell 把 `-Dexec.mainClass=com.game.X` 切成两半，
   后半截被 Maven 当成生命周期阶段。
   办法：所有 `-D` 参数加引号。

---

## 三、验收结果（逐条对照任务书）

| 任务书验收项 | 结果 | 证据 |
|---|---|---|
| 删 game-server 对 MyBatis-Plus 的依赖（0 处使用） | 通过 | grep `mybatis|baomidou` 全仓 0 命中 |
| 保留 POI（0a-4 真用） | 通过 | POI 挪到 config-pipeline，0a-4 真用上了 |
| Redis starter 保留但注明「P1 启用」 | 通过 | `serve/game-server/pom.xml` 依赖处已注明 |
| 默认 profile 改 `db`，`local` 仅用于骨架冒烟 | 通过 | `application.yml` 的 `spring.profiles.active: db` |
| 写 `scripts/ci.sh`（bash，Git Bash 可跑） | 通过 | 已写；本机 Git Bash 在 `C:\Program Files\Git\bin\bash.exe` |
| 同时产出 `scripts/ci.ps1`（PowerShell 版） | 通过 | 已写并实跑通过 |
| 设置 JAVA_HOME → mvn clean test → 对拍 → 负向 | 通过 | 脚本按此顺序执行 |
| 任一步失败 exit 1 | 通过 | 每步后显式判退出码，`Fail` 里 `exit 1` |
| CI 门禁清单写进 ci.sh 注释 | 通过 | 脚本头部 8 条门禁逐条列出 |
| （可选）Docker 可用则加 Testcontainers | **跳过** | 本机无 docker（`docker` 命令不存在），按任务书 §0 维持「本地 MySQL + db profile」 |

---

## 四、需人工操作清单

无（纯服务端改动）。

## 五、未决问题 / 需要协调的点

1. **本机无 Docker**：0a-3 的 Testcontainers 版集成测试 profile 没做。
   按任务书 §0 的说明维持现状；等有 Docker 的机器再补 `db-test` profile。
2. **CI 依赖本机 MySQL 在跑**：跑 CI 前要确保 MySQL 服务已启动，
   否则第 2 步会红（这是故意的：连不上真库的集成测试结果不算数）。
3. **导表幂等门禁会让「手改 shared-config」直接失败**：
   这是有意的——数值表只由导表产出。要改数值就改 Excel 再导，
   别手改 JSON（0a-4 报告里有说明）。
4. **`git diff` 门禁要求工作区在 CI 时刻是干净的**：
   如果开发机上有未提交的 shared-config 改动，跑 CI 会红，
   先提交或 stash 再跑。
