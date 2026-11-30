# 波 4b 服务端收口报告（2a-wave4b）

> **日期**：2026-11-30　**分支**：`2a-wave4`（已 merge main `6d24ac7` 波 4 合并态）
> **范围**：服务器加固执行 + 部署配合 + 聊天/好友 schema + 商品列表形状钉死
> **边界**：不改 `app/**`、不改 `shared-config` 数值；schema 先于码

---

## 0. 四件事的落点

| # | 任务书条目 | 状态 | 落在哪 |
| --- | --- | --- | --- |
| 1 | 【最优先】服务器加固 | ✅ **已执行** | §1 |
| 2 | 【部署配合】MySQL 侧核对 V25 / 装备搬迁 | ✅ 脚本就绪，**等 Claude 主导部署后跑** | §2 |
| 3 | 【服务端】聊天/好友 schema 先行 | ✅ **契约已出**（实现等评审） | §3 |
| 4 | 【收尾】products 形状钉成测试断言 | ✅ | §4 |

---

## 1. 服务器加固执行记录（2026-11-30 10:38）

### 1.1 执行顺序与结果

```
scp watch-memory.sh / harden-server.sh / capture-aegis-scene.sh → /root/
bash /root/harden-server.sh
  1/3 装内存看门狗            → systemd 单元 watch-memory.service，active + 开机自启
  2/3 给 sshd 加 OOM 保护     → sshd -t 校验通过后写 drop-in，重启 sshd 成功
  3/3 清理残留容器与悬空镜像  → 回收 4.88GB（1.973GB 容器 + 2.908GB 镜像）
bash /root/capture-aegis-scene.sh  → 现场文件 aegis-scene-20261130-103815.txt（51.5KB，已拉回本地）
```

### 1.2 加固前后

| 指标 | 加固前 | 加固后 |
| --- | --- | --- |
| 磁盘 `/` | 40G 已用 23G（61%） | 40G 已用 18G（**48%**） |
| free 内存 | **62MB** | **437MB**（available 646MB） |
| `/health` | 25s 超时（故障态） | **3~17ms** |
| 四个业务容器 | — | 全绿（mysql/redis healthy） |

### 1.3 sshd 的 OOM 保护：已逐进程核实

```
systemctl show sshd.service -p OOMScoreAdjust   → OOMScoreAdjust=-1000
pid 12368 ppid=1   oom=-1000     ← 主 sshd
pid 12932/12933/12937/13113/13135  oom=-1000   ← 全部子进程
```

含义：内存吃紧时内核要杀进程，**sshd 是最后被杀的那个**——它一死，整机就没法远程救场。

### 1.4 与任务书的一处偏差（重要）

任务书写的是「**aegis slice MemoryMax=300M**」。实机核对后不是这么回事：

```
/sys/fs/cgroup/aegis        current=2.7MB  max=314572800   ← agent 自己的 cgroup 已经自限 300MB
/sys/fs/cgroup/aegisMonitor current=38MB   max=314572800   ← 同上
```

**agent 早就把自己限死在 300MB 了**，所以吃掉 1.27GB 的**不是 agent 本体**，
而是**它拉起的 docker 扫描容器**（上一个 boot 的 OOM 记录里那个 1.27GB 的受害者就是它，
task_memcg 是 `docker:7myttmbh52rs…`，不在 agent 的 cgroup 里 → agent 的上限管不到它）。

所以机器侧的做法改成：**看门狗每 30 秒扫一遍容器内存，发现「非业务容器」超过 400MB 就记录并 `docker rm -f`**
（业务容器白名单：sanguo-*、hotupdate-*、mysql、redis、nginx）。
这样 agent 再拉起扫描容器也来不及把整机吃穿。

> **根治仍然在控制台**：关掉/降频阿里云安全 agent 的**定时扫描任务**。
> 手动关容器会被它重新拉起（11-30 09:32 复发已经证明过一次）。

### 1.5 未做（按约束）

- **没动业务 JVM / Redis 参数**（`--low-mem` 选项已从脚本里移除，避免误用）；
- **没改 root 密码**、没改 sshd 登录方式（另议：root 密码仍在被持续爆破）；
- **没动阿里云控制台**（机器上的 aliyun CLI 无凭据）。

### 1.6 观察

看门狗每 30s 一采样写 `/root/watch-memory.log`（free / pressure / top / aegis cgroup / 容器内存 / health）。
按任务书「**不要分钟级 curl 探测，看门狗日志就是采样**」执行。

### 1.6 观察结果（10:38~11:30，37 个采样点）

| 指标 | 结果 |
| --- | --- |
| `/health` | **37/37 全 200**，最慢 40ms、最快 3ms（加固前是 25s 超时） |
| free 内存 | 区间 96MB ~ 573MB，**末值 429MB**（加固前 62MB 且一路下滑到不可用） |
| aegis cgroup | `aegis` 9MB / `aegisMonitor` 22MB（上限 300MB），稳定 |
| 业务容器 | mysql 400MB、game-server 236MB、redis 9.8MB、nginx 3.6MB —— 全程平稳 |
| 自动掐除事件 | **0 次**（这轮扫描容器还没出现，掐除分支尚未在生产被触发） |

> **一句实话**：机器现在稳，但**这 90 分钟里扫描容器没出现**，
> 所以「看门狗自动掐掉失控容器」这条路径**还没有在生产被真正触发过**。
> 它是兜底，不是根治——**控制台不关掉定时扫描任务，早晚还会复发**。

---

## 2. 部署配合（MySQL 侧核对）

`tools/ops/verify-wave4-migration.sh` 已备好（**只读**，不改任何数据），部署后由 Claude 主导刷公网、
我跑这个脚本核对：

| # | 核对项 | 判据 |
| --- | --- | --- |
| 1 | Flyway 迁移历史 | 最后一条是 V25 且 `success=1` |
| 2 | 库结构版本 vs `version.json` | 两者相等（不等则服务端版本闸门拒绝启动） |
| 3 | `player_equip` 表 | 存在 + 列齐全 + 有实例行 |
| 4 | **装备搬迁** | `player_item` 里 `equip.*` 残留 = 0（V25 只搬迁一次，有残留要人工处理） |
| 5 | `/health` | 200 且 `sqlVersion=25` |
| 6 | `/api/equip/list` | 部署方用测试号验证可返回（我这边配合核对响应） |

> **部署阻断项**（沿用集成报告 §5）：`shared-config/version.json` 的 `sqlVersion=25` 必须与 jar 同刷。

---

## 3. 聊天 / 好友 schema（波 5 启动前置）

`doc/contracts/schema-chat-friends.md`（按任务书要求的文件名）。**只出单，不写实现**——评审通过再动代码。

### 3.1 要点

| 域 | 口径 |
| --- | --- |
| 世界聊天 | 只做 WORLD 一个频道（channel 字段留枚举给公会/私聊）；同服广播；**落库留痕 180 天**（合规）；Redis 存最近 50 条历史；敏感词**命中即拒发**（复用 `SensitiveWordService.contains`，它已覆盖「插空格绕过」）；冷却 + 每分钟上限；纯文本 60 字 |
| 私聊 | **只允许好友之间**（陌生人私聊直接拒，40001）；**落库**，对方离线时上线能读到；删好友/拉黑后私聊被拒（拉黑=双向断联） |
| 好友 | **一张有向表** `friend_relation`（PENDING/ACCEPTED/BLOCKED）；好友 = 双向 ACCEPTED；**拉黑时同时删掉双方 ACCEPTED 行**（否则两边列表不一致，玩家会觉得拉黑没生效）；广播时按拉黑关系过滤（拉黑=看不见，不只是藏列表）；被拉黑方不能申请且**不暴露拉黑事实** |
| 配置 | const 新增 7 键 + guide 新增 `CHAT`/`FRIEND` 两个功能码（内容线出表） |
| 号段 | WS：`CHAT_BASE=1270`、`FRIEND_BASE=1280`（只占号）；推送：`PUSH_CHAT_MESSAGE=10030`、`PUSH_CHAT_PRIVATE=10031`、`PUSH_FRIEND_REQUEST=10032`、`PUSH_FRIEND_RESULT=10033` |

### 3.2 负向用例 20 条

刷屏 / 敏感词 / 超长 / 冷却 / 每分钟上限 / 功能未开放 / 自我申请 / 申请不存在的人 / 重复申请幂等 /
被拉黑后申请 / 同意不存在的申请 / 好友数上限**不产生半条关系** / 拉黑后双方列表一致为空 /
解除拉黑恢复成非好友 / 拉黑后收不到对方消息 / 删好友双向消失 / 同一 rid 重复同意幂等 /
**陌生人私聊** / 私聊落库且对方离线可读 / 删好友后私聊被拒 / 拉黑后私聊双向被拒。

---

## 4. 商品列表响应形状钉死

任务书第 4 条：`products` 的形状 `{items, paymentEnabled}` 已成为客户端契约（wave4-integration §3），
要补一条断言防止再漂。**已做，而且发现了一个真分叉**：

- 集成方在 `cd6ef5c` 把**契约**对齐成了 `{items, paymentEnabled}`，
  但**服务端仍留着第三个键 `configSource`**——契约与实现不一致；
- 客户端那边（WorkBuddy）`CommerceApi.list` 读 `items`（保留 `rows` 别名）、
  并把 40300 显式映射成 `paymentEnabled=false/locked`，**没有引用 `configSource`**；
- 所以我把 `configSource` **移出商品列表响应**、改走服务端日志（`[商品表] 来源=…`），
  并在契约里注明了这次变更（`wave3b-commercial-claim.md` 检查点 3）。
  这样「商品表是不是 jar 内 provisional 兜底」这个排查信号不丢，但不再污染协议。

**两处断言**：

| 位置 | 断言 |
| --- | --- |
| `CommercialIntegrationTest`（任务书点名的地方） | `keySet` **恰好**等于 `{items, paymentEnabled}` |
| `CommercialProductsShapeIntegrationTest`（新增独立类） | 同上 + `paymentEnabled` 必须是 Boolean + `items` 非空 + 商品项字段齐全 + 关闭态仍是 `FEATURE_LOCKED` 且无载荷 |

> **一个待你拍板的设计点**：既然响应里有 `paymentEnabled`，它却**恒为 true**
> （关闭时接口直接 403，客户端靠错误码藏入口）。要让这个字段有意义，
> 得改成「关闭时也返回列表 + `paymentEnabled=false`」——但客户端要同步改读法，
> 否则会显示能点、点了却 403。**本波没动这个行为**，先按现状钉住。

---

## 5. 分支与提交

```
2a-wave4（已 merge main 6d24ac7，合并零冲突）
  b686d86 docs(wave4-0): 补波 4b 段
  40edc4b feat(wave4b): 商品列表形状 + 聊天好友契约 + 部署核验脚本
  90f3beb feat(ops): 加固脚本按现场修正（扫描容器掐除 + 去掉 --low-mem）
  d82595c Merge branch main into 2a-wave4
```

---

## 6. 待办

| # | 事项 | 谁 |
| --- | --- | --- |
| A | 控制台关掉/降频安全 agent 的**定时扫描任务** | 用户（机器侧兜底已上，但根治在控制台） |
| B | 30 分钟看门狗曲线核对 | 我（已设提醒，不做分钟级探测） |
| C | 刷公网（Claude 主导）→ 我跑 `verify-wave4-migration.sh` 核 MySQL 侧 | Claude + 我 |
| D | 聊天/好友契约评审 → 评审通过后实现 | 集成方 + WorkBuddy + 我 |
| E | products 是否改成「关闭也返回列表 + `paymentEnabled=false`」 | 你拍板 |
| F | root 密码改掉 + 关密码登录 | 你授权或自己改 |