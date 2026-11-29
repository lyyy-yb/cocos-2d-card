# 邮件发信接口 · 运营令牌鉴权负向测试报告

- 日期：2026-11-29
- 分支：`2a-wave2b`（worktree `E:\youxiworkspace\game-2a-wave2b`，基线 main `33d9b37`）
- 范围：`POST /api/mail/send` 的**过渡性运营令牌鉴权**（阶段 3 GM 系统落地前的临时方案）
- 状态：**15/15 用例通过**（真连本机 MySQL `sanguo`，MockMvc 走真实 HTTP + 真实异常处理）
- 新增测试：`serve/game-server/src/test/java/com/game/biz/MailOpsTokenAuthIntegrationTest.java`

---

## 1. 结论摘要

| 问题 | 结论 |
| --- | --- |
| 未配置令牌时接口是开着还是关着？ | **完全关闭**。带任何令牌（哪怕"看起来是对的"）都回 40300，且一封邮件都不发 |
| 「未配置」与「配置为空串」等价吗？ | **等价**。两者拿到的注入值都是空串，接口都是关闭的（见 §4） |
| 错令牌 / 缺令牌头 / 空串令牌？ | 一律 40300，且 `mail` 表无落库、玩家列表无该邮件、未读数不变 |
| 正确令牌？ | 放行：邮件真的落库、列表里查得到、未读数 +1 |
| 令牌比较能被旁路吗？ | 不能。值层面（大小写 / 首尾空格 / 中间空格 / 多一个字符）全部 40300；头名大小写按 HTTP 规范不敏感（不是漏洞） |
| 越权面 | **存在**：任何登录玩家带对令牌就能发信（`playerId=0` 即全服广播）。这是过渡方案的已知边界，用断言钉住现状，等阶段 3 GM 收口 |

发现的两个问题：**40300 错误码撞号**（§5.1，不在我独占范围，只报告）与
**MailController 类注释过期**（§5.2，已修）。

---

## 2. 鉴权现状口径

实现位置：`serve/game-server/src/main/java/com/game/wave2/mail/MailController.java#send`。

判定顺序（**先鉴权、再登录态、最后才发信**）：

```java
if (opsToken == null || opsToken.isBlank()) {           // 未配置 = 接口关闭
    throw new BizException(ErrorCode.FORBIDDEN, "发信接口未开放（服务器未配置运营令牌）");
}
if (ops == null || !constantTimeEquals(ops, opsToken)) { // 令牌不匹配
    throw new BizException(ErrorCode.FORBIDDEN, "运营令牌无效");
}
AuthService.Session s = session(token);                   // 登录态
```

| # | 场景 | `game.ops-token` | 请求头 `X-Ops-Token` | 错误码 | 邮件是否发出 |
| --- | --- | --- | --- | --- | --- |
| 1 | 未配置令牌 | 属性不存在（注入值为空串） | 任意值 / 不带 | **40300** | **否** |
| 2 | 配置为空串 | `""`（属性存在但为空） | 任意值 | **40300** | **否** |
| 3 | 错令牌 | 已配置 | 错值 | **40300** | **否** |
| 4 | 缺令牌头 | 已配置 | 不带 | **40300** | **否** |
| 5 | 空串令牌 | 已配置 | `""` | **40300** | **否** |
| 6 | 正确令牌 | 已配置 | 正确值 | 0（OK） | **是**（落库 + 列表可见 + 未读 +1） |
| 7 | 越权面 | 已配置 | 正确值 + **普通玩家**登录态 | 0（OK） | **是** ← 过渡方案的已知边界 |

HTTP 状态码恒为 200，业务错误码在响应体的 `code` 字段（与全服其它接口口径一致）。

> 注意第 1 行的判定发生在登录态校验**之前**：所以「未带 `X-Auth-Token` + 未配令牌」回的是
> 40300 而不是 40100。这不影响安全（两条路都是拒绝），但排查时要先看 40300 的 msg
> 区分是「接口未开放」还是「令牌无效」。

---

## 3. 用例清单与实测结果

跑法：

```bash
cd E:\youxiworkspace\game-2a-wave2b\serve
mvn -B test -pl game-server -am -Dtest=MailOpsTokenAuthIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
```

结果：**`Tests run: 15, Failures: 0, Errors: 0, Skipped: 0` — BUILD SUCCESS**
（最终验证那次耗时 59 秒，含 3 个 Spring 上下文启动；首次全量编译那次 2 分 44 秒）。

测试用 3 个上下文覆盖 3 种配置态（`@NestedTestConfiguration(EnclosingConfiguration.OVERRIDE)`
让每个 `@Nested` 用自己的 Spring 上下文）：

| 上下文 | `game.ops-token` | 覆盖用例 |
| --- | --- | --- |
| 外层类 | `ops-token-mail-auth-test`（已配置） | 错令牌 / 缺头 / 空串 / 正确 / 越权面 / 比较旁路 |
| `NotConfigured` | **属性不存在**（未配置） | 未配置 = 接口关闭 |
| `ConfiguredAsEmptyString` | `""`（属性存在但为空） | 配置为空串 = 接口关闭 |

### 3.1 逐条结果

| # | 用例（JUnit 方法名） | 断言 | 实测 |
| --- | --- | --- | --- |
| 1 | `NotConfigured.interfaceIsClosedWhenOpsTokenNotConfigured` | 属性缺失（`env.getProperty` 为 null）→ 注入值为空串；带正确令牌仍 40300；`mail` 表 0 行；列表无该邮件；未读数不变 | ✅ 通过 |
| 2 | `NotConfigured.anyTokenIsRejectedWhenNotConfigured` | 带任意令牌 → 40300 + 不发信 | ✅ 通过 |
| 3 | `ConfiguredAsEmptyString.interfaceIsClosedWhenOpsTokenConfiguredAsEmptyString` | 属性值为空串 → 注入值为空串；带正确令牌 → 40300 + 不发信 | ✅ 通过 |
| 4 | `wrongOpsTokenIsRejectedAndSendsNoMail` | 错令牌 → 40300 + 不发信 | ✅ 通过 |
| 5 | `missingOpsTokenHeaderIsRejectedAndSendsNoMail` | 完全不带 `X-Ops-Token` → 40300 + 不发信 | ✅ 通过 |
| 6 | `emptyOpsTokenIsRejectedAndSendsNoMail` | 空串令牌 → 40300（空串不被当成匹配）+ 不发信 | ✅ 通过 |
| 7 | `correctOpsTokenIsAcceptedAndMailIsSent` | code=0；`data.mailId` 与请求一致；`data.sent=true`；`mail` 表 1 行；列表可见；未读数 +1 | ✅ 通过 |
| 8 | `opsTokenIsInjectedFromSpringProperty` | `env.getProperty("game.ops-token")` == 测试令牌，且控制器注入的字段同值（证明测试属性优先级高于 application.yml） | ✅ 通过 |
| 9 | `ordinaryPlayerWithCorrectOpsTokenCanSend` | **现状钉住**：普通玩家 + 正确令牌 → code=0，邮件真的落库、列表可见 | ✅ 通过（=现状放行，阶段 3 后要改成拒绝） |
| 10 | `headerNameCaseDoesNotBypass` | 头名 `x-ops-token`（小写）+ 正确值 → **放行**（HTTP 头名大小写不敏感，RFC 7230 §3.2） | ✅ 通过 |
| 11 | `tokenValueWithSurroundingWhitespaceIsRejected` | 值首尾各加一个空格 → 40300 + 不发信 | ✅ 通过 |
| 12 | `tokenValueWithInnerWhitespaceIsRejected` | 值中间加空格 → 40300 + 不发信 | ✅ 通过 |
| 13 | `tokenValueWithDifferentCaseIsRejected` | 值全大写 → 40300 + 不发信 | ✅ 通过 |
| 14 | `tokenValueWithExtraCharacterIsRejected` | 值末尾多一个字符 → 40300 + 不发信 | ✅ 通过 |
| 15 | `duplicateOpsTokenHeadersFollowServletSemantics` | 重复头：首个正确 → 放行；首个错误 → 40300 + 不发信 | ✅ 通过 |

### 3.2 「没有发出邮件」怎么证的

只看错误码不够——万一以后有人把「先发信、再鉴权」的顺序写反，错误码照样是 40300，
但全服已经被塞了一封垃圾邮件。所以每条负向用例都做**双重证明**（见测试里的 `assertNoMail`）：

1. **查库**：`SELECT COUNT(*) FROM mail WHERE mail_id = ?` 必须为 **0**；
2. **查列表接口**：真实调 `GET /api/mail/list`（带 `X-Auth-Token`），返回的 `items` 里不能出现
   该 `mailId`，且 `unread` 必须与发信前**完全相同**。

正向用例反着来：`mail` 表必须**有**这一行、列表里**必须查得到**、未读数 **+1**。

---

## 4. 「未配置」与「配置为空串」是否等价

**结论：等价。** 两种配置下接口都是**关闭**的。

依据（实现取值逻辑）：

- 注入点是 `@Value("${game.ops-token:}")`——冒号后是**默认值空串**。属性缺失时拿到的就是空串，
  不可能拿到 null；
- 判定是 `opsToken == null || opsToken.isBlank()`——空串与纯空白都算「没配」。

实测证据（两个独立上下文）：

| 上下文 | `env.getProperty("game.ops-token")` | 控制器注入的 `opsToken` 字段 | 发信结果 |
| --- | --- | --- | --- |
| 未配置 | `null`（属性不存在） | `""` | 40300，不发信 |
| 配置为空串 | `""`（属性存在但值为空） | `""` | 40300，不发信 |

两条路径落到**同一个状态**（注入值都是空串），所以：

> **运维口径**：「服务器忘了配 `GAME_OPS_TOKEN`」与「配了但值是空的」表现完全一样——
> 发信接口一律 40300，报错文案是「发信接口未开放（服务器未配置运营令牌）」。
> 排查时不要去怀疑「配错了」，直接看 `.env` 里 `GAME_OPS_TOKEN` 是不是**没写**或**写成了空值**。

补充：`application-db.yml` 里**没有** `game.ops-token` 这一项，所以本地/测试环境默认就是
「未配置 = 关闭」；生产靠服务器 `.env` 注入 `GAME_OPS_TOKEN`。

---

## 5. 发现的实现问题

### 5.1 【要改，但不在我独占范围】错误码撞号：`FORBIDDEN` 与 `FEATURE_LOCKED` 都是 40300

`serve/game-server/src/main/java/com/game/common/ErrorCode.java`：

```java
FEATURE_LOCKED(40300, "功能未开放"),      // 功能未开放（guide.json）
...
FORBIDDEN(40300, "无权限执行此操作"),      // 运营级接口鉴权失败（本次新增）
```

**问题**：两个语义完全不同的错误码撞在同一个数值上。客户端如果按 `code` 分流
（「40300 = 功能未开放，去提示玩家解锁」），那运营鉴权失败也会弹成「功能未开放」——
运营同学看到的是"功能没开放"，玩家看到的可能也是同一句，排查方向直接跑偏。
这也违反了该文件自己在 `SESSION_KICKED` 上写下的理由（「存在但不属于我」与「查不到」要分开，
否则客户端会做出错误动作）。

**建议修法**（**我没改**：`ErrorCode.java` 不在本任务独占范围）：

- 把 `FORBIDDEN` 改成一个不冲突的码，例如 `40302`（`BATTLE_REPORT_FORBIDDEN` 已占 40301）；
  或
- 若要保留 40300，则把 `FEATURE_LOCKED` 挪走（它面向客户端、影响面更大，**不建议动它**）。

连带影响：客户端已按 40300 做过适配的话，改码要同步客户端；本服务端内部没有按码分支的逻辑，
改动成本低。

### 5.2 【已修】`MailController` 类注释过期（误导性文档）

类头 javadoc 原先写着：

> 「**发信接口的权限**：目前只校验登录态，**没有**运营级鉴权。……上线前必须补管理角色 / 独立运营令牌」

但鉴权**已经补上了**（运营令牌）。留着这段，下一个读代码的人会以为发信接口还裸着。
已改写为当前口径（登录态 + 运营令牌两道门 / 未配置即关闭 / 已知边界与阶段 3 的替换计划），
并指向本测试与本报告。改动只在注释，不动任何逻辑。

### 5.3 观察项（**不是漏洞**，但要知道，别当防护用）

1. **容器会裁剪请求头值的首尾空白**。实现是严格逐字符比较，所以 `" token "` ≠ `"token"`；
   但 RFC 7230 §3.2.4 要求服务端裁剪 OWS，**生产 Tomcat 会裁**——也就是说真实链路上
   `" token "` 与 `"token"` 等价。测试里 MockMvc 不裁剪，所以用例 11 断言的是**实现层**行为。
   这不构成漏洞（攻击者仍必须知道令牌本身），但别把「严格比较」当成防空白绕过的护栏。
2. **重复的 `X-Ops-Token` 头取第一个值**（Servlet 规范：`getHeader` 返回首个值）。
   后附错值顶不掉首个正确值；首个错值则整体被拒（用例 15 已把两种方向都钉住）。
3. **常量时间比较先比长度**：`constantTimeEquals` 里 `a.length() != b.length()` 直接返回 false，
   理论上泄漏令牌长度。令牌长度不是核心秘密，风险很低，记录备查。
4. **令牌不支持热更新**：`@Value` 是启动期注入的，改 `.env` 要重启服务才生效。
5. **令牌不要进访问日志**：令牌走请求头，部分网关/反代默认会记录全部请求头。
   部署时确认网关侧对 `X-Ops-Token` 做脱敏。

---

## 6. 边界与遗留（阶段 3 GM 收口）

**当前的最大遗留就是用例 9 钉住的那条**：过渡方案只认令牌、**不认角色**。
任何登录玩家只要拿到令牌就能发信，`playerId = 0` 更是**全服广播**。
也就是说令牌的保密性 = 全服发信权限的全部安全性。

阶段 3 GM 系统落地后要做三件事：

1. **换掉鉴权**：运营令牌 → 角色 / 权限鉴权（GM 后台 + 权限表）；
2. **改用例 9**：把 `ordinaryPlayerWithCorrectOpsTokenCanSend` 从「断言放行」改成
   「断言 40300 + 没有发出邮件」，并删掉越权面注释；
3. **下线 `game.ops-token`**：配置项、`X-Ops-Token` 请求头、以及 `ErrorCode.FORBIDDEN`
   在发信这条链路上的用法，都要跟着换成新的错误码 / 权限体系。

在那之前，运营令牌必须按**生产密钥**对待：足够长、随机、不进代码库、不进日志、
只发到运维手里，且**知道令牌的人列表要清楚**（他们全都拥有全服发信权）。

---

## 7. 改了什么

| 文件 | 性质 | 说明 |
| --- | --- | --- |
| `serve/game-server/src/test/java/com/game/biz/MailOpsTokenAuthIntegrationTest.java` | 新增 | 15 条负向 / 正向用例，3 个 Spring 上下文 |
| `serve/game-server/src/main/java/com/game/wave2/mail/MailController.java` | 修改 | **仅类头 javadoc**：把「没有运营级鉴权」的过期描述改成当前口径（§5.2），逻辑零改动 |
| `doc/reports/2a-wave2-5-mail鉴权负向测试.md` | 新增 | 本报告 |

**没有动**：`ErrorCode.java`（40300 撞号只报告不改，见 §5.1）、`db/migration/**`、
`shared-config/**`、`protocol/**`、`wave1/**`、`wave2/arena/**`、`wave2/rank/**`、`ws/**`。

---

## 8. 已知的环境噪声（不是本次的问题）

本次跑测期间，另外两个 worker 在**同一个 worktree** 上并行改代码与并行跑 maven，出现过两次
**与本测试无关**的失败，均为并发构建互相踩 `target/` 所致，重跑即过：

- `protocol/target/classes` 被并发重写 → `NoSuchFileException: 错误的类文件`；
- 另一 worker 新增 `protocol/wave1.proto` 后 protoc 重新生成，合成内部类编号变化
  （`net/Mail$MailPushMessage$1` 不再生成），而 `game-server/target/classes` 仍是对旧版
  protocol 编译的 → 运行期 `NoClassDefFoundError: net/Mail$MailPushMessage$1`，
  发信接口回 99999。**这与鉴权逻辑无关**（错误码是 99999 而不是 40300，且只发生在
  「放行」路径上）；等并发构建结束后重跑即恢复全绿。
- `com/game/ws/WsCommandRouter.java` 正在被写入时 javac 读到半截文件 → `找不到符号: 方法 dungeonList(long)`
  （该文件不在本任务独占范围，未做任何改动）。

另外，测试类里有一个**同名顶层类** `MailOpsTokenFixtures`（只放测试令牌常量）：
类上的 `@SpringBootTest(properties=...)` 不能引用本类成员（自己引用自己 = 前向引用），
常量必须放到类外。
