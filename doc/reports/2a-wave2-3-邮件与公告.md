# 波 2 邮件与公告（mail）服务端交付报告

- 日期：2026-11-29
- 分支：`2a-wave2`（worktree `E:\youxiworkspace\game-2a-wave2`）
- 契约：`doc/contracts/wave2-arena-mail-rank.md` §3（号段、幂等、推送口径按契约实现，未改口径）
- 状态：**已实现 + 真库集成测试通过**（13/13）

---

## 1. 做了什么

波 2 三个玩法里的「邮件与公告」服务端落地：系统邮件（补偿 / 活动奖励 / 充值回执）、
带附件的**幂等领奖**、全服公告，以及两条 WS 推送。

### 文件清单

| 文件 | 性质 | 说明 |
| --- | --- | --- |
| `protocol/mail.proto` | 新增 | 邮件 / 公告的 proto 契约（含两条推送消息） |
| `serve/game-server/src/main/java/com/game/wave2/mail/MailDef.java` | 新增 | cmd 号段、业务口径常量、时区；说明「本轮不引入邮件配置表」的理由 |
| `serve/game-server/src/main/java/com/game/wave2/mail/MailService.java` | 新增 | 发信 / 列表 / 未读数 / 幂等领附件 / 标记已读 |
| `serve/game-server/src/main/java/com/game/wave2/mail/AnnouncementService.java` | 新增 | 有效公告列表、发布公告 + 推送 |
| `serve/game-server/src/main/java/com/game/wave2/mail/MailPushService.java` | 新增 | WS 推送发送（cmd 10020 / 10021）与「谁在线」判定 |
| `serve/game-server/src/main/java/com/game/wave2/mail/MailController.java` | 新增 | 5 个 REST 接口 |
| `serve/game-server/src/main/java/com/game/ws/WsCommandRouter.java` | 修改 | 邮件 5 个 cmd 的路由 + 推送帧构造（两个 case） |
| `serve/game-server/src/test/java/com/game/biz/MailIntegrationTest.java` | 新增 | 真连本机 MySQL 的集成测试，13 个用例 |
| `doc/reports/2a-wave2-3-邮件与公告.md` | 新增 | 本报告 |

**没有动**：`db/migration/**`（V19 由契约方给好，未新增迁移）、`shared-config/**`、
既有 `protocol/*.proto`、`WsCmd.java`、`wave1/**`、`wave2/rank/**`。

---

## 2. 接口清单

### REST

| cmd | REST | 请求体 | 返回 |
| --- | --- | --- | --- |
| 1220 | `GET /api/mail/list?limit=&offset=` | — | `{items[], unread, total}`，每行含 `mailId/titleTerm/bodyTerm/dropId/expireAt/isRead/claimed/createdAt/rewards` |
| 1221 | `POST /api/mail/claim` | `{rid, mailId}` | `{mailId, rewards[], balances{}, claimed, replayed}` |
| 1222 | `POST /api/mail/read` | `{mailId}` | `{mailId, isRead, unread}` |
| 1223 | `GET /api/announcement/list` | — | `{items[]}`，每行含 `announceId/titleTerm/bodyTerm/priority/startAt/endAt` |
| 1224 | `POST /api/mail/send` | `{playerId?, serverId?, titleTerm, bodyTerm, dropId?, expireAt?, mailId?}` | `{mailId, playerId, broadcast, sent, duplicated}` |

- `expireAt` 支持毫秒时间戳或 `yyyy-MM-ddTHH:mm:ss`（缺省 = 永久）。
- `playerId = 0` 是全服广播；`mailId` 缺省由服务端生成（同时是幂等键）。
- 列表分页：`limit` 默认 50、上限 200，`offset` 默认 0；`unread` 是**全量**未读数，不是当页的。

### WS（cmd ≥ 10000 的推送）

| cmd | 消息 | 内容 |
| --- | --- | --- |
| 10020 | `net.Mail.MailPushMessage` | `mailId / titleTerm / bodyTerm / hasAttachment / unread / createdAt` |
| 10021 | `net.Mail.AnnouncePushMessage` | `announceId / titleTerm / bodyTerm / priority / startAt / endAt` |

WS 请求通道同样支持 1220~1224（`WsCommandRouter` 已加路由），业务逻辑与 REST **完全同一套**，
客户端在两条通道之间切换不用改数据形状。

### cmd 号段

| 号段 | 用途 | 来源 |
| --- | --- | --- |
| 1220~1224 | 邮件 / 公告请求 | `WsCmd.MAIL_BASE`（1220）起，见 `MailDef` |
| 10020 | 推送：新邮件 | `WsCmd.PUSH_WAVE2_BASE`（10020） |
| 10021 | 推送：全服公告 | `WsCmd.PUSH_WAVE2_BASE + 1` |

> **给 WsCmd 维护者的诉求**（我没改 `WsCmd.java`，按边界）：
> 1. `WsCmd` 里补 `MAIL_LIST=1220 / MAIL_CLAIM=1221 / MAIL_READ=1222 / ANNOUNCEMENT_LIST=1223 / MAIL_SEND=1224`；
> 2. 补 `PUSH_MAIL_NEW=10020 / PUSH_ANNOUNCEMENT=10021`；
> 3. `doc/reports/0a-5-cmd-分配表.md` 的号段表补这 7 行（rank 那几行已经补了）。
>
> 现在这些常量放在 `com.game.wave2.mail.MailDef`（派生自 `WsCmd.MAIL_BASE` / `PUSH_WAVE2_BASE`），
> 号段本身与契约一致，只是常量位置不同。

---

## 3. 幂等设计：为什么是「主键 + rid」两层

两层各管一件事，缺一不可：

### 第 1 层：业务层 —— 同一封邮件只能领一次

- `mail` 表主键 `(mail_id, player_id)`：**同一封邮件对同一玩家只有一行**。
  领取状态（`claimed`）就存这一行上，没有第二份「领奖记录表」。
- 领取动作是一条条件更新：

  ```sql
  UPDATE mail SET claimed = 1, is_read = 1
  WHERE mail_id = ? AND player_id = ? AND claimed = 0
  ```

  **靠影响行数**判断「是不是我领的」：=1 才发奖，=0 说明别人（或上一次请求）已经领过，走回放。
  不做「先查再改」——那两步之间会被并发插进来，两个人各领一份。

**这里要跟契约的说法对齐一下**：契约写的是「主键 `(player_id, mail_id)` 天然防重领」。
单靠主键其实拦不住——邮件行在**发信时**就已经存在了，主键冲突拦不住第二次领取。
真正把状态钉死的是 `claimed` 标志位（只允许 0 → 1 迁移一次）。
主键的作用是「同一封邮件对同一玩家只有一行、状态唯一」，与 `claimed` 合起来才是「只能领一次」。
实现按这个口径做的，行为与契约一致，表述更准确。

### 第 2 层：请求层 —— 同一 `rid` 返回同一份结果

- `IdempotentService`，键是 `(player_id, rid)`（不是 `(rid, endpoint)`——沿用现有实现）。
- 领奖接口 `rid` 必填；同 `rid` 重放**原样回放**上次的响应体（字节级一致）。
- 业务失败必须 `release`：否则这个 rid 被占死，客户端再也重试不了。
  实测：领奖失败后同一个 rid 换一封正常邮件还能用（测试用例 `failedClaimReleasesRid`）。

### 两层的分工

| 场景 | 靠哪层 |
| --- | --- |
| 同一 rid 重发（弱网重试） | rid 层：回放同一份响应，资产不变 |
| 换个 rid 再领同一封 | `claimed` 层：回放同一份业务结果，**不发第二次奖** |
| 两个客户端并发领同一封 | `claimed` 层：条件更新，影响行数只有一个人是 1 |
| 发奖脚本重跑 / 运营重发 | 主键：同一 `mail_id` 不再插第二行（`duplicated=true`） |

### 为什么 rid 层放在服务层而不是控制器

波 1 的玩法（`TaskController` / `ActivityBoxController`）是把 rid 层放在控制器。
本轮按任务书要求放在 `MailService.claim` 里，好处是**服务层自洽**：谁调 `claim` 都自带幂等，
不必每个调用方都记得包一层；而且「同 rid 返回同一份结果」可以在服务层直接断言，不用起 HTTP。
业务失败时服务层 `release`，语义与控制器方案一致。

---

## 4. 推送口径：推不达不算丢，列表是真相

- 发信**立刻**推：本人推送（cmd 10020）；`player_id=0` 的广播推给该服**在线**连接（cmd 10020）。
- 公告**发布且当下生效**时推（cmd 10021）；还没生效的公告不推（推过去客户端会弹一条现在还不能看的公告）。
- **推送失败只记日志，不影响发信**：邮件已经落库，客户端重连后靠 `GET /api/mail/list` 的未读数兜底。
  「推不达」不等于「邮件丢了」——列表接口才是真相，推送只是快了一步的红点。
- 广播推送逐人计算未读数（每个人的未读数不一样），所以 `MailPushMessage.unread` 是**收件人自己**的数。
- 断线重连的客户端：拉列表拿未读数，红点会补上。

### 广播邮件的状态怎么记

`player_id = 0` 那一行是**广播本体**（标题、正文、附件、到期时间）。
每个玩家与这封邮件的交互状态（已读 / 已领）记在**本人行** `(mail_id, player_id)` 上，
玩家第一次读或领时才落这一行。列表按 `mail_id` 归一（本人行优先，没有本人行就用广播行），
所以一封广播邮件在每个人的列表里都只出现一行，且各人互不影响
（测试用例 `broadcastClaimIsPerPlayer`：A 领了，B 看到的仍是未领）。

### 依赖绕环的做法（要 ws 包维护者知道）

推送发送没有直接用 `WsFrameHandler.sendPush`：那会形成
`MailService → MailPushService → WsFrameHandler → WsCommandRouter → MailService` 的 Bean 环，Spring 直接起不来。
所以：`MailPushService` 只依赖 `WsSessionRegistry`（无依赖的叶子），
发帧用 `WsCommandRouter.pushFrame(cmd, body)`（**静态**方法，不构成 Bean 依赖）。
代价是发帧那几行与 `WsFrameHandler` 里那份重复——**建议 ws 包后续抽一个公共发帧工具类**，
两边都调它（这是 ws 包的改动，本轮没做）。

---

## 5. 测试实测结果行

真连本机 MySQL（`sanguo`，root 空密码，`@ActiveProfiles("db")`），未起 Redis。

```
mvn -B -pl game-server '-Dtest=WsGatewayIntegrationTest,MailIntegrationTest' test
[INFO] Tests run: 13, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 15.03 s -- in com.game.biz.MailIntegrationTest
[INFO] Tests run: 13, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 5.468 s -- in com.game.biz.WsGatewayIntegrationTest
[INFO] Tests run: 26, Failures: 0, Errors: 0, Skipped: 0
[INFO] BUILD SUCCESS
```

覆盖的任务书要求项（13 个用例）：

| # | 要求 | 用例 | 结果 |
| --- | --- | --- | --- |
| 1 | 发信 → 列表能查到、未读数 +1 | `sentMailShowsUpInListAndBumpsUnread` | ✅ 未读数按前后差值 +1（共享库里有别的广播邮件，所以断言用差值不用绝对值） |
| 2 | 领附件：奖励到账 | `claimGrantsAttachment` | ✅ 银两 / 元宝各按 dropId 的量到账，`mail.claimed=1` |
| 3 | 重复领同一封 → 幂等 | `secondClaimDoesNotGrantTwice` | ✅ `replayed=true`，余额与 `claimed` 都不再变 |
| 4 | 同一 rid 重放 → 同一份结果 | `sameRidReplaysSameResult` | ✅ 两次响应 JSON **完全相等**，资产不变 |
| 5 | 已过期 → 列表不出现、领奖被拒 | `expiredMailIsHiddenAndClaimRejected` | ✅ 列表里查不到，报错含「过期」，`claimed` 仍为 0 |
| 6 | 广播邮件 → 所有玩家都能看到 | `broadcastMailVisibleToEveryPlayer` | ✅ A、B 都能在自己的列表里看到 |
| 7 | 公告只返回有效期内的 | `announcementListOnlyReturnsEffectiveOnes` | ✅ 生效中的出现，未生效 / 已过期的不出现，且 priority 大的排前面 |
| 8 | 发信推送本人（cmd 10020） | `sendPushesToOnlinePlayer` | ✅ 收到一条 cmd=10020 帧，带本人未读数 |
| 9 | 广播推给每个在线玩家 | `broadcastPushesToAllOnlinePlayers` | ✅ A、B 各收到一条 |
| 10 | 公告推送（cmd 10021） | `announcementPushesToOnlinePlayers` | ✅ cmd=10021，announceId 对得上 |
| 11 | 标记已读 | `markReadClearsUnread` | ✅ 未读数回落，列表里变已读 |
| 12 | 领奖失败后 rid 被释放 | `failedClaimReleasesRid` | ✅ 同一个 rid 换封邮件还能用 |
| 13 | 广播领取状态各人独立 | `broadcastClaimIsPerPlayer` | ✅ A 领了不影响 B |

- 期望值不写死在测试里：奖励按 `dropId` 从 `SharedConfig.dropItems` 取（与副本 / 塔 / 任务同一套口径）。
- 推送用假 WS 连接（`FakeSession`）验证「有没有推、cmd 是不是 10020」，
  不起真 WebSocket——免得被握手、顶号那些无关因素搅进来。
- 回归：既有的 `WsGatewayIntegrationTest` 13/13 通过（我改了 `WsCommandRouter`）。
  期间有一次它超时，是同仓库另外三个 worker 并行跑 maven 把机器压满导致的，
  单独重跑即通过；不是我的改动引起的。

---

## 6. 需要内容线补的东西

**本轮不需要内容线补任何配置表。** 理由与边界：

- 邮件内容是「发信方给」（标题词条 + 正文词条 + 附件 dropId），不是客户端按 id 去配置表查一行；
- 附件一律走 `dropId` → `shared-config/drop.json`，与副本 / 塔 / 任务同一套掉落表，不另立「邮件奖励表」。

但下面这些**要内容线/文案侧提供**，否则线上只能显示词条号：

| 需要什么 | 用在哪 | 备注 |
| --- | --- | --- |
| 邮件标题 / 正文词条 | `title_term` / `body_term` | 现有 `term.json` 里没有邮件专用词条；运营发信时要先有词条号 |
| 附件的 dropId | `drop_id` | 用现成 drop.json 的行即可，**不需要新表** |
| 公告标题 / 正文词条 | `title_term` / `body_term` | 同上 |
| 一份「邮件文案清单」 | 运营 | 补偿 / 活动奖励 / 充值回执三类各需要哪几个词条号 |

另外**建议**（不是本轮必需）：等真的出现「按 id 拉一封固定邮件」的需求（签到奖励邮件、赛季结算邮件），
再补一张邮件配置表，届时字段按 `MailDef` 的口径对齐即可。现在加表等于多一处「表里没有这一行」的失败面。

---

## 7. 部署注意

1. **`POST /api/mail/send` 目前只校验登录态，没有运营级鉴权。**
   契约 §3.3 给了这个 cmd，但没定「谁能发」。**上线前必须补**（管理角色 / 独立运营令牌 / 内网白名单），
   否则任何登录玩家都能给全服发信。这是本轮最大的上线风险点。
2. **公告没有 HTTP 发布入口。** 契约 §3.3 只给了 `GET /api/announcement/list`（1223），
   写入口目前只有服务层 `AnnouncementService.publish(...)`（运营直接写库或内部调用）。
   如果要给运营一个 HTTP 入口，建议 **1225（POST /api/announcement/publish）**——
   号段在契约预留的 1220~1229 里，但**需要契约补充确认**才能占号，本轮没有自作主张加。
3. **广播推送会扫该服玩家名册**（`SELECT id FROM player WHERE server_id = ?` 再逐个查在线状态）。
   新服规模没问题；大服上这段要换成「在线玩家集合」（放 Redis，和榜的热榜层一起做）。
4. **`WsCmd.java` 与 cmd 分配表待补**（见 §2 的诉求框）——只影响常量位置与文档同步，不影响行为。
5. **迁移**：不需要新迁移脚本，V19 已在本机库（`flyway_schema_history` 版本 19，`version.json` 的 `sqlVersion=19`）。

---

## 8. 边界与遗留

**本轮明确没做的（已知遗留）**

| # | 遗留 | 影响 | 备注 |
| --- | --- | --- | --- |
| 1 | 公告「到生效时刻自动推送」没有定时任务 | 预约生效的公告只能靠客户端拉列表才知道 | 不影响功能，只影响即时性；要补一个 `@Scheduled` 扫生效的公告 |
| 2 | 邮件没有「批量领取」「一键全领」 | 客户端要点多次 | 契约没要求；如需要，接口形态要重新定（一次 rid 领多封？） |
| 3 | 邮件没有附件预览的「领取前确认」接口 | — | 列表行里已带 `rewards` 预览，够用 |
| 4 | 广播推送扫玩家名册 | 大服有性能风险 | 见部署注意 3 |
| 5 | 发帧逻辑与 `WsFrameHandler` 重复几行 | 维护上要改两处 | 见 §4 的绕环说明；抽工具类属于 ws 包的改动 |
| 6 | `mail` 表会一直增长 | 长期要归档/清理 | 表结构是契约定的，没有「归档」字段；清理脚本要另出方案 |
| 7 | 同一个 `mailId` 的广播**全局只能有一条** | 同一 mailId 不能对两个区服各发一次广播 | 契约表主键是 `(mail_id, player_id)`，广播行是 `(M, 0)`——两个服的广播行主键相同。第二次发会被判重复（`duplicated=true`，不重复行也不重复推）。跨服广播要用不同 mailId |

**口径与实现的取舍（已在本轮定死，后续别改）**

- 到期口径：`expire_at IS NULL` = 永久；`expire_at <= now` = 已过期（列表不出现、领奖被拒）。
  **有效性判断全部交给数据库的 `NOW()`**，不用 JVM 时钟——一边一个时钟早晚差出「邮件提前消失」。
- 时区固定 `Asia/Shanghai`（`MailDef.ZONE`），与连接时区、运营口径一致。
- 领奖成功后顺手把 `is_read` 置 1（领了就是看了），因此领完未读数会 -1。
- 公告排序：`priority` **降序**（数字大 = 更靠前），同优先级按开始时间新的在前。
- 换个 rid 领已领过的邮件：回放奖励明细 + **当前**余额（`mail` 表没存当时的余额快照，
  还原不出原值，别在别处假设那个余额是原值）。
- 广播邮件各人独立：领取状态记在本人行，广播行永远 `claimed=0`。
