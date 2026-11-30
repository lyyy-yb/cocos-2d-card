# 波 6 服务端线：GM 系统实现

- 分支：`2a-wave5b`（基线 `3cbad99`）
- 日期：2026-11-30
- 结论：**GM 的 8 个接口、双鉴权模式、审计与 12 条负向用例全部落地**；
  GM 专项 23 条 + 既有邮件/商业回归 49 条全绿，`game-server` 编译通过。
- 依据：`doc/contracts/schema-gm.md`（§11 为实现对照）

---

## 1. 结论先行

| 判据 | 结果 |
| --- | --- |
| V27 四表迁移 + 三个内置角色 | ✅ |
| 8 个 GM 端点（PLAYER_QUERY / REWARD / BAN / ACTIVITY / ANNOUNCE / MAIL / MOCK_PAY / RECHARGE） | ✅ |
| `TOKEN` / `ROLE` 双模式，默认 `TOKEN`（线上行为零变化） | ✅ |
| ROLE 下 `X-Ops-Token` 完全失效（不是「两条都过」） | ✅ |
| 每次操作（含被拒）落 `gm_audit` | ✅ |
| 发奖走 `dropId` + `SettleService`，`asset_log` 有 `GM_GRANT` 流水 | ✅ |
| 封号只写 `account.banned_until`，解封置 NULL | ✅ |
| GM 专项测试 | **23/23** |
| 邮件/商业回归（含 TOKEN 模式负向 13 条） | **49/49** |

---

## 2. 交付物

### 2.1 数据库

`V27__wave6_gm.sql`：

| 表 | 用途 | 关键设计 |
| --- | --- | --- |
| `gm_user` | 谁能进后台（账号 + 角色） | `enabled` / `expire_at` 两列控制失效，不用删行 |
| `gm_role` | 角色（CS / OPS / SUPER） | `built_in` 标记内置角色 |
| `gm_role_perm` | 角色 → 操作码 | 加角色只插行，不改代码 |
| `gm_audit` | 操作留痕 | `target_type` + `target_id` 两列；`DATETIME(3)` 排同毫秒顺序 |

内置角色权限：

| 角色 | 权限 |
| --- | --- |
| CS 客服 | `PLAYER_QUERY` `RECHARGE` |
| OPS 运营 | `PLAYER_QUERY` `REWARD` `ACTIVITY` `ANNOUNCE` `MAIL` `RECHARGE` |
| SUPER | 全部 8 个 |

> **封号与模拟发货刻意不给 OPS**：一个断服务、一个伪造支付回调，都该多一道人手门槛。
> 真需要临时开放，加一行 `gm_role_perm` 即可。

`version.json` 的 `sqlVersion` 26 → **27**。

### 2.2 代码（`com.game.gm`）

| 类 | 职责 |
| --- | --- |
| `GmPermission` | 8 个操作码 + 高危判定 |
| `GmAuthService` | 模式解析、401/403 两段判定、`peek()` 供失败路径补 actor |
| `GmAuditService` | `REQUIRES_NEW` 独立事务写审计，入参脱敏，写失败不抛 |
| `GmService` | 8 项业务；发奖 rid 幂等（按操作人分桶） |
| `GmController` | 统一三段式：鉴权 → 高危确认 → 业务 → 审计 |

改造的既有文件：

- `MailController.send`：加 ROLE 分支（`MAIL` 权限接管，绕过令牌与 `mail-send-enabled`），并落审计；
- `CommercialController.mockPay`：加 ROLE 分支（`MOCK_PAY` 权限接管）；
- `CommercialService`：新增 `mockPayAsGm`，只跳过业务开关，其余校验与正式回调同一路径；
- `application.yml`：新增 `game.gm.auth-mode`（默认 `TOKEN`）。

---

## 3. 两个关键设计决定

### 3.1 审计用 `REQUIRES_NEW`

被拒的操作在业务事务里抛异常、外层回滚。审计若跟着回滚，
「谁试图发奖但被拒」这条**最该留的记录**就永远不会有（G-9）。

代价是：成功路径的审计先于业务提交。若业务随后回滚，会留下一条「审计说 OK、业务没生效」。
这个方向的错误比「业务生效但无审计」轻得多——对账时能查、能补。

### 3.2 GM 通道不受业务开关约束

`mail-send-enabled` 与 `mock-pay-enabled` 的本意是「防止测试接口暴露给普通玩家」。
ROLE 模式下，`MAIL` / `MOCK_PAY` 权限本身就是更强的门。
让有权限的人还被业务开关挡住，只会逼人去改配置重启——现场出问题时没人有那个时间。

**但只跳过开关，不跳过任何业务校验**：订单归属、金额比对、状态迁移、发奖幂等全部照旧。

---

## 4. 测试

### 4.1 GM 专项（23 条）

`GmRoleAuthIntegrationTest`（17）：

| 用例 | 断言 |
| --- | --- |
| G-1 没登录 | 40100，且不返回数据 |
| G-2 不在 gm_user | 40302 |
| G-3 CS 发奖 | 40302 **且资产未变** |
| G-4 enabled=0 | 40302 |
| G-5 过期 / 未过期 | 40302 / 放行 |
| G-6 缺 confirm | 40001 **且资产未变** |
| G-7 同 rid 重放 | `asset_log` 只有 1 条 |
| G-8 dropId 不存在 | 参数错 **且资产未变** |
| G-9 被拒 | `gm_audit` +1 且 `result=REJECTED` |
| G-10 ROLE 带对令牌 | 仍 40302 |
| A5 发奖 | coin +50，`GM_GRANT` 流水 1 条，审计 OK |
| A6 封号/解封 | `banned_until` 写入→NULL，玩家行仍在 |
| 封号缺 confirm | 40001 且 `banned_until` 不变 |
| CS 查玩家 | 200，档案带钱包 |
| A1 无授权 | 40302 |
| G-12 审计不可删 | 反射检查无 delete/update 方法 |

`GmTokenModeIntegrationTest`（6）：模式解析、G-11（TOKEN 下角色表不生效）、
无令牌仍关闭、错令牌拒绝、过渡期发奖能力不缩水、被拒也落审计。

### 4.2 回归（49 条）

| 测试 | 条数 | 结果 |
| --- | --- | --- |
| `MailOpsTokenAuthIntegrationTest` | 15 | ✅ |
| `MailIntegrationTest` | 13 | ✅ |
| `CommercialIntegrationTest` | 11 | ✅ |
| `CommercialCallbackIdempotencyNegativeTest` | 10 | ✅ |

> `MailOpsTokenAuthIntegrationTest` 里那条「普通玩家带对令牌也能发信」的现状钉住仍然通过——
> 因为默认 `auth-mode=TOKEN`，线上行为没变。**切到 ROLE 后这条要反过来断言**，
> 文件里的注释已经写明。

### 4.3 数据库隔离

测试跑在独立库 **`sanguo_w6`**（不动 `sanguo` / 既有波次库），Flyway 首次启动建表到 V27。

---

## 5. 切换 ROLE 的操作顺序（给运维）

**顺序不能反**：先建人，再切模式。反了就是「后台没人进得去」。

```sql
-- 1) 给运营开 OPS，给超管开 SUPER（account_id 从 account 表查）
INSERT INTO gm_user (account_id, role_id, enabled, created_by)
VALUES (12345, 2, 1, 0), (67890, 3, 1, 0);

-- 2) 验证：这几个人能用 /api/gm/player 查到人
-- 3) 改配置并重启
--    GAME_GM_AUTH_MODE=ROLE
```

切完之后：

- `X-Ops-Token` 立即失效，仍在用旧脚本的人会被 403；
- 下线旧脚本，并在部署 README 注明。

---

## 6. 与内容线的合并注意

本分支只改了 `shared-config/version.json` 的两行（`sqlVersion` + `note`）；
内容线（`2c-wave5b`）改的是同文件的 `tables.*.rows`。

**合并 `version.json` 时两侧都要保留**：

```json
"sqlVersion": 27,
"tables": { "chapter": {"rows": 15}, "stage": {"rows": 45}, ... }
```

其余文件无重叠（服务端线在 `serve/**`，内容线在 `config-excel/**` + `shared-config/*.json`）。

合并后需重跑：

1. `mvn -o -pl config-loader test`（85 条，含 `noOrphanTerms`）；
2. `node lab/runners/run-all.cjs`（19 个 runner）；
3. GM 专项 23 条 + `AcceptanceTest`（内容线新增两墙需服务端扩 `wall-index` 枚举，暂不纳入）。

---

## 7. 未做 / 待办

| # | 事项 | 归属 |
| --- | --- | --- |
| 1 | GM 后台界面 | 客户端线（阶段 3） |
| 2 | 审计留存期 / 归档策略 | 用户拍板 |
| 3 | IP 白名单是否启用 | 用户拍板 |
| 4 | 单操作频率上限（Redis 计数） | 未实现，优先级低于切 ROLE |
| 5 | A6 的端到端「封号后登录被拒」用例 | 跟随 `PlaytimeGuardService` 补 |
| 6 | `AcceptanceTest` 扩 `wall-index` 枚举（0..3 → 0..5） | 服务端，配合内容线两处新墙 |
| 7 | 多实例部署时 `gm_user` 缓存一致性 | 当前每次查库，无缓存，暂无问题 |

---

## 8. 复现

```bash
# 建隔离库
mysql -uroot -h127.0.0.1 -e "CREATE DATABASE IF NOT EXISTS sanguo_w6 DEFAULT CHARACTER SET utf8mb4;"

# GM 专项 + 回归
cd serve
SPRING_DATASOURCE_URL='jdbc:mysql://127.0.0.1:3306/sanguo_w6?useUnicode=true&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false' \
  mvn -o -pl game-server test \
  -Dtest='GmRoleAuthIntegrationTest,GmTokenModeIntegrationTest,MailOpsTokenAuthIntegrationTest,MailIntegrationTest,CommercialIntegrationTest,CommercialCallbackIdempotencyNegativeTest'
```

---

## 9. 合并验证记录（已完成）

临时工作树 `game-w6-merge`（分支 `w6-merge-check`）从 `2a-wave5b` 起，合入 `2c-wave5b`，
合并提交 `cdc285f`。**冲突只有 `shared-config/version.json` 一处**，两行：

| 行 | 处理 |
| --- | --- |
| `note` | 两侧共存不同波次条目，按时间线拼接：波5b → 波 6（服务端线）→ 波 6（内容线） |
| `tables.term.rows` | 取内容线 `1091`（波5b 的 825 已被波 6 覆盖），并修正服务端线丢失的缩进 |

合并后实测（均在合并树内跑）：

| 验证 | 结果 |
| --- | --- |
| `mvn -o -pl config-loader test` | 85/85（12+4+6+63） |
| `node lab/runners/run-all.cjs` | 19/19 |
| `mvn -o -pl game-server test` | **427 条 / 0 失败 / 4 跳过**（3 条 Redis 降级 + 1 条聊天冷却） |

### 9.1 合并暴露的四个跨线断点

服务端全量首次跑出 4 条红，全部是「断言写死旧数据」，已在本分支 `53ec3c4` 修掉，
**同一套断言在旧数据（30 关 / 139 技能）与新数据（45 关 / 207 技能）下都绿**：

| 用例 | 红的原因 | 改法 |
| --- | --- | --- |
| `BattleServiceIntegrationTest.stageListProgress` | 写死 30 关 ID 列表 | 取 `SharedConfig.stagesInOrder()` |
| `SkillAssemblerIntegrationTest.allSkillsConvert` | 写死 `skill.json` 139 行 | 与 `config.skills().size()` 相等 + 下界 139 |
| `ChatFriendIntegrationTest.sensitiveAndCooldown` | 样本词 `POLITICAL_RISK_001` 在波5b 真词库里不存在 | 从 `dict/sensitive-words.txt` 现取第一条真词 |
| `ActivityTemplateIntegrationTest.enabledZeroTemplatesAreNotRegistered` | `sanguo_w3` 是长期复用真库，`SIGNIN_202612` 留着历史实例行 | 先清残留，再断言 `ensureRegistered()` 返回 0 且仍查无实例 |

第 4 条在**服务端线基线单独跑也红**（与本合并无关），属测试卫生问题：
`ActivityTemplateBootstrap` 的 `enabled=0` 跳过逻辑本身正确，是断言依赖了
「库里从来没出现过这个 activity_id」这一无法保证的前提。

### 9.2 合并后仍未消除的差异（已知、非阻塞）

- `AcceptanceTest` 的 `wall-index` 枚举仍是 0..3，内容线新增 1203/1503 两面墙后
  共 6 面——该用例不在本次合并的默认跑集内，扩枚举仍是待办（见 §7 #6）。
- 新建工作树不带 `protocol/node_modules`（gitignore），`parity` runner 会报
  `MODULE_NOT_FOUND: protobufjs/minimal`。属环境准备，不是代码问题：
  复制一份 `protocol/node_modules` 即绿。

