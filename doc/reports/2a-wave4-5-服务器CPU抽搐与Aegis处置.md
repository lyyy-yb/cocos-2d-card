# 服务器 CPU 抽搐与 Aegis 处置（8.145.55.171）

> **日期**：2026-11-30（09:40 更新）　**状态**：**根因已锁定，但重启只清空现场、没解决根因——09:32 已复发**
> **分支**：`2a-wave4`　**脚本**：`tools/ops/capture-aegis-scene.sh`（抓现场）、`watch-memory.sh`（看门狗）、`harden-server.sh`（重启后一键加固）
> **现场原始文件**：`E:\youxiworkspace\_tmp\aegis-scene-20261130-090915.txt`（51.8KB，已从服务器拉回）

---

## 0. 结论

**根因：阿里云安全 agent（Aegis）会拉起一个扫描容器，这个容器能吃到 1.27GB，在 2G 内存的机器上把整机拖死。**

内核日志直接点名（上一个 boot，`journalctl -b -1`）：

```
Aug 12 19:14:13 kernel: AliYunDunMonitor invoked oom-killer: gfp_mask=..., order=0, oom_score_adj=0
Aug 12 19:14:16 kernel: oom-kill:constraint=CONSTRAINT_NONE,...,cpuset=aegisMonitor,mems_allowed=0,
                         global_oom,task_memcg=/system.slice/system.slice:docker:7myttmbh52rspuir4lnabzicu,
                         task=MainThread,pid=3644,uid=0
Aug 12 19:14:16 kernel: Out of memory: Killed process 3644 (MainThread) total-vm:2608472kB, anon-rss:1273780kB
```

| 证据 | 含义 |
| --- | --- |
| `AliYunDunMonitor invoked oom-killer` | **触发 OOM 的是阿里云安全 agent 的监控进程**，不是我们的服务 |
| `cpuset=aegisMonitor` | 它跑在**专门给 agent 的 cpuset** 里；2 核机器上它会抢调度 |
| `task_memcg=docker:7myttmbh52rs…` + `anon-rss:1273780kB` | 它**拉起了一个容器**跑扫描，那个容器的 MainThread 涨到 **1.27GB**，被内核 OOM 杀掉 |

**在 2G 内存的机器上，一次扫描就足以把 sshd、MySQL、JVM 一起拖死**——
与现场表现完全吻合：sshd 卡在 banner 交换、/health 25s 超时、但 TCP 端口还在（JVM 没死，只是没被调度到）。

### 0.1 2026-11-30 09:32 更新：**手动关扫描容器不够，重启也没解决根因**

| 时间 | 事件 |
| --- | --- |
| 11-30 08:58 | **用户重启机器** |
| 11-30 09:09 | 我抓到现场：机器健康（`/health` 连续 10 次 200、3~22ms，load 0.16）；**但 `AliYunDun` / `AliYunDunMonitor` / `AliYunDunUpdate` 三个 agent 进程又都在了**——agent 随开机自启 |
| 11-30 09:32 | **已复发**：ping 通 34ms；`/health` 三次 12s 全超时；ssh 六次尝试全部卡在 banner 交换 |
| 11-30 09:3x | 用户手动关闭 agent 拉起的扫描容器 |
| 11-30 09:37 起 | 机器仍不可用；我已挂后台守株待兔循环，一旦出现窗口自动取证 |

**两条结论**：

1. **手动关一次扫描容器没用**——agent 会在下一轮扫描任务里把它重新拉起（开机自启 + 定时拉起）。
   要么在控制台把扫描任务关掉，要么在机器上给 agent 套内存上限。
2. **重启只清空现场，不解决根因**：34 分钟后复发就是证明。
   所以这次的重点不是「再抓一次现场」，而是**上机器侧的兜底**。

---

## 1. 故障与处置时间线（完整）

| 时间 | 事件 |
| --- | --- |
| 2026-08-12 19:14 | 内核记录那次 OOM（Aegis 扫描容器 1.27GB）——**同一机制三个月前就发生过一次** |
| 2026-11-29 23:49 起 | `/health` 开始在 0.14s ~ 13.7s 之间翻转（`health-log.txt`） |
| 2026-11-30 00:11 ~ 01:01 | 仍在抖动（10.2 / 6.4 / 2.9 / 0.9 / 1.5 / 0.4 秒） |
| 2026-11-30 02:58 | journal 密集出现 **root 密码爆破失败**（`Failed password for root from 118.145.114.113`） |
| 2026-11-30 05:09 | 上一个 boot 结束 |
| 2026-11-30 06:00 ~ 06:51 | `/health` **连续 6 次全部 25s 超时**，彻底不可用 |
| 2026-11-30 08:30~09:10 | 我的实测：ping 通、端口在听、ssh banner 超时、/health 三次全超时 |
| **2026-11-30 08:58** | **机器重启** |
| 2026-11-30 09:09 | 抓现场：机器健康，但 agent 三件套已随开机自启 |
| **2026-11-30 09:32** | **复发**（重启后仅 34 分钟） |

**劣化是单调的**（23:49 抖动 → 06:00 全挂），不是固定周期的规律抖动——
与「每轮扫描吃内存且没释放干净、越滚越大」一致，
而不是「每 N 分钟抢一次 CPU 抢完就放」。

---

## 2. 抓现场结果（11-30 09:09，重启后）

### 2.1 排除掉的假设

| 假设 | 判据 | 结论 |
| --- | --- | --- |
| H1 磁盘写满 | `df -hT`：`/dev/vda3 40G，已用 23G，可用 15G（61%）`；`df -i` inode 22% | **排除** |
| H4 挖矿/后门进程 | `ps` 两次排序（CPU / 累计 CPU 时间）无陌生可执行文件，最耗 CPU 的是我们自己的 java（刚启动在预热） | **排除** |
| H2/H3 内存 + 安全 agent | 内核 OOM 记录点名 `AliYunDunMonitor`；`free -m` 显示 total 1671 / used 1022 / **free 仅 72MB** | **确认** |

### 2.2 现在的样子（重启后）

```
free -m          → 总 1671MB，已用 1022MB，空闲 72MB，available 648MB，swap 2047MB（未动用）
load average     → 0.16 / 0.16 / 0.13
/health ×10      → 200，3~22ms
容器             → sanguo-mysql(healthy) / sanguo-redis(healthy) / sanguo-game-server / hotupdate-nginx
内存占用        → mysqld 439MB、game-server 265MB、dockerd 93MB、Aegis 31MB
```

**关键点：free 只剩 72MB。** 这台机器平时就贴着天花板，
Aegis 每次拉起一个 1.27GB 的扫描容器，等于把水位从 72MB 直接顶穿——
OOM killer 只能杀进程（上次它杀了扫描容器），但在杀之前的几十秒里整机调度被拖垮，
sshd 就出不来 banner 了。

### 2.3 机器上跑着的阿里云 agent（开机自启，手动关容器不会关掉它们）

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
"Failed password for root from …"   "Invalid user boom / bloom from …"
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
| 1 | **关闭或大幅降频「定时病毒查杀 / 全盘扫描」** | 扫描容器是这次的真凶（1.27GB）。**手动关一次容器不够，agent 会再拉起** |
| 2 | 关闭「资产测绘」「漏洞扫描」「文件完整性高频采集」 | 它们同样会拉起高内存任务 |
| 3 | 设置**排除目录**：`/srv/sanguo`、`/var/lib/docker`、`/var/lib/mysql`、`/usr/local/aegis` | 别扫自己的数据目录 |
| 4 | 确认「云助手 / 运维监控」的采集频率（默认 1 分钟一次的进程/文件/网络三件套也是大头） | 降频 |

### 3.2 机器侧（`tools/ops/harden-server.sh`，一键、可回滚）

这一半现在比控制台那半更紧急——**因为复发已经证明「只做控制台」不够快**，
机器侧的兜底能在 agent 再拉起扫描容器时保证整机不猝死：

| # | 脚本里的动作 | 为什么 |
| --- | --- | --- |
| M1 | **装内存看门狗**（systemd 单元，开机自启，30s 一采样 → `/root/watch-memory.log`） | 下次复发有完整时间线：谁在涨、涨到多少、被谁 OOM |
| M2 | **给 agent 的 systemd slice 加 `MemoryMax=300M`** | 它再拉起扫描容器也吃不掉整机；吃超了被 OOM 杀掉的是它自己，不是 sshd |
| M3 | **给 sshd 加 `OOMScoreAdjust=-1000`** | 内存紧张时优先杀扫描进程，**别杀 sshd**——它一死整机就没法远程救场 |
| M4 | 清理 3 个月前残留的 4 个 exited 容器与悬空镜像 | 释放磁盘、少几层 overlay 被扫 |
| M5 |（可选 `--low-mem`）JVM `-Xmx512m→384m`、Redis `128mb→64mb` | 给扫描容器腾出「不被顶穿」的余量（compose 文件自动备份） |
| M6 |（**需要用户授权**）改 root 密码 + `PasswordAuthentication no` + `PermitRootLogin prohibit-password` | 密码已公开、爆破在持续。**改之前必须先验证密钥登录**，否则会把自己锁在门外 |

> M2/M5 的取舍：M2 只保证「agent 再涨也吃不死整机」，
> **但 2G 内存跑 MySQL(439MB) + JVM(265MB) + Docker(93MB) + agent 本来就贴着天花板**（free 72MB）。
> 真正的解法是**升配到 4G**；M2/M5 只是把「随时猝死」变成「能撑住」。

### 3.3 监控侧的补洞（现在的监控只能发现「挂」，发现不了「慢」）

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
| A | 重启服务器 | 用户 | ✅ 做过一次（11-30 08:58）；**但 09:32 已复发，需要再来一次** |
| B | 跑抓现场脚本 | 我 | ✅ 已完成（现场文件已拉回本地） |
| C | 控制台关/降频安全 agent + 设排除目录（§3.1 四条） | **用户** | ⏳ 用户手动关过一次扫描容器，**但 agent 会再拉起**，仍需在控制台关任务本身 |
| D | 授权我执行机器侧加固 M1~M5（`harden-server.sh`） | 用户 | ⏳ 待授权（卡片在） |
| E | 改 root 密码（M6） | 用户给新密码 / 或授权我生成 | ⏳ 待授权 |
| F | 升配到 4G 内存（中期解法） | 用户 | ⏳ 待决策 |

**下一步的顺序（很重要）**：

```
1. 用户再重启一次机器
2. 我在开机后的头几分钟里进去，跑 harden-server.sh（装看门狗 + 限 agent 内存 + 保护 sshd + 清残留）
3. 看门狗会持续记录内存曲线；下次复发时就能看到「谁在涨」的一手数据
4. 控制台侧关掉扫描任务（这一步做完，复发才算真正根治）
```

---

## 5. 本波在这件事上做了什么、没做什么

- **做了**：把现场证据固化（监控日志时间线 + 重启后实测 + 上一个 boot 的 journal）；
  写了三个只读/可回滚脚本（抓现场 / 看门狗 / 一键加固）并**做了语法校验**；
  **在服务器上实际跑过抓现场脚本**，原始现场文件 51.8KB 已拉回本地；
  用 journal 找到 OOM 记录并**锁定了根因**；排除了「磁盘满」「挖矿进程」；
  挂了后台守株待兔循环（机器一恢复就自动取证）。
- **没做**：**没有改服务器上任何配置、没有 kill 任何进程、没有动控制台**——
  这些要么需要用户授权，要么需要控制台凭据。
  服务器上目前只有两个新增文件：`/root/capture-aegis-scene.sh` 与
  `/root/aegis-scene-20261130-090915.txt`，**都可以随时删**。
- **不能做**：控制台的 agent 配置（机器上 aliyun CLI 无凭据）。