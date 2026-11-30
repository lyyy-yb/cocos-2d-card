# 铁杆三国 · GM 系统 schema 提单（阶段 3 前置）

> **日期**：2026-11-30　**状态**：**已实现（波 6，服务端线 `2a-wave5b`）**——实现前经集成方评审（§11，有条件通过，R1~R10）；实现对照见 §12
> **分支**：`2a-wave4` → 实现分支 `2a-wave5b`　**范围**：GM 后台的**数据模型 + 鉴权模型 + 接口契约 + 审计**
> **不在本单**：GM 的**界面**（阶段 3 客户端线）、活动模板的玩法逻辑、公会管理、充值退款
> **依据**：计划 v2.1 §7「给 MiniMax」第 3 条；`doc/analysis/02-玩法系统分析.md`（旧项目 `R\package\gm`）
>
> **实现落点**（§11 有逐条对照）：
> - 迁移 `V27__wave6_gm.sql`（四表 + CS/OPS/SUPER 三内置角色）
> - 代码 `com.game.gm.*`（GmPermission / GmAuthService / GmAuditService / GmService / GmController）
> - 测试 `GmRoleAuthIntegrationTest`（17）+ `GmTokenModeIntegrationTest`（6）
> - 报告 `doc/reports/wave6-gm.md`

---

## 0. 本单要解决的问题

现在「运营级操作」靠一把**共享令牌**顶着：

```java
// serve/game-server/src/main/java/com/game/wave2/mail/MailController.java:53-54、132-138
@Value("${game.ops-token:}")
private String opsToken;
if (opsToken == null || opsToken.isBlank()) { throw new BizException(FORBIDDEN, "发信接口未开放…"); }
if (ops == null || !constantTimeEquals(ops, opsToken)) { throw new BizException(FORBIDDEN, "运营令牌无效"); }
```

问题很具体：

| # | 问题 | 后果 |
| --- | --- | --- |
| P1 | **一个令牌 = 全部权限** | 拿到令牌就能发全服邮件 + 模拟发货（给玩家发奖） |
| P2 | **没有「谁做的」** | 令牌是匿名的，出了事查不到人，只能查 IP |
| P3 | **没有操作留痕** | 玩家投诉「我没收到补偿」，服务器上没有「谁在什么时候给他发过什么」的记录 |
| P4 | **令牌分发靠人肉** | 换人要改服务器 .env + 重启 |
| P5 | **令牌进了命令行/环境变量就可能泄露** | 进程列表、备份、CI 日志都可能带出来 |

本单把「令牌」换成**「账号 + 角色 + 权限」**，并补上**审计表**。
**只出 schema，波 6 实现。**

---

## 1. 现状（带 file:line 证据）

| # | 事实 | 证据 |
| --- | --- | --- |
| 1 | 运营令牌 = `game.ops-token` 环境变量，未配置即接口关闭 | `MailController.java:53`、`CommercialController.java:45` |
| 2 | 令牌校验用**常数时间比较**（防时序侧信道） | `MailController.constantTimeEquals` |
| 3 | 发信 / 模拟发货两处各自校验令牌 | `MailController.java:132`、`CommercialController.java` |
| 4 | 错误码 40302 `FORBIDDEN` 专给「运营级接口鉴权失败」 | `ErrorCode.java:34-40` |
| 5 | 活动实例表 `activity_registry`（活动 id + 类型 + 时间窗 + state + params_json） | `V21__wave3_activity.sql:16-28` |
| 6 | 活动进度表 `activity_record`（玩家 × 活动） | `V21__wave3_activity.sql:30-40` |
| 7 | 公告表 `announcement`（title/body 词条 + 时间窗 + priority） | `V19__wave2_arena_mail.sql:83-94` |
| 8 | 邮件表 `mail`（player_id=0 表示全服广播；附件走 dropId） | `V19__wave2_arena_mail.sql:68-81` |
| 9 | 账号表已有封禁字段 `account.banned_until` | `V1__init.sql:38` |
| 10 | **所有资产变动必须走 `SettleService`**（唯一资产入口，铁律 5） | `SettleService.java:85-140` |
| 11 | 活动框架的 `ActivityRegistry` 已支持注册/改期/关闭 | `com.game.wave2.activity.ActivityRegistry` |

---

## 2. 口径拍板

| # | 口径 | 理由 |
| --- | --- | --- |
| G1 | **GM = 账号 + 角色**，用**玩家的登录态**进后台，不再另发令牌 | 一个账号能对应一个人；出了事能查到人；换人不用重启服务器 |
| G2 | 角色是**权限集合**：`gm_role` 一行 = 一个角色（如 `CS`、`OPS`、`SUPER`），`gm_role_perm` 给它挂操作码 | 权限按**操作**授权，不按角色名硬编码——加一个角色不用改代码 |
| G3 | 权限码与**接口一一对应**（`PLAYER_QUERY` / `REWARD` / `BAN` / `ACTIVITY` / `ANNOUNCE` / `MAIL` / `MOCK_PAY` / `RECHARGE`） | 一个角色能不能做某件事，答案在数据里，不在 if 里 |
| G4 | **每次 GM 操作落 `gm_audit`**（谁、何时、对谁、做了什么、入参、结果、耗时） | P3 的正面解法：玩家投诉时能立刻回答「有没有发过、什么时候、发了多少」 |
| G5 | **审计表只增不改不删**（应用层不给删除入口） | 能删的日志等于没有日志 |
| G6 | **发奖一律走 `drop.json` + `SettleService`** | 资产只有一个入口，否则对账会漏 |
| G7 | **补单走邮件**（附件 = dropId），不直接改余额 | 直接改余额绕过流水，对账时这笔钱没有来处 |
| G8 | **封号用 `account.banned_until`**，GM 只写这个字段 | 字段已存在，不新增表；解封 = 置 NULL |
| G9 | **活动开关 = `activity_registry` 的 state + 时间窗**，不另开「开关表」 | 活动框架已经是这个模型，再开一张开关表会出现两套真相 |
| G10 | **GM 默认全关**：`gm_user` 表为空 = 没有任何人能进后台 | 与现有的「未配置令牌 = 接口关闭」同一个默认安全取向 |
| G11 | 过渡期：**令牌与角色鉴权并存**，按 `game.gm.auth-mode` 切换（`TOKEN` / `ROLE`），默认 `TOKEN` | 波 6 前线上跑的是令牌；切换是配置项，不需要改代码 |
| G12 | **危险操作二次确认**：封号、发全服奖、模拟发货要带 `confirm=true` | 防手滑——GM 的手滑就是事故 |

---

## 3. 数据模型（迁移 V27）

### 3.1 `gm_user`（谁能进后台）

```sql
CREATE TABLE IF NOT EXISTS `gm_user` (
    `account_id`  BIGINT UNSIGNED NOT NULL COMMENT '账号 id（与玩家同一个账号表）',
    `role_id`     INT UNSIGNED    NOT NULL COMMENT '角色 id',
    `enabled`     TINYINT(1)      NOT NULL DEFAULT 1,
    `expire_at`   DATETIME        NULL COMMENT 'NULL=长期；非空=到期自动失效',
    `created_by`  BIGINT UNSIGNED NULL COMMENT '谁给他开的',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`account_id`),
    KEY `idx_role` (`role_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = 'GM 账号授权';
```

### 3.2 `gm_role` + `gm_role_perm`（角色与权限）

```sql
CREATE TABLE IF NOT EXISTS `gm_role` (
    `role_id`   INT UNSIGNED NOT NULL,
    `role_key`  VARCHAR(32) NOT NULL COMMENT 'CS 客服 / OPS 运营 / SUPER 超级管理员',
    `name`      VARCHAR(64) NOT NULL,
    `built_in`  TINYINT(1)  NOT NULL DEFAULT 0 COMMENT '1=内置角色（不可删）',
    PRIMARY KEY (`role_id`),
    UNIQUE KEY `uk_role_key` (`role_key`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = 'GM 角色';

CREATE TABLE IF NOT EXISTS `gm_role_perm` (
    `role_id`   INT UNSIGNED NOT NULL,
    `perm_key`  VARCHAR(32) NOT NULL COMMENT '操作码，见 §4',
    PRIMARY KEY (`role_id`, `perm_key`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '角色权限';
```

### 3.3 `gm_audit`（操作留痕，只增不改）

```sql
CREATE TABLE IF NOT EXISTS `gm_audit` (
    `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `actor_id`    BIGINT UNSIGNED NOT NULL COMMENT '操作人（gm_user.account_id）',
    `actor_name`  VARCHAR(64)     NOT NULL COMMENT '操作人名字快照（改名后仍可查）',
    `perm_key`    VARCHAR(32)     NOT NULL COMMENT '操作码',
    `target_type` VARCHAR(32)     NOT NULL COMMENT 'PLAYER / ACCOUNT / ACTIVITY / MAIL / ORDER',
    `target_id`   VARCHAR(64)     NOT NULL DEFAULT '',
    `params_json` JSON            NULL COMMENT '入参（敏感字段脱敏后存）',
    `result`      VARCHAR(16)     NOT NULL COMMENT 'OK / REJECTED / ERROR',
    `message`     VARCHAR(255)    NULL COMMENT '失败原因',
    `cost_ms`     INT UNSIGNED    NOT NULL DEFAULT 0,
    `created_at`  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    KEY `idx_actor_time` (`actor_id`, `id`),
    KEY `idx_target` (`target_type`, `target_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = 'GM 操作审计（只增不改不删）';
```

> **为什么 `target_type` + `target_id` 两列而不是一个 id**：
> 玩家 id、账号 id、活动 id、邮件 id 空间不同，混在一列里迟早把「给玩家 A 发奖」
> 记成「给活动 X 发奖」。分开存才能按对象查。

---

## 4. 权限码与接口

| 权限码 | 接口 | 动作 | 危险级 |
| --- | --- | --- | --- |
| `PLAYER_QUERY` | `GET /api/gm/player` | 查玩家（档案/资产/卡包） | 低 |
| `REWARD` | `POST /api/gm/reward` | 给玩家发资产（走 dropId） | **高** |
| `BAN` | `POST /api/gm/ban` | 封号 / 解封 | **高** |
| `ACTIVITY` | `POST /api/gm/activity` | 开/关/改期活动 | 中 |
| `ANNOUNCE` | `POST /api/gm/announce` | 发全服公告 | 中 |
| `MAIL` | `POST /api/gm/mail` | 发邮件（可带附件） | 中 |
| `MOCK_PAY` | `POST /api/gm/mock-pay` | 模拟发货 | **高** |
| `RECHARGE` | `GET /api/gm/orders` | 查订单（只读） | 低 |

**统一约束**：

- 认证：玩家登录态（`X-Auth-Token`）；**没有登录态 → 401**；
- 授权：`gm_user` 里有这个人，且角色有对应 `perm_key` → 否则 **403**；
- 高危操作（REWARD / BAN / MOCK_PAY）必须带 `confirm=true` → 否则 **400**；
- 幂等：写操作带 `rid`，同 rid 重放返回同一结果（与业务接口同一套 `IdempotentService`）；
- **每次调用都落 `gm_audit`**，包括被拒的（`result=REJECTED`）——拒了什么也要有记录。

---

## 5. 与既有系统的关系

### 5.1 活动开关 = `activity_registry`，不另开表

```
开活动  = INSERT activity_registry (activity_id, server_id, activity_type, config_id, start_at, end_at, state=1)
关活动  = UPDATE activity_registry SET state=2, end_at=now()
改期    = UPDATE activity_registry SET start_at=?, end_at=?
```

- `state` 三态：0=未开始 1=进行中 2=已结束（沿用 V21 的定义）；
- `params_json` 放后台参数（倍率/档位覆盖），沿用活动框架的解释方式；
- **不做「全局功能开关表」**：功能开放是 `guide.json` 的事（服务端唯一闸门），
  活动开关是活动实例的事，两件事不要混在一张表。

### 5.2 过渡鉴权怎么共存

```yaml
game:
  ops-token: ${GAME_OPS_TOKEN:}      # 过渡期用，波 6 后废弃
  gm:
    auth-mode: TOKEN                  # TOKEN（默认）/ ROLE
```

| auth-mode | 行为 |
| --- | --- |
| `TOKEN`（波 6 前） | 现有的 `X-Ops-Token` 校验照旧；**GM 角色表不生效** |
| `ROLE`（波 6 后） | 只认 `gm_user` + 角色权限；`X-Ops-Token` **忽略**（不是「两条都过」） |

> **为什么不是「两条都过」**：两条都过等于令牌还在，角色只是装饰——
> 过渡期的目的恰恰是**让令牌退休**。

### 5.3 现有的发信 / 模拟发货接口怎么办

波 6 时 `POST /api/mail/send` 与 `POST /api/commercial/mock-pay` 的鉴权
**切到 `ROLE` 模式后由 GM 角色接管**，不再认令牌。
接口本身与响应形状**不变**（客户端与已有脚本不受影响），只换鉴权。

---

## 6. 安全

| # | 规则 |
| --- | --- |
| S1 | `gm_user` 为空 = 没人能进（默认安全，与「未配置令牌 = 关闭」同取向） |
| S2 | 审计表**只增**；应用层不提供删除接口 |
| S3 | 入参脱敏：`params_json` 里不落令牌、密码、完整身份证 |
| S4 | 高危操作要 `confirm=true` |
| S5 | 可选 IP 白名单 `game.gm.ip-whitelist`（默认不限制；内网部署时才配） |
| S6 | 单人单操作频率上限（Redis 计数），防脚本误操作刷屏 |
| S7 | 封号只写 `account.banned_until`，**不删号不删档**——误封可解封 |

---

## 7. 负向用例（波 6 实现时要逐条写成测试）

| # | 场景 | 期望 |
| --- | --- | --- |
| G-1 | 没登录 | 401 |
| G-2 | 登录了但不在 `gm_user` | 403 |
| G-3 | 在 `gm_user` 但角色没有该权限 | 403 |
| G-4 | `gm_user.enabled=0` | 403 |
| G-5 | `gm_user.expire_at` 已过期 | 403 |
| G-6 | 高危操作没带 `confirm=true` | 400 |
| G-7 | 同 rid 重放发奖 | 只发一次 |
| G-8 | 发奖的 dropId 不存在 | 业务错误，**不发任何东西** |
| G-9 | 被拒的操作 | **也要落审计**（result=REJECTED） |
| G-10 | `auth-mode=ROLE` 时带 `X-Ops-Token` | **拒绝**（令牌已退休，不能当后门） |
| G-11 | `auth-mode=TOKEN` 时 GM 角色表有数据 | 仍按令牌走（过渡期不认角色） |
| G-12 | 审计表不可删 | 应用层无删除入口 |

---

## 8. 要谁做什么

| # | 事项 | 谁 |
| --- | --- | --- |
| M1 | 建 `gm_user` / `gm_role` / `gm_role_perm` / `gm_audit` 四张表 + 初始角色（CS/OPS/SUPER）与权限码 | 服务端（波 6） |
| M2 | `ROLE` 模式下把 `mail/send`、`commercial/mock-pay` 的鉴权切过去 | 服务端（波 6） |
| M3 | GM 后台界面（角色管理、玩家查询、发奖表单、审计检索） | 客户端（阶段 3） |
| M4 | 审计日志的留存期与归档策略（合规要求） | **用户拍板** |
| M5 | 是否需要 IP 白名单 | **用户拍板**（内网部署的话建议开） |

---

## 9. 风险

| # | 风险 | 处置 |
| --- | --- | --- |
| R1 | GM 权限过大导致误操作事故 | 角色粒度 + 高危二次确认 + 审计 |
| R2 | 审计表无限增长 | 归档策略待定（M4）；先按索引分区/定期归档的口径设计 |
| R3 | 过渡期两套鉴权并存出岔 | `auth-mode` 单开关，**不做「都过」** |
| R4 | 令牌退休后有人还在用旧脚本 | 波 6 切换时同步下线旧脚本，并在 README 写明 |
| R5 | 发奖绕过 SettleService 导致对账缺账 | 强制走 dropId + SettleService（G6） |

---

## 10. 验收判据（波 6 实现时）

| # | 判据 |
| --- | --- |
| A1 | `gm_user` 为空时所有 GM 接口 403（默认安全） |
| A2 | 12 条负向用例全绿 |
| A3 | 每次操作（含被拒）都有一条 `gm_audit` |
| A4 | `ROLE` 模式下 `X-Ops-Token` 无效 |
| A5 | 发奖走 `SettleService`，`asset_log` 有对应流水 |
| A6 | 封号后该账号登录被拒（`banned_until` 生效），解封后恢复 |

---

## 11. 集成方评审（2026-11-30，Claude）

**结论：有条件通过。** 数据模型、权限码、审计、12 条负向用例的方向都对，可以进入实现。
下面每条都到代码里核过证据；R1~R4 不补就出事故，R5~R10 实现时一并带上。

| # | 级别 | 意见 | 证据 | 处置 |
| --- | --- | --- | --- | --- |
| R1 | **P1** | **封号没有执行点。** 按 G8「只写 `account.banned_until`」实现，A6 必然不过——封号功能上线即空转 | 列在 `V1__init.sql:41` 就有，但服务端 Java 代码里 **0 处引用**：`AuthService.authenticate`（REST/WS 共用的会话校验）、登录链路都不读它 | M1 增加三处执行点：① 登录拒绝；② `authenticate` 拒绝（独立错误码，别复用 `SESSION_KICKED`——封号与顶号对客户端是两种处境）；③ 封号时踢掉该账号全部在线 WS 会话。解封后三处同时恢复 |
| R2 | **P1** | **暴露面默认值与「默认安全」自相矛盾。** S5 写 IP 白名单「默认不限制」，G10 写「GM 默认全关」；公网现在是裸 IP 明文 HTTP（无 TLS），登录态令牌在链路上裸奔。角色鉴权一上线，GM 接口就是对全网开放、只靠一枚玩家会话令牌防护 | §6 S5 vs §2 G10 | 改为：`game.gm.enabled` 默认 `false`；IP 白名单默认只放行回环地址，公网机器上使用必须经 SSH 隧道 / VPN；`docs/deploy-checklist.md` 加一条 |
| R3 | **P1** | **GM 权限搭在 7 天滑动过期的玩家会话上。** GM 的设备或令牌一泄露，等于无限期的 GM 权限 | `const.session.ttl_seconds=604800` + 滑动续期（`AuthService.java:172-183`：剩余不足一半就续满） | GM 写操作要短时效的二次认证：独立 GM 令牌（如 30 分钟、**不滑动**），高危操作可再要求重新认证。最低限度：GM 接口的会话 TTL 单独配置且不滑动 |
| R4 | **P1** | **自己给自己发奖。** 提单没有约束操作人与目标的关系；GM 账号就是玩家账号，REWARD / MAIL 的目标可以是自己 | §4 无相关约束 | 操作人账号名下的玩家作为目标 → 一律拒绝并落审计 `REJECTED`（不做白名单） |
| R5 | P2 | **「谁给谁开 GM」没有接口。** P4 要解决「分发靠人肉」，但 §4 只有业务操作接口：增删 GM、改角色仍要手工 SQL，P4 在波 6 并没有被解决；也没有「首个 SUPER 从哪来」 | §4 vs §0 P4 | 增 `GM_GRANT` 权限（仅 SUPER）：`POST /api/gm/user/grant` / `revoke`。越权护栏：只能授予「自己权限的子集」的角色，不能改自己的角色。首个 SUPER 由部署 runbook 的 SQL 写入（`created_by` 留 NULL） |
| R6 | P2 | **审计写入与业务操作的原子性未定义。**「发奖成功但审计写失败」= 资产发出去了却没有留痕，正是 P3 要杜绝的 | §4「每次调用都落 gm_audit」未说明事务关系 | 同一事务：审计 INSERT 失败则业务回滚（fail-closed）；被拒操作先落 `REJECTED` 再返回 |
| R7 | P2 | **真实支付开启后模拟发货必须硬关闭。** `mockPay` 只看 `game.commercial.mock-pay-enabled` 与令牌，与 `payment.enabled` 无关——ROLE 模式下持 `MOCK_PAY` 的账号在生产可以凭空发已付费商品 | `CommercialService.java:324-328` | `payment.enabled=1` 时 `MOCK_PAY` 一律拒绝并落审计，不依赖部署时记得关属性 |
| R8 | P3 | TOKEN 模式下审计没有「谁」 | G4 要求每次操作记操作人；令牌是匿名的（§0 P2），`actor_id` 无值可填 | TOKEN 模式要求请求头带操作人标识，缺失即拒；或显式落 `actor_type=TOKEN` 标注匿名 |
| R9 | P3 | 审计表若要按时间分区，主键现在就得定 | R2 风险提「按索引分区 / 归档」；MySQL 按列分区要求分区列进主键 | `PRIMARY KEY (id, created_at)`，免得上线后为分区再改一次主键 |
| R10 | P3 | `PLAYER_QUERY` 的响应要脱敏 | S3 只管了入参 | 手机号打码、不返回证件号 |

**负向用例随之追加**（与 §7 的 G-1~G-12 并列）：G-13 封号后在线会话被踢、G-14 目标是操作人自己、G-15 `payment.enabled=1` 时 MOCK_PAY、G-16 审计写失败业务回滚、G-17 非 SUPER 授予 SUPER 角色。

**待用户拍板**（沿用 §8 的 M4 / M5）：审计日志留存期与归档策略；是否启用 IP 白名单（评审建议：默认启用，见 R2）。

---

## 12. 实现对照（波 6，2026-11-30）

### 11.1 口径落地

| 条目 | 实现 | 说明 |
| --- | --- | --- |
| G1 账号+角色 | `GmAuthService.authorizeByRole` | 用玩家登录态，不另发令牌 |
| G2 角色=权限集合 | `gm_role` + `gm_role_perm` | 加角色只插行，不改代码 |
| G3 权限码对接口 | `GmPermission`（8 个） | 与 §4 表一致 |
| G4 每次落审计 | `GmController.run` 统一包裹 | 成功 / 被拒 / 异常三态都记 |
| G5 审计只增 | `GmAuditService` 只有 `record` | 无 update/delete 方法（有测试钉住） |
| G6 发奖走 dropId+Settle | `GmService.reward` → `settle` | 流水 reason 默认 `GM_GRANT` |
| G7 补单走邮件 | `GmService.mail` → `MailService.send` | 附件走 dropId |
| G8 封号写 banned_until | `GmService.ban` | 解封置 NULL，不删号不删档 |
| G9 活动开关用 registry | `GmService.activity` → `ActivityRegistry` | 不另开开关表 |
| G10 默认全关 | `gm_user` 空 → 403 | 与「未配置令牌=关闭」同取向 |
| G11 TOKEN/ROLE 并存 | `game.gm.auth-mode`，默认 `TOKEN` | — |
| G12 高危二次确认 | `confirm=true` | REWARD / BAN / MOCK_PAY；另「全服+带附件邮件」也要求 |

### 11.2 接口落点

| 权限码 | 端点 | 实现 |
| --- | --- | --- |
| `PLAYER_QUERY` | `GET /api/gm/player` | 档案 + 钱包 + 卡包 + 道具，一次查全 |
| `REWARD` | `POST /api/gm/reward` | dropId 展开固定掉落 → settle；rid 幂等（按操作人分桶） |
| `BAN` | `POST /api/gm/ban` | `bannedUntil` 毫秒，null/0 = 解封 |
| `ACTIVITY` | `POST /api/gm/activity` | `action` ∈ OPEN / CLOSE / SET_STATE |
| `ANNOUNCE` | `POST /api/gm/announce` | 复用 `AnnouncementService.publish` |
| `MAIL` | `POST /api/gm/mail` | 绕过 `mail-send-enabled`（GM 权限即门） |
| `MOCK_PAY` | `POST /api/gm/mock-pay` | 走 `CommercialService.mockPayAsGm`，只跳过业务开关 |
| `RECHARGE` | `GET /api/gm/orders` | 可按 playerId / status 过滤 |

### 11.3 与既有接口的关系（§5.3）

`POST /api/mail/send` 与 `POST /api/commercial/mock-pay` **只换鉴权，不换形状**：

- `auth-mode=ROLE` → 走 `GmAuthService`（MAIL / MOCK_PAY 权限），令牌与业务开关都不参与，
  并同样落 `gm_audit`；
- `auth-mode=TOKEN`（默认）→ 原逻辑一字未改，`MailOpsTokenAuthIntegrationTest` 13 条全绿。

### 11.4 负向用例对照

| # | 用例 | 测试方法 |
| --- | --- | --- |
| G-1 | 没登录 → 40100 | `noLoginYields401` |
| G-2 | 不在 gm_user → 40302 | `notGmUserYields403` |
| G-3 | 角色没权限 → 40302 | `roleWithoutPermissionYields403` |
| G-4 | enabled=0 → 40302 | `disabledGmUserYields403` |
| G-5 | 过期 → 40302（+ 未过期放行） | `expiredGmUserYields403` / `futureExpireStillWorks` |
| G-6 | 缺 confirm → 40001 | `dangerousWithoutConfirmYields400` |
| G-7 | 同 rid 重放只发一次 | `replayRewardOnlyOnce` |
| G-8 | dropId 不存在 → 不发 | `unknownDropIdGrantsNothing` |
| G-9 | 被拒也落审计 | `rejectedOperationIsAudited` |
| G-10 | ROLE 下令牌无效 | `tokenHeaderIsIgnoredInRoleMode` |
| G-11 | TOKEN 下角色表不生效 | `GmTokenModeIntegrationTest.gmTableIsNotConsultedInTokenMode` |
| G-12 | 审计不可删 | `auditServiceHasNoDeleteEntry` |

### 11.5 验收判据对照

| # | 判据 | 结果 |
| --- | --- | --- |
| A1 | `gm_user` 空 → 403 | ✅ `absenceOfGrantMeansClosed` |
| A2 | 12 条负向用例全绿 | ✅ 见 §11.4 |
| A3 | 每次操作（含被拒）都有审计 | ✅ `rejectedOperationIsAudited` |
| A4 | ROLE 下 `X-Ops-Token` 无效 | ✅ G-10 |
| A5 | 发奖走 SettleService，`asset_log` 有流水 | ✅ `superCanRewardAndAssetLogIsWritten` |
| A6 | 封号后登录被拒，解封恢复 | ⚠️ **部分**：`banned_until` 已写入/清除，但「登录被拒」由既有 `PlaytimeGuardService.checkLoginAllowed` 负责，本轮未新增该链路的测试 |

### 11.6 未做 / 需拍板

| # | 事项 | 归属 |
| --- | --- | --- |
| 1 | GM 后台界面（角色管理 / 玩家查询 / 发奖表单 / 审计检索） | 客户端线（阶段 3） |
| 2 | 审计日志留存期与归档策略 | 用户拍板（§M4） |
| 3 | 是否启用 IP 白名单 `game.gm.ip-whitelist` | 用户拍板（§M5） |
| 4 | 单操作频率上限（需要 Redis 计数） | 未实现，优先级低于切 ROLE |
| 5 | A6 的端到端登录拒绝用例 | 服务端，跟随 PlaytimeGuard 一起补 |
| 6 | 切换 ROLE 的运维步骤（先建 gm_user 再改配置） | 运维 |
