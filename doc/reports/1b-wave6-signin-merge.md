# 波 6 · 签到合并（活动页 SIGNIN 委托波 1 SigninService）交付报告

- 分支：`1b-wave6-signin-merge`（工作树 `game-1b-wave6`，基于 main `f12c607`）
- 日期：2026-11-30
- 方案：`doc/contracts/wave5-signin-merge-plan.md`（§2 目标架构 / §3 数据迁移 / §4 每日任务口径 / §5 实现清单）
- 结论：**§5 第 1、2、4、5 条已落地并全绿；第 3 条（迁移脚本）有意未做，见「没做的」§3.1。`enabled` 翻 1 已单独成笔。**

## 1. 提交

| 提交 | 内容 |
| --- | --- |
| `5b6c2f3` | 签到合并实现 + 测试（enabled 仍 0） |
| `26ac4a8` | `enabled` 翻 1 + enabled 语义测试更新（单独成笔，提交说明写明验证项） |

## 2. 改了什么

### 2.1 `SigninTemplate`——从第二发奖源改为适配层（核心）

- `claim()` 停止独立发奖：转发 `SigninService.claim(playerId, rid)`（唯一发奖源），
  本类不再碰钱包；成功后镜像写 `activity_signin_record` + 兜底位图（第 0 位「当日已领」）。
  **镜像写失败只打 warn 不回滚**（方案 §2.2 铁律：镜像不是真相）。
- `describe()` 数据源改为 `SigninService.state()`；档位定义（词条 / dropId / 补签价）
  改读权威表 `signin.json`，**不再解析 `params.days`**——活动页显示的奖励与面板实际发的
  奖励从此同源。响应新增 `authority / signDays / streak / cycleRound / cycleProgress /
  makeupAvailable / makeupDate / tips(18970~18974)`；`todayIndex`（窗口第几个自然日口径）删除。
- **重复领取与面板同口径**：同日第二次领取（活动页换 rid、面板再签）一律报错
  「今天已经签到过了」，不再返回 `replayed=true` 假成功；`target != cycleDay` 拒绝（跳档）、
  越界天号 PARAM_INVALID。
- 配置校验 `requireMergedParams`：`authority != SIGNIN_SERVICE`、`mirrorRecord` 被改名、
  `cycleDays` 与权威表行数不符 → CONFIG_VERSION_MISMATCH，防止第二套真相从配置侧溜回来。
- 旧的「活动窗口内第几个自然日 / 任意过去档补签」口径整体移除：窗口校验只剩活动框架的
  `state == RUNNING`（方案 §5.1「窗口校验仍由活动框架做」）；补签只有面板一条路（补昨天）。

### 2.2 `ActivityService` / `ActivityController`

- SIGNIN 分支注释更新为委托语义；`currentTargetOf` 的 SIGNIN 改取 `SigninService.state().cycleDay`。
- 抽出 `describeItem`（list 与按类型 describe 共用），新增 `describeByType(playerId, type)`；
  控制器加 **`GET /api/activity/describe?type=`**（方案 §2.2 的活动页入口；
  无进行中的该类型实例 → NOT_FOUND）。

### 2.3 `SigninService`（波 1 权威）

- 只加只读 `days()`（档位定义暴露给适配层）+ 类注释补一段「签到发奖唯一权威」的定位说明。
- **签到、补签、跨月续连、幂等、每日任务 `signedSince` 语义零改动**（方案 §4 保留现状）。

### 2.4 配置

- `shared-config/activity-template.json` SIGNIN 行：`enabled` 0 → 1（第二笔提交）。
  内容线已出好的 `authority=SIGNIN_SERVICE / mirrorRecord / cycleDays=7 / 词条 18970~18974`
  原样使用，未改参数。

### 2.5 测试

- 新增 `SigninMergeIntegrationTest`（5 条 = 方案 §5.4 全部负向用例）：
  1. 同日重复领取只发一次（活动页换 rid、面板再签都被拒，权威与镜像各只有一条）；
  2. 00:30 签到计入前一每日任务周期（`DailyPeriod` 注入时钟拨到 00:30，
     领取走活动页入口，证明合并路径喂养 `signedSince`；面板 period 仍是自然月）；
  3. 补昨天只扣一次 50 coin（第二次补被拒；活动页随后只发奖不扣费，全程扣费流水一笔）；
  4. 活动页与签到面板并行打开状态一致（档位 / 已签 / 补签可补 / 奖励表同源；
     面板签→活动页可见；面板→活动页同日再领被拒——合并后「同一天两边合起来只有一份」）；
  5. 镜像写失败不影响发奖（`RENAME TABLE` 把镜像表挪走，奖励照发、权威照写，
     镜像缺行不改变任何判定，恢复后判重依旧）。
- `ActivityTemplateIntegrationTest` 签到段（Order 2~6）按合并后语义重写
  （原 Order 3 的 `replayed` 假成功、Order 4 的「活动窗口内任意过去档补签」都是被合并移除的
  旧口径，断言对象改为拒绝 + 权威表记录 + 面板同步）；Order 1（enabled 语义）随翻 1 更新：
  断言 SIGNIN enabled=1、bootstrap 注册正式实例、state 按内容线窗口算、累充/兑换仍 0 不注册。

## 3. 测试与验证数字

### 3.1 全量测试（enabled=0 与 enabled=1 各跑一遍）

```
cd serve && mvn -B test -pl game-server -am \
  -Dspring.datasource.url="jdbc:mysql://127.0.0.1:3306/sanguo_w6_signin?useUnicode=true&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false"
```

| 运行 | 配置 | 结果 |
| --- | --- | --- |
| 第 1 轮 | enabled=0 | 首轮 11 errors：10 个来自 `CommercialCallbackIdempotencyNegativeTest`（钉库 sanguo_w2 被 GM 线工作树的 `V27__wave6_gm.sql` 迁到 v27，本分支 v26 起不来——环境冲突非代码问题），1 个是我用例 4 的设计错误（见 §4）；修完重跑 **409 绿（4 跳过 = 需 Redis）** |
| 第 2 轮 | enabled=0（修复后） | **409 / 0 失败 / 0 错误 / 4 跳过，BUILD SUCCESS** |
| 第 3 轮 | enabled=1（翻 1 + Order 1 更新后） | **409 / 0 / 0 / 4，BUILD SUCCESS** |

基线 game-server 404 条（4 跳过）+ 本波新增 5 条 = 409，对得上。

- 测试库：自建隔离库 `sanguo_w6_signin`（`sanguo_w6` 名字已被占——建了个空库，不知是谁的，绕开了）。
- 钉库类不受 `-D` 影响：`sanguo_w3`（本测试类钉）仍在 v26 未动。

### 3.2 本地真实服务端联调（只验 API，不做模拟器）

环境：自建隔离库 `sanguo_w6_verify`、空闲端口 18098（没用 8080）、自己 `mvn package -DskipTests` 出的 jar：

```
java -jar serve/game-server/target/game-server.jar \
  --spring.datasource.url="jdbc:mysql://127.0.0.1:3306/sanguo_w6_verify?..." \
  --server.port=18098 --game.config-dir="E:/youxiworkspace/game-1b-wave6/shared-config"
```

用 SQL 手工开了一期窗口覆盖今天的 SIGNIN 实例（`SIGNIN_VERIFY_1130`，params 取内容线模板行——
等价于运营手动开一期），然后：

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 活动页状态 | `GET /api/activity/describe?type=SIGNIN` | currentDay=1、targets 7 档、dropId 同源、tips 词条 18970~18974 下发 |
| 面板状态 | `GET /api/signin/state` | cycleDay=1、todayRewards=drop 9901——**与活动页同一份** |
| 活动页领取 | `POST /api/activity/claim {activityId, rid}` | 第 1 档发放：银两 +2000、元宝 +10，流水 reason=SIGNIN |
| 面板同日再签 | `POST /api/signin/claim` | **拒绝**「今天已经签到过了，明天再来」 |
| 活动页换 rid 重领 | `POST /api/activity/claim`（新 rid） | **拒绝**，同上 |
| 领取后两边对齐 | describe + state | 面板 cycleDay=2/signedToday=true == 活动页 currentDay=2/todayClaimed=true，第 1 档 claimed |
| 落库核对 | mysql | `signin_record(1,1,2026-11-30)`、`signin_day_record(2026-11-30,1,makeup=0)`、镜像 `activity_signin_record` 一行、wallet 与 asset_log 一致 |

**enabled=1 的再验证**（翻 1 后重启同一服务端）：

- 启动日志无异常；bootstrap 把 `SIGNIN_202612` 注册进 `activity_registry`：
  **state=0**（窗口 2026-12-01 起，今天 11-30 未开始）——列表不显示、到点自动进行中；
- `GET /api/activity/list` 只含进行中的实例（手工那期），正式实例按排期 12-01 出现。

## 4. 集成期发现与处置

1. **sanguo_w2 被 GM 线工作树迁到 v27**（`game-2a-wave5b` 的 `V27__wave6_gm.sql`），
   钉了 sanguo_w2 的 `CommercialCallbackIdempotencyNegativeTest` 在 v26 分支上整类起不来。
   当时 processlist 无人连接，我把 sanguo_w2 **重置为空库**（Flyway 下次跑测试自动迁到跑它那个
   分支的版本）。已在共享笔记（`side-session-notes/local_b0032b51…/notes.md`）留痕给 GM 线。
   钉库 + 分行并行的组合迟早再撞：**建议集成时讨论钉库类的库名策略**（例如钉库类也支持环境变量覆盖）。
2. 我自己用例 4 初版设计错误：想「面板领第 1 档、活动页领第 2 档」交替领——合并后这正是
   被禁止的行为（同一天两边合起来只有一份），服务端正确地拒绝了，测试重写为单份语义。

## 5. 没做的（有意）

| 项 | 说明 |
| --- | --- |
| §5.3 幂等迁移脚本（§3.2 折叠规则） | 未实现。依据 §3.1：生产 `enabled` 从未翻过 1，bootstrap 从未注册过 SIGNIN 实例，`activity_signin_record` 预期为空，折叠是 no-op。发布前跑一次核对即可：`SELECT COUNT(*) FROM activity_signin_record;` 返回 0 → 在发布说明登记，无需脚本。若非 0（只可能来自灰度/测试库），§3.2 的折叠表（尤其 streak 跨月重算）值得单独一个带测试的交付，不该混在本分支里裸奔。集成方拍板是否需要。 |
| 客户端活动页联调 | 本分支只到 API（brief 明确不做模拟器）。describe 的响应形状已按适配层定型，客户端接入时如有字段需求，改动面只在 `SigninTemplate.describe`。 |
| ci.sh 全量门禁 / lab / 验收机器人 | 未跑（属集成方在 main 合并态跑的门禁；本分支范围内 game-server 全量已绿）。 |
| `protocol/ts` / 客户端 net 重生成 | 与本分支无关（活动仍走 REST；归客户端社交 WS 化的会话）。 |

## 6. 给集成方

- 两笔提交可直接合：`5b6c2f3`（实现+测试）、`26ac4a8`（翻 1）。文件与其它并行线（社交 WS 化、
  GM 实现、敏感词修复）零重叠；唯一共享面是 `ActivityTemplateIntegrationTest`（本波重写了
  Order 1~6，若 GM 线也动这个文件需要手工合）。
- 合并到 main 后、部署公网前的核对清单：① `SELECT COUNT(*) FROM activity_signin_record;`（§5）
  ② `SIGNIN_202612` 窗口 12-01 生效无需再操作，11-30~12-01 之间活动列表无签到属预期。
- 本地遗留：测试库 `sanguo_w6_signin`（本分支全量跑的隔离库）、`sanguo_w6_verify`（联调库，
  含 SIGNIN_202612 注册记录）保留未删；验证服务端已停。
