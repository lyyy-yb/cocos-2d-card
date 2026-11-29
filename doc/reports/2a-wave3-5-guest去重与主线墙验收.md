# 2a 波 3：游客去重方案 + 主线章节的墙验收口径

- 日期：2026-11-29
- 分支：`2a-wave3`（worktree `E:\youxiworkspace\game-2a-wave3`，基线 main `d84f0ac`）
- 范围：`serve/game-server/.../biz/AuthService.java`、`controller/AuthController.java`、`protocol/auth.proto`、
  `serve/game-server/src/test/java/com/game/biz/AcceptanceTest.java`、`.../GuestDeviceDedupIntegrationTest.java`、本报告

---

## 一、游客去重方案（风险清单 #5）

### 1.1 问题

`guest=true` 时每次登录都 `generateGuestPhone()` 随机生成一个 11 位虚拟号码并**新建账号**。
于是「冷启一次 = 一个新号」：新手福利被反复刷、排行榜被垃圾号刷屏、运营看账号数虚高。

内容线的口径（`doc/contracts/wave2b-content-gaps.md` §7）：
**契约里现在不该凭空加 `deviceId` 字段**——先由服务端定下「设备号从哪来、与 account 怎么绑定、
换机是否继承」，再由服务端落字段，内容线只跟随。本报告就是那三件事的答案。

### 1.2 决定（三条口径）

| # | 口径 | 理由 |
| --- | --- | --- |
| 1 | **设备号从哪来**：客户端生成一个**安装级** UUID（生成后持久化在本地），首次游客登录时随请求带上 | 服务端造不出「同一台设备」的标识；客户端的安装级 UUID 是唯一现成且不需要新权限的来源 |
| 2 | **与 account 怎么绑定**：`account.device_id` 列 + 唯一索引 `(provider, device_id)`；游客登录时按 `(provider='GUEST', device_id)` 命中就**复用**该账号，未命中才新建 | 去重必须由数据库兜底：先查后插在并发冷启下会插出两个号，唯一索引才是最后一道闸 |
| 3 | **换机是否继承**：**不继承**（设备号是安装级，换机就是新号） | 换机继承属于「账号绑定/换绑」功能，需要手机号验证与申诉流程，不该混在去重里悄悄发生 |

### 1.3 安全边界（三条）

1. **设备号只作游客账号的去重键，不是登录凭据**：
   手机号账号**永远不按设备号合并**，也不写 `device_id`
   ——否则拿到别人设备号就能顶掉别人的号。
   （测试用例 `deviceIdDoesNotMergePhoneAccounts` 把这条钉住了。）
2. **没有设备号的老客户端 → 保持旧行为**（每次一个新号）。去重是「有依据才去重」，
   不能因为客户端没升级就让老玩家登录失败。
3. **设备号超长（>64，与列宽一致）或为空 → 当作没有设备号**，不报错：
   设备号是客户端给的辅助字段，为它把整个登录打失败没有意义（游客照样能进）。

### 1.4 实现

| 位置 | 改动 |
| --- | --- |
| `protocol/auth.proto` | `LoginRequest` 加 `string device_id = 4;`（**只追加**，既有字段号不动） |
| `AuthService.login(phone, serverId, guest)` | 保留原签名（转发到新重载，`deviceId=null`），**既有调用方与测试零改动** |
| `AuthService.login(phone, serverId, guest, deviceId)` | 新重载：游客走 `findOrCreateGuestAccount` |
| `AuthService.findOrCreateGuestAccount` | 按设备号查 → 命中复用；未命中插入（撞唯一键 → 并发分支重查复用） |
| `AuthService.normalizeDeviceId` | 去空白 + 长度上限 + 空值归一 |
| `AuthController.login` | 从请求体读 `deviceId` 并透传 |
| `V22__wave3_guest_device.sql` | `account.device_id` 列 + 唯一索引 `uk_account_device (provider, device_id)` |

> 唯一索引里带 `provider`：游客账号（`provider='GUEST'`）与手机号账号（`provider='OFFICIAL'`）
> 不会因为设备号相同而互撞；历史账号的 `device_id` 全是 NULL，
> MySQL 的唯一索引允许多个 NULL，所以**不需要回填**。

### 1.5 并发兜底（**实测抓到并修掉了两处死锁**）

同一设备 6 个线程同时冷启，本来以为靠唯一索引就够，实测打出来**两处死锁**：

**① 查账号时用 `FOR UPDATE` → 间隙锁互撞**

查不到设备号对应的账号时，`SELECT ... FOR UPDATE` 会拿**间隙锁**；
6 个事务同时拿同一个间隙的间隙锁、再各自 INSERT → 互相等成死锁
（`CannotAcquireLockException: Deadlock found`）。
**改法**：查的时候**不锁**，并发正确性交给唯一索引——
撞键（`DuplicateKeyException`）的请求重查并复用同一个账号。

**② 顶号那条 `UPDATE session` 与并发 `INSERT session` 互撞**

设备去重让「同一设备 = 同一玩家」，于是**并发登录同一玩家**第一次真的发生了。
顶号的 `UPDATE session SET kicked_at ... WHERE player_id = ? AND kicked_at IS NULL` 是**范围扫描**，
会拿间隙锁；而紧接着发新令牌的 `INSERT session` 要拿插入意向锁 → 两个锁互相等 → 又死锁。
**改法**：顶号前先 `SELECT id FROM player WHERE id = ? FOR UPDATE`（**主键行锁**）把这段按玩家串行化。
行锁不拿间隙锁，所以不会和 session 的插入互等；
而且「一个号同时只有一个有效会话」本来就是顶号要的语义，串行化正合适。

> 这两处都是**旧代码里潜伏、但以前触发不到**的问题：以前并发游客登录每次都是新号，
> 永远撞不上同一个玩家；设备去重把它们变成了同一个玩家，才暴露出来。
> **教训**：去重这类「把多人合成一人」的改动，会顺手激活一批从没被并发触发过的路径。

测试 `concurrentColdStartCreatesOneAccount` 用 6 线程实测：最终 **1 个账号**、库里 **1 行**。

---

## 二、主线 5~10 章：墙的验收口径（不再写死关卡号）

### 2.1 问题

`AcceptanceTest` 里写死了 `WALL1 = 203`、`WALL2 = 403`。
主线要加到 5~10 章时，**新墙永远不会被验到**——而「验收只覆盖了前两章」这种事，
不写出来就没人发现。

### 2.2 改法

- 墙 = **偶数章的最后一关**（203 / 403 / …），从 `stage.json` 的 `stagesInOrder()` 推导：
  章内取 `order` 最大的一关，墙取偶数章的那一关（奇数章末关是普通关，与现状一致：303 不是墙）；
- 验收用**推导出来的**前两道墙，不再出现字面量 `203` / `403`；
- 推导不到两道墙 → **直接断言失败**（表被改坏时立刻炸，而不是悄悄少验一道）。

**效果**：内容线把主线加到 5~10 章后，验收**自动覆盖到新墙**（603 / 803 / …），不用改服务端代码；
要验更多道墙时，把验墙数从 2 调大即可（每多一道墙验收时长线性增长）。

### 2.3 服务端侧不需要改

主线关卡走 `BattleMode` 的 PVE 模式（`modeId=1`），服务端全程按 `config.stagesInOrder()` 遍历，
**没有写死章节数**（波 2 的副本/塔/Boss 另有 modeId，但那是波 1 的事）。
所以「主线 5~10 章」在服务端侧要准备的只有这一处验收口径。

---

## 三、给别人的话

| # | 事项 | 归属 |
| --- | --- | --- |
| 1 | 客户端生成**安装级** deviceId（UUID，持久化在本地）并在游客登录时带上；手机号登录不用带 | Claude（客户端） |
| 2 | 客户端换机后**不继承**游客账号（会变成新号）；若要继承，做账号绑定功能 | Claude + 产品 |
| 3 | 内容线把主线加到 5~10 章后，验收自动覆盖新墙；需要验第 3~4 道墙时告诉我把验墙数调大 | 内容线 + MiniMax |
| 4 | `account.device_id` 的历史数据不回填（NULL 即可）；如需统计设备号覆盖率再单独处理 | — |

---

## 四、边界与遗留

- `device_id` 只落**游客账号**；手机号账号不写（安全边界，见 1.3）。
- 去重是**按账号**（`account`），不是按玩家：同一设备在同一服是同一个 player，在不同服是两个 player、同一个 account —— 与现有模型一致。
- 设备号**可以被伪造**：拿到别人的设备号就能用那个游客号。游客号本身没有资产价值，
  这是可接受的；真要防伪造要上设备指纹/风控，那是另一件事。
- 验收仍然只验**前两道墙**（运行时长考虑）；验更多道墙的方法已在 2.2 写清。
- 主线 5~10 章的表还没落（`stage.json` 目前 4 章 12 关），所以「新墙自动覆盖」目前只能靠推导逻辑保证，
  表落位后需要跑一次验收确认推导结果与内容线预期一致。