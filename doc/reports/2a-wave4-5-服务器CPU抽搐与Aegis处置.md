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
---

## 9. 结论（2026-11-30 12:59 扫描窗口验证通过）

### 9.1 验证结果

| 检查项 | 结果 |
| --- | --- |
| 扫描容器（`docker ps -a --filter ancestor=nousresearch/hermes-agent`） | **空 —— 没出现** ✓ |
| hermes 镜像有没有被重新拉回 | **空 —— agent 根本没尝试启动扫描** ✓ |
| 看门狗「失控容器」掐除记录 | **0 次**（没出现需要掐的东西） |
| 本次 boot 的 OOM 击杀 | **0 次** |
| 机器 | uptime 42 分钟、**load 0.00**、available 648MB、磁盘 45%、四容器全绿、`/health` 3.6ms |
| 外部监控（12:36~12:58，含 12:47~12:55 窗口） | 每 2 分钟一次，**全部 200、89~133ms** |

### 9.2 对照历史：这次没有复发

| 开局 | 开机后多久出事 | 当时触发点 |
| --- | --- | --- |
| 11-29 23:49 起 | 6 小时后彻底卡死 | Aegis 定时拉起 hermes 扫描容器 |
| 09:59 那次重启 | **34 分钟**（09:32）复发 | 同上（agent 自己把扫描容器拉起来了） |
| **12:17 这次重启** | **42 分钟已越过窗口（30~35 分钟），零异常** | 无 |

**结论：用户在阿里云控制台关掉安全 agent 的定时扫描任务 = 根治。**

第二道防线（看门狗掐容器）和第三道（OOM 优先级）**一次都没用上**——
因为根子已经被拔掉了。这正是想要的结果：
**防线是兜底，不是主力；主力是「别让那个 2.74GB 的容器上机」。**

### 9.3 这台机器现在还剩什么

| # | 事项 | 性质 |
| --- | --- | --- |
| 1 | root 密码仍在被爆破（agent 日志里有 `SSH_CRACK`、`invalid user: ubuntu`） | **安全问题，仍需处理** |
| 2 | 2G 内存的余量（free 71MB / available 648MB） | **容量问题，建议升配 4G** |
| 3 | 看门狗 + OOM 优先级 | 兜底，建议**保留**（每 30 秒一条，成本可忽略；机器再出问题它就是证据链） |
| 4 | 服务器上遗留的一次性排查脚本 | 已清理，只留工具箱 |

---

## 10. 工具箱（`tools/ops/`）

| 脚本 | 作用 |
| --- | --- |
| `capture-aegis-scene.sh` | 抓现场（只读，出一份现场文件） |
| `watch-memory.sh` | 看门狗：30s 采样 + 失控容器掐除 + OOM 优先级维护（开机自启） |
| `harden-server.sh` | 一键加固：装看门狗 + sshd OOM 保护 + 清残留容器 |
| `verify-wave4-migration.sh` | 部署后核 MySQL 侧（V25 / 装备搬迁 / sqlVersion） |

> **这台机器的操作纪律**（写在报告里，也写在我自己的习惯里）：
> 排查一律**从外部看**（只发 HTTP）；登机只跑**轻命令**；
> **禁止**在服务器上 grep 大目录 / `docker system df` / 全盘 `find`——
> 2G 的机器离「被一条重命令压垮」只差一步（11-30 11:32 那次复发就是我自己的重 IO 排查造成的）。
### 8.9 2026-11-30 12:27：hermes 镜像已删除（用户指示）

```
docker rmi nousresearch/hermes-agent:latest      # 2.74GB
docker rmi hermes-webui:0.6.41-redev             # 1.42GB
```

| 项 | 删前 | 删后 |
| --- | --- | --- |
| hermes 相关镜像 | 2 个（2.74GB + 1.42GB） | **0 个** ✓ |
| 磁盘 `/` | 40G 已用 18G（48%） | 40G 已用 17G（**45%**） |
| 业务容器 | 4 个全绿 | 4 个全绿 ✓ |
| `/health` | 3.2ms | 3.2ms ✓ |

> **实际释放约 1GB，而不是 4.16GB**：两个镜像的大部分层与别的镜像共享，只回收了独占层。

**一个有用的副作用**：镜像没了，agent 再想拉起扫描容器**必须先重新下载 2.74GB**。
那会在磁盘占用与网络流量上留下明显动静（而不是像之前那样静悄悄涨到 1.27GB），
等于给这个故障装了个**响亮的报警器**：

- 下载动作 → agent 日志与网络可见；
- 容器起来开始涨内存 → 看门狗 30 秒内掐掉（阈值 400MB）；
- 万一它涨得比业务进程还快 → 内核 OOM 先杀它（agent 侧已抬到 +500）。

**三道防线现在都在**：控制台关任务（根治层）→ 看门狗掐容器（兜底层）→ OOM 优先级（保命层）。
### 8.6 2026-11-30 12:22 补：业务容器的 OOM 保护已补上（用户重启后执行）

用户 12:17 重启了机器。新 boot 复核：

| 项 | 状态 |
| --- | --- |
| 开机 | 5 分钟、load 0.05、四个业务容器全绿、health 3.7ms |
| hermes 扫描容器 | **没有出现** ✓ |
| 本次 boot 的 OOM 击杀 | **无** ✓ |
| 看门狗 | `active` + `enabled`，**开机自启自动恢复了采样** ✓ |

### 8.7 OOM 保护矩阵（已全部落地并逐项验证）

| 进程 | oom_score_adj | 含义 |
| --- | --- | --- |
| `sshd`（含全部子进程） | **-1000** | 最后被杀——它一死整机就没法远程救场 |
| `sanguo-mysql` | **-500** | 业务最后被杀（mysqld/java 都是单进程多线程，写主 PID 即覆盖全部线程） |
| `sanguo-game-server` | **-500** | 同上 |
| `sanguo-redis` / `hotupdate-nginx` | -500 | 看门狗每轮统一覆盖 |
| `AliYunDun`（aegis cgroup） | **+500** | **agent 优先被杀**——它才是元凶 |
| `AliYunDunMonitor`（aegisMonitor cgroup） | **+500** | 同上 |

> **两个实现细节**：
> ① 这台机器的 docker 版本**不支持 `docker update --oom-score-adj`**（报 unknown flag），
>    所以改成由看门狗每 30 秒往 `/proc/<pid>/oom_score_adj` 重放一次——
>    **容器重建后 30 秒内自动补上**，比 docker update 更难漏。
> ② agent 侧的 +500 是对 `aegis`/`aegisMonitor` 两个 cgroup 里的**每个进程**写的
（不写的话，agent 自己就是那个"内存紧张时被挑中"的倒霉蛋——
上次被杀的是扫描容器，这次可能轮到 mysqld）。

### 8.8 还差一次验证：扫描窗口

历史上扫描容器在**开机后 30~35 分钟**出现（09:59 那次 09:32 复发）。
本次开机 12:17 → 关键窗口 **12:47~12:55**。
到点我会只看两件事（轻命令）：

1. `docker ps -a --filter ancestor=nousresearch/hermes-agent` 有没有出现；
2. 看门狗日志里有没有「失控容器」掐除记录。

如果扫描容器**不再被拉起** → 你在控制台关掉的动作是根治，这台机器的病根就除了。
如果它**又出现了** → 说明关的不是那个任务（还有别的路径在拉它），我会顺着日志再追一层。
---

## 8. 2026-11-30 11:15~11:35 更新：根因闭环 + 再次复发（含一次我的操作失误）

### 8.1 根因闭环：吃内存的就是 Aegis 的扫描引擎容器 `hermes-agent`

用户已在控制台关掉定时扫描任务。复核后**扫描容器确实没在跑**（`docker ps` 只有四个业务容器），
但顺着 agent 目录扒出了确凿证据链：

| 证据 | 内容 |
| --- | --- |
| 本地镜像 | `nousresearch/hermes-agent:latest` **2.74GB**，另有 `hermes-webui:0.6.41-redev` 1.42GB |
| 镜像创建时间 | **2026-08-12T01:42:45Z** —— 与 8 月 12 日那次 OOM **同一天** |
| agent 目录 | `/usr/local/aegis/AliSecCheckTmp/data/linux-hermes-check.log` —— hermes 就是 Aegis 的查杀引擎 |
| 11-29 23:39:26 | `exception info: {"aliyundunmonitor_avg_cpu":"0","aliyundunmonitor_avg_cpu_100times":"72"}` → **AliYunDunMonitor 的 CPU 在 100 次采样里飙到 72** |
| 11-29 23:43~23:56 | `[Warn] rund pod proc scan slow, cost: 16400 / 11300 / 36300 ms` → **扫描容器把进程扫描拖慢到 11~36 秒** |
| 11-30 00:05~00:07 | `[Warn] high rio, io is 22023 / 20532 / 25980 / 33088` → **IO 队列积压 2~3 万** |

**对照监控日志**：`/health` 在 23:49~23:56 是 13.7s / 9.0s / 7.0s / 13.7s，00:05 之后 0.7s → 0.14s → 2.0s → 10.7s → 0.8s。
**时间点逐条对得上**：扫描慢 11~36 秒 ↔ health 13.7 秒；IO 积压 2~3 万 ↔ 整机卡死而端口还在。

> **一句话**：Aegis 定时拉起 hermes-agent 做查杀 → 容器吃到 1.27GB → 进程扫描被拖成十几秒、IO 队列堆到 3 万 → sshd 出不来 banner、/health 25s 超时。

### 8.2 控制台关闭的效果（11:15 核实）

| 项 | 状态 |
| --- | --- |
| 扫描容器 | **没有在跑** ✓ |
| agent 本体 | 还在（AliYunDun 0.4%、AliYunDunMonitor 0.8%）——它还负责进程采集、文件哈希上报、**SSH 爆破审计**，这些无害 |
| aegis cgroup | 10MB / 23MB（上限 300MB），有界 |
| 整机 | uptime 1:16、**load 0.05**、free 398MB、磁盘 48%、`/health` **2.7ms** |
| 看门狗 | 73 个采样、**73/73 health 全 200**、自动掐除 0 次 |

### 8.3 11:32 再次复发 —— 这次触发点是**我自己**

11:15 一切正常；11:20 我跑了一条重 IO 的排查命令：

```
grep -rh "rund pod proc scan slow|high rio" /usr/local/aegis/.../yun_dun_monitor_log/   # 扫整个 agent 日志目录
docker system df                                                                  # 遍历镜像层
```

结果：11:25 起 `/health` 从 2.7ms 劣化到 9.4s、4.4s，ssh **连续 8 次卡在 banner 交换**，进不去。

**这是我的操作失误**：在 2G 内存、平时 free 只有 400MB 的机器上，全量 grep 大日志目录 + `docker system df`
足以把 IO 压满——**这台机器现在离"被一条重命令压垮"只差一步**。

**已经改掉的纪律**（本轮起对这台机器执行）：

- 排查一律**从外部看**（只发 HTTP 请求，不登服务器）；
- 登机只跑**轻命令**（`uptime` / `free` / `docker ps` / `ps --sort=-%cpu | head`）；
- **禁止**在服务器上 grep 大目录、`docker system df`、大范围 `find`；
- 已挂外部轻量监控（`_tmp/health-log3.txt`，2 分钟一次，只发 HTTP）。

### 8.4 加固还缺一块：**业务容器没有 OOM 保护**

8 月 12 日那次被杀的是扫描容器（它最大，1.27GB）。但**如果扫描容器涨得没那么大，被杀的就可能是我们的业务进程**：

| 进程 | RSS | 有没有 OOM 保护 |
| --- | --- | --- |
| mysqld | 400MB | ❌ |
| java（game-server） | 240MB | ❌ |
| sshd | 16MB | ✅（本轮已加 -1000） |
| agent（AliYunDun*） | 30MB | 靠 cgroup 300MB 上限 |

旁证：`/health` 返回的 `uptimeMs` 显示 **game-server 容器的 JVM 在本次开机约 10:08 重启过**（开机 09:59，
但 JVM 只活了 83 分钟）——那次重启**疑似**是被 OOM/容器重启策略打下来的，待下次登机用 `dmesg` 复核。

**建议的下一步加固**（等你点头，2 条命令，不改任何业务资源参数）：

```bash
# 业务容器给 OOM 保护：内存吃紧时先杀 agent，别杀 mysql / 游戏服
docker update --oom-score-adj=-500 sanguo-mysql sanguo-game-server
# agent 优先被杀（配合 cgroup 300MB 上限，形成双保险）
echo 500 > /sys/fs/cgroup/aegisMonitor/cgroup.procs   # 由看门狗每轮写入更稳
```

**中期**：这台 2G 机器跑 MySQL(400M) + JVM(240M) + Docker(71M) + agent(30M)，
再留 400MB 余量给 buff/cache —— **升配 4G 才是真解**；加固只是把"随时猝死"变成"偶尔卡"。

### 8.5 现在需要用户做的

| # | 事项 | 说明 |
| --- | --- | --- |
| 1 | **再重启一次机器** | 现在又卡住了，外部监控显示 health 已劣化；重启后看门狗自动恢复采样（它开机自启） |
| 2 | 确认控制台的任务是真关了 | 复核结论：扫描容器**当前没跑**，但这 90 分钟里它也没出现过，**还没验证过"关掉之后它不再被拉起"** |
| 3 | 授权 §8.4 的两条 OOM 保护命令 | 只加保护、不动资源参数 |
| 4 | 考虑升配 4G | 唯一的根治级动作 |