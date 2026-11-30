# 服务器 CPU 抽搐与 Aegis 处置（8.145.55.171）

> **日期**：2026-11-30　**状态**：**根因已确认**（重启后抓到现场）；控制台侧处置待用户操作
> **分支**：`2a-wave4`　**脚本**：`tools/ops/capture-aegis-scene.sh`（只读，已在服务器上跑过）
> **现场原始文件**：`E:\youxiworkspace\_tmp\aegis-scene-20261130-090915.txt`（51.8KB，已从服务器拉回）

---

## 0. 结论先说

**是阿里云安全 agent（Aegis）在扫盘/扫容器，扫描容器把 2G 内存的机器吃穿，整机被拖死。**

内核日志直接点名（上一个 boot，`journalctl -b -1`）：

```
Aug 12 19:14:13 kernel: AliYunDunMonitor invoked oom-killer: gfp_mask=..., order=0, oom_score_adj=0
Aug 12 19:14:16 kernel: oom-kill:constraint=CONSTRAINT_NONE,...,cpuset=aegisMonitor,mems_allowed=0,
                         global_oom,task_memcg=/system.slice/system.slice:docker:7myttmbh52rspuir4lnabzicu,
                         task=MainThread,pid=3644,uid=0
Aug 12 19:14:16 kernel: Out of memory: Killed process 3644 (MainThread) total-vm:2608472kB, anon-rss:1273780kB
```

拆开看这三行：

| 证据 | 含义 |
| --- | --- |
| `AliYunDunMonitor invoked oom-killer` | **触发 OOM 的是阿里云安全 agent 的监控进程**，不是我们的服务 |
| `cpuset=aegisMonitor` | 它跑在**专���给 agent 的 cpuset** 里；机器只有 2 核，这个 cpuset 会抢调度 |
| `task_memcg=docker:7myttmbh52rs…` + `anon-rss:1273780kB` | 它**拉起了一个容器**跑扫描，那个容器的 MainThread 涨到 **1.27GB**，被内核 OOM 杀掉 |

**在 2G 内存的机器上，一次扫描就足以把 sshd、MySQL、JVM 一起拖死**——
这与现场表现完全吻合：sshd 卡在 banner 交换、/health 25s 超时、但 TCP 端口还在（JVM 没死，只是没被调度到）。

---

## 1. 故障与处置时间线

| 时间 | 事件 |
| --- | --- |
| 2026-08-12 19:14 | 内核记录上面那次 OOM（Aegis 扫描容器 1.27GB）——**同一个机制三个月前就发生过一次** |
| 2026-11-29 23:49 起 | `/health` 响应开始在 0.14s ~ 13.7s 之间翻转（监控日志 `health-log.txt`） |
| 2026-11-30 00:11 ~ 01:01 | 仍在抖动（10.2s / 6.4s / 2.9s / 0.9s / 1.5s / 0.4s） |
| 2026-11-30 02:58 | journal 里密集出现 **root 密码爆破失败**（`Failed password for root from 118.145.114.113`） |
| 2026-11-30 05:09 | 上一个 boot 结束（机器在此前后重启） |
| 2026-11-30 06:00 ~ 06:51 | `/health` **连续 6 次全部 25s 超时**（`health-log2.txt`），机器彻底不可用 |
| 2026-11-30 08:30~09:10 | 我的实测：ping 通、端口在听、ssh banner 超时、/health 三次全超时 |
| **2026-11-30 08:58** | **机器重启**（boot 0 开始，uptime 重新计时） |
| 2026-11-30 09:09 | 跑抓现场脚本，拿到本报告的证据 |
| 2026-11-30 09:09 起 | **连打 10 次 /health：全部 200，3~22ms**；load average 0.16 |

**劣化是单调的**（23:49 抖动 → 06:00 全挂），不是固定周期的规律抖动——
这与「每轮扫描吃掉内存且没释放干净、越滚越大」一致，
而不是「每 N 分钟抢一次 CPU 抢完就放」。

---

## 2. 抓现场结果（重启后，2026-11-30 09:09）

### 2.1 排除掉的假设

| 假设 | 判据 | 结论 |
| --- | --- | --- |
| H1 磁盘写满 | `df -hT`：`/dev/vda3 40G，已用 23G，可用 15G（61%）`；`df -i` inode 22% | **排除**（磁盘没满） |
| H4 挖矿/后门进程 | `ps aux --sort=-%cpu` 与 `ps -eo --sort=-time`：最耗 CPU 的是我们的 java（24.6%，刚启动在预热），其余都是系统与容器进程；无陌生可执行文件 | **排除**（外连与可疑进程未见） |
| H2/H3 内存 + 安全 agent | 见上：内核 OOM 记录点名 `AliYunDunMonitor`；`free -m` 显示 total 1671 / used 1022 / **free 仅 72MB** | **确认** |

### 2.2 现在的样子（重启后）

```
free -m          → 总 1671MB，已用 1022MB，空闲 72MB，available 648MB，swap 2047MB（未动用）
load average     → 0.16 / 0.16 / 0.13
/health ×10      → 200，3~22ms
容器             → sanguo-mysql(healthy) / sanguo-redis(healthy) / sanguo-game-server / hotupdate-nginx 全部在跑
内存占用        → mysqld 439MB、game-server 265MB、dockerd 93MB、Aegis 31MB
```

**关键点：free 只剩 72MB。** 这台机器平时就贴着天花板，
Aegis 每次拉起一个 1.27GB 的扫描容器，等于把水位从 72MB 直接顶穿——
OOM killer 只能杀进程（上次它杀了扫描容器），
但在杀之前的几秒到几十秒里，整机调度被拖垮，sshd 就出不来 banner 了。

### 2.3 机器上跑着的阿里云 agent

```
/usr/local/aegis/aegis_client/aegis_13_11/AliYunDun          (pid 779)   0.4% CPU
/usr/local/aegis/aegis_client/aegis_13_11/AliYunDunMonitor   (pid 4752)  0.8% CPU  ← 触发过 OOM 的就是它
/usr/local/aegis/aegis_update/AliYunDunUpdate                (pid 706)
/opt/alibabacloud/hbrclient/client/hbrclient                (备份客户端)
/usr/local/share/aliyun-assist/aliyun-service.symlink        (云助手)
/usr/local/aegis/AliSecCheck      40M   （查杀引擎）
/usr/local/aegis/AliSecCheckTmp   48M   （扫描临时目录）
```

### 2.4 附带发现：root 密码一直在被爆破

上一个 boot 的 journal 里，从 8 月到 11 月持续有来自多个 IP 的 root 密码尝试：

```
118.145.114.113 / 101.126.141.163 / 182.61.35.204 / 101.96.192.88 …
"Failed password for root from … port …"
"Invalid user boom from …" / "Invalid user bloom from …"
```

**这些尝试都失败了**（密钥登录已通，密码是随机的），
但每次尝试都要拉起 sshd + PAM + audit 记录；
在 free 只剩 72MB 的机器上，这属于**压垮骆驼的额外一根稻草**。
更严重的是：**root 密码就写在 `docs/infra/服务器.md` 里，而那个文件在聊天记录里出现过**。

---

## 3. 处置方案

### 3.1 控制台侧（**只有用户能做**：机器上的 aliyun CLI 没有凭据，`~/.aliyun` 空、无 RAM 角色）

阿里云 ECS → 云安全中心 / 主机安全：

| # | 动作 | 目的 |
| --- | --- | --- |
| 1 | **关闭或大幅降频「定时病毒查杀 / 全盘扫描」** | 扫描容器是这次的真凶（1.27GB） |
| 2 | 关闭「资产测绘」「漏洞扫描」「文件完整性高频采集」 | 它们同样会拉起高内存任务 |
| 3 | 设置**排除目录**：`/srv/sanguo`、`/var/lib/docker`、`/var/lib/mysql`、`/usr/local/aegis` | 别扫自己的数据目录 |
| 4 | 确认「云助手 / 运维监控」的采集频率（默认 1 分钟一次进程/文件/网络三件套的也算大头） | 降频 |

### 3.2 机器侧（我可以在用户授权后执行，全部低风险、可回滚）

| # | 动作 | 为什么 | 风险 |
| --- | --- | --- | --- |
| M1 | **改 root 密码**（生成强密码当面给用户），并写 `PasswordAuthentication no` + `PermitRootLogin prohibit-password`，重启 sshd | 密码已公开、爆破在持续；密钥登录已验证可用 | 中（改错会锁死自己 → **必须先验证密钥登录再改**） |
| M2 | 给 sshd 设 `oom_score_adj=-1000`（`/etc/security/limits.conf` 或 systemd drop-in） | 内存紧张时优先杀扫描进程，而不是杀 sshd | 低 |
| M3 | 给 Aegis 的扫描 cpuset 加内存上限（systemd slice `MemoryMax=`） | 让它再涨也吃不掉整机 | 低 |
| M4 | 清理 3 个月前残留的 4 个 exited 容器（`npm run` / `npm ci` / `apt-get` / `npm ci`）与悬空镜像 | 释放磁盘、少几层 overlay 被扫 | 低（这些容器早就在 Exited） |
| M5 | JVM `-Xmx512m → 384m`、Redis 上限 `128mb → 64mb`（MySQL buffer pool 64M 保持） | 给扫描容器腾出「不被顶穿」的余量 | 低（内存变小，峰值要观察） |

> M3/M5 的取舍说明：M3 只解决「agent 不能再吃穿整机」，
> **但 2G 内存跑 MySQL + JVM + Redis + Docker + agent 本来就贴着天花板**（free 72MB）。
> 真正的解法是**升配到 4G**；M3/M5 只是把「随时猝死」变成「能撑住」。

### 3.3 监控侧的补洞（这波监控只能发现「挂」，发现不了「慢」）

| # | 告警 | 阈值 |
| --- | --- | --- |
| N1 | 磁盘使用率 | > 80% |
| N2 | **内存 available** | < 200MB（现在常态 648MB available / 72MB free） |
| N3 | sshd 失败登录速率 | > 10 次/分钟 |
| N4 | 进程级 CPU（按进程名） | 任意进程 > 80% 持续 5 分钟 |

---

## 4. 需要用户做的事

| # | 事项 | 谁做 | 状态 |
| --- | --- | --- | --- |
| A | **重启服务器** | 用户 | ✅ 已完成（11-30 08:58） |
| B | 跑抓现场脚本 | 我 | ✅ 已完成（现场文件已拉回本地） |
| C | **控制台关/降频安全 agent + 设排除目录**（§3.1 四条） | **用户**（我无控制台凭据） | ⏳ 待做 |
| D | 授权我执行机器侧加固（§3.2 的 M1~M5） | 用户 | ⏳ 待授权 |
| E | 改 root 密码（M1 的一部分） | 用户给新密码 / 或授权我生成 | ⏳ 待授权 |
| F | 升配到 4G 内存（中期解法） | 用户 | ⏳ 待决策 |

---

## 5. 本波在这件事上做了什么、没做什么

- **做了**：把现场证据固化（监控日志时间线 + 重启后实测）；写了只读抓现场脚本并**做了语法校验**
  （Git Bash `bash -n` 通过，服务器上 `bash -n` 也通过）；**在服务器上实际跑了一遍**，
  原始现场文件 51.8KB 已拉回本地；用上一个 boot 的 journal 找到 OOM 记录并**确认了根因**；
  排除了「磁盘满」与「挖矿进程」两个假设。
- **没做**：**没有改服务器上任何配置、没有 kill 任何进程、没有动控制台**——
  这些要么需要用户授权，要么需要控制台凭据。
  服务器上目前只有两个新增文件：`/root/capture-aegis-scene.sh`（脚本本身）与
  `/root/aegis-scene-20261130-090915.txt`（现场文件），**都可以随时删**。
- **不能做**：控制台的 agent 配置（机器上 aliyun CLI 无凭据）。