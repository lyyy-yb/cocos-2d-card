# 波 5b 服务端线独立复核报告（WorkBuddy 接手 MiniMax 任务）

- 分支：`2a-wave5b`　基线：main `fb612a5`　日期：2026-11-30
- 背景：MiniMax 在额度耗尽前已把四项任务实现并提交（`a1c5859` / `0bd9636` / `d6b5282` / `eed8168` + merge `92b0c2f`），
  本报告是**接手后的独立复核**：逐行读实现、跑全量回归、按任务书口径验证负向用例，并修正复核中发现的缺陷。

## 1. 四项任务复核结论

| # | 任务 | 复核结论 |
| --- | --- | --- |
| 1 | 聊天/好友 WS 推送（10030~10033） | 实现正确：同服广播（C2）、拉黑双向过滤（F6/N14）、私聊定向、好友申请/结果、离线与写失败降级；8 个推送用例全绿 |
| 2 | WS cmd 迁移 | **发现编号与契约冲突，已修正**（见 §2.1）；修正后 1280~1286 共 7 个 cmd + 3 个写操作，2 个用例覆盖含幂等重放 |
| 3 | GM 系统 schema | `doc/contracts/schema-gm.md` 覆盖六类动作（查询/发奖/封号/活动开关/补单/公告）+ 角色权限 + 审计 + `activity_registry` 关系 + 过渡鉴权；只出单，符合「schema 先于码」 |
| 4 | secondWall 多号统计 | 已改为 12 号比例判据；**报告里「40~50% 胜率」与实测不符，已实测更正**（见 §2.5） |

## 2. 复核发现与修复

### 2.1 【P1，会导致客户端联调失败】好友 cmd 编号与契约相反

契约 `schema-chat-friends.md` §5.3 规定：`1280 申请 / 1281 同意 / 1282 拒绝 / 1283 删除 / 1284 拉黑 / 1285 列表`；
实现却是 `1280 列表 / 1281 收到的申请 / 1282 申请 / 1283 同意 / 1284 拒绝`。

后果：Claude 按契约补 `Cmd.ts` 后，客户端「加好友」会打到服务端的「好友列表」分支——不是报错，是**返回错的数据形状**，
联调时最难查的一类问题。且契约明确「schema 先于码」，应以契约为准。

修复：

```text
1280 friend/request   （申请，rid 必填）
1281 friend/agree     （同意，rid 必填）
1282 friend/reject    （拒绝，rid 必填）
1283 friend/remove    （删除，rid 必填）   ← 本轮补迁移
1284 friend/block     （拉黑，rid 必填）   ← 本轮补迁移
1285 friend/list      （列表，只读）
1286 friend/requests  （收到的申请，只读；契约首版未单列，补位并已回写契约）
```

- `protocol/social.proto` 补 `FriendRemove*` / `FriendBlock*` 消息与注释编号；
- `WsCommandRouter` 新增 `friendRemove` / `friendBlock`（走 `withIdempotency`，失败 release rid）；
- 测试补「删除后列表清空」「拉黑只留一行 BLOCKED 且双向好友被删（F3）」「同 rid 重放不产生第二行」；
- 契约 §5.3 回写 1286 与「1287~1289 保留（解除拉黑/搜索/已发申请仍走 REST）」。

### 2.2 【P2】`ChatService` 注释乱码

推送 catch 处的注释末尾是 `U+FFFD` 替换字符（`落库成功就算发出去了��`）——编码损坏，已改写为完整句子。

### 2.3 【P2】推送组装异常被静默吞掉

`ChatService.pushMessages` 与 `FriendService.pushRequest/pushResult` 的 `catch (Exception)` 只有注释、没有日志：
连接级失败由 `SocialPushService` 记 WARN，但组装/编码异常会**彻底静默**——与本项目「静默错最贵」的教训相悖。
三处均补 `log.warn`（仍不向主流程抛出）。

### 2.4 【P2，热路径性能】世界广播收件人实现每次全表扫描

原实现：

```java
jdbc.queryForList("SELECT id FROM player WHERE server_id = ?", Long.class, serverId); // 该服全部注册玩家
for (Long pid : players) if (!registry.of(pid).isEmpty()) online.add(pid);            // 再过滤在线
```

世界频道是高频接口：每发一条消息就把该服**注册玩家总数**捞一遍，成本随注册量线性增长，而在线人数通常只有几百。
改为从在线集合出发、按 500 一批 `IN` 查询，并在在线为空时直接返回（不查库）：

```java
Set<Long> online = registry.playerIds();
if (online.isEmpty()) return List.of();
// 分批 SELECT id FROM player WHERE server_id = ? AND id IN (?,?,...)
```

语义不变（C2 跨服用例仍绿），成本从 O(注册数) 降为 O(在线数)。

### 2.5 【P3，文档口径失真】secondWall「40~50% 胜率」与实测不符

报告与注释称「403 关三法术 50 级胜率 40%~50%，所以下限取 1/3」，但实测（两轮独立库、各 12 号）：

```text
phys40  = 0/12
mixed35 = 0/12
mixed50 = 11/12   ← 约 92%，不是 40~50%
```

即真实胜率很高，`1/3` 下限是**保守余量**而非贴着波动带——这反而说明判据是稳的
（P(X≤3 | n=12, p≈0.9) < 1e-5，不会假红）。已把注释改为实测数据，避免后人按错误前提调参。

## 3. 回归数据

| 套件 | 结果 |
| --- | --- |
| game-server 全量 | **404 用例，0 失败 0 错误，4 跳过（需 Redis）** |
| config-loader | 85 绿 |
| sim-core | 221 绿 |
| protocol | 2 绿 |
| 社交专项（推送 8 + WS cmd 2 + ChatFriend 6 + Battle 12） | 28 用例，0 失败，1 跳过 |

复现命令：

```bash
cd serve
mvn -B test -pl game-server -Dtest='SocialPushIntegrationTest,SocialWsCmdIntegrationTest' \
  '-Dspring.datasource.url=jdbc:mysql://127.0.0.1:3306/sanguo_w5b2?...'
mvn -B test -pl game-server    # 全量
```

## 4. 遗留与交接

| # | 事项 | 归属 |
| --- | --- | --- |
| A | 客户端 `Cmd.ts` 常量按**修正后**编号补：1280 申请 / 1281 同意 / 1282 拒绝 / 1283 删除 / 1284 拉黑 / 1285 列表 / 1286 申请列表 | Claude |
| B | 客户端重新生成 `net.js`（`social.proto` 本轮新增两条消息） | Claude |
| C | 解除拉黑 / 搜索 / 已发申请仍走 REST（1287~1289 保留） | 后续按需 |
| D | GM schema 评审 → 波 6 实现 | 集成方 |
| E | 公网刷新（V26 + 本轮 jar/config）后核 MySQL 侧 | Claude |
| F | 多实例部署时 `WsSessionRegistry` 是进程内的，世界广播只能覆盖本进程在线玩家；上多实例前需把在线集合挪到 Redis | 阶段 3 基建 |
| G | 服务器健康确认（MiniMax 已做一次，17:39 全绿）；按任务书不做分钟级探测，本轮未重复 | — |

## 5. 结论

四项任务在功能层面已完成且质量高于一般水平（跨服广播、单向拉黑、聊天历史参数顺序三个静默 bug 都是接推送时被用例撞出来的真问题）。
本轮复核补掉一个**会直接导致客户端联调失败**的契约冲突，以及三个可维护性问题；回归全绿，可以进入集成。
