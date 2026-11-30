# 服务器 CPU 抽搐与 Aegis 处置（8.145.55.171）

> **日期**：2026-11-30　**状态**：**机器当前不可用；抓现场等用户重启后执行**
> **分支**：`2a-wave4`　**脚本**：`tools/ops/capture-aegis-scene.sh`（只读）

---

## 1. 现象

| 观测 | 表现 |
| --- | --- |
| `GET http://8.145.55.171:8080/health` | 响应时间在 **0.14s ~ 25s（超时）** 之间翻转；同一时刻的多次探测差异极大 |
| `ssh root@8.145.55.171` | TCP 能连上（22 端口开着），但**卡在 banner 交换阶段超时**——sshd 起不来/出不来 banner |
| `ping` | 一直通，34ms，0 丢包 |
| 容器 | `sanguo-mysql` + `sanguo-game-server` + `sanguo-redis` + `hotupdate-nginx`（重启前的部署状态） |

---

## 2. 时间线（实测证据）

### 2.1 监控日志（`E:\youxiworkspace\_tmp\health-log*.txt`）

```
health-log.txt   11-29 23:49 ~ 11-30 00:09
  23:49:55 200 1.646s      00:04:36 200 0.728s
  23:50:52 200 13.675s     00:05:32 200 0.140s
  23:52:01 200 9.010s      00:06:27 200 2.000s
  23:53:05 200 6.988s      00:07:25 200 10.664s
  23:54:08 200 13.654s     00:08:31 200 0.806s
  23:55:17 000 25.013s（超时）            00:09:27 200 4.012s

health-log2.txt  11-30 00:11 ~ 06:51
  00:11:16 200 10.230s     05:59:44 000 25.011s（超时）
  00:21:27 200  6.401s     06:10:09 000 25.006s
  00:31:34 200  2.986s     06:20:34 000 25.005s
  00:41:37 200  0.897s     06:31:00 000 25.006s
  00:51:38 200  1.471s     06:41:25 000 25.013s
  01:01:40 200  0.443s     06:51:50 000 25.003s
```

**读出来两件事**：

1. 抖动不是「周期性规律抖动」，而是**逐步劣化**：23:49~01:00 之间在快慢之间跳，
   06:00 之后**彻底连不上**（每 10 分钟一次探测全部超时）。
2. 劣化是**单调的**（越跑越差），这一点很重要——它更像**资源被逐渐吃光**（磁盘/IO/内存），
   而不是某个定时任务在规律地抢 CPU。

### 2.2 本轮（11-30 08:30~09:10）实测

```
ping 8.145.55.171        → 3/3 通，34ms
Test-NetConnection :22   → True（端口开着）
Test-NetConnection :8080 → True（端口开着）
ssh（密钥登录）          → Connection timed out during banner exchange
GET /health ×3          → 三次全部 25s 超时（000）
```

**判定：JVM 活着（8080 在监听）但整机被饿死。**
如果是应用自身的线程池打满，TCP 监听与 sshd 不会同时失灵；
而 sshd 连 banner 都发不出来，说明**内核层面没有调度到它**——这已经超出应用故障的范围。

---

## 3. 候选根因与判定树

抓现场脚本会一次性把四个方向的证据都收上来，跑完按这张表对号入座：

| # | 候选根因 | 现场判据 | 处置 |
| --- | --- | --- | --- |
| H1 | **磁盘写满**（MySQL 数据目录 / docker overlay / 日志） | `df -h` 显示 / 或 /var 接近 100%；`df -i` inode 耗尽 | 清日志与 docker 悬空镜像；给日志加轮转；加磁盘告警 |
| H2 | **阿里云 Aegis / 云监控 agent 扫盘** | `ps -ef` 里 aegis / cloudmonitor 进程 CPU 高；其 `/proc/<pid>/io` 里 write_bytes 持续暴涨；fd 数上万 | 阿里云控制台关闭/降频该 agent，或把数据目录加进排除清单 |
| H3 | **内存打满 + swap 抖动** | `free -h` available 极低；`vmstat` 里 si/so 非 0；`dmesg` 有 OOM | 降 MySQL buffer pool / JVM 堆；或加内存（2G 跑 MySQL+JVM 本来就紧） |
| H4 | **外部扫描/挖矿**（异常进程） | `ps aux --sort=-%cpu` 里有不认识的可执行文件；外连 `ss -antp` 有可疑外连 | kill + 查入口（弱口令/未授权）；改密钥登录、关 root 密码登录 |

> 计划里写的是「确认是否 AliYunDun 扫描」。**H2 是首选怀疑对象，但 H1 的可能性不低**——
> 「逐步劣化 + 最终彻底不可用 + sshd 也起不来」非常符合磁盘写满后 MySQL 与日志写入全面阻塞的表现，
> 而 Aegis 扫盘通常是**周期性**的（不会单调劣化）。
> 所以脚本把 `df`/`du` 与 agent 的 IO 计数都收上来——**看数据说话，不预设结论**。

---

## 4. 重启后请立刻做的事（5 分钟窗口）

重启后**越早跑越好**（agent 的高 CPU 窗口可能几十分钟一轮）。

```bash
# 方式一（推荐，不落盘到服务器）：从本机直接把脚本喂给远端
ssh -i "C:/Users/叶/.ssh/id_ed25519_claude" root@8.145.55.171 'bash -s' < E:\youxiworkspace\game-2a-wave4\tools\ops\capture-aegis-scene.sh

# 方式二：先 scp 过去再跑
scp -i "C:/Users/叶/.ssh/id_ed25519_claude" E:\youxiworkspace\game-2a-wave4\tools\ops\capture-aegis-scene.sh root@8.145.55.171:/root/
ssh -i "C:/Users/叶/.ssh/id_ed25519_claude" root@8.145.55.171 'bash /root/capture-aegis-scene.sh'
```

脚本会在服务器上生成 `/root/aegis-scene-<时间戳>.txt`，内容包含：

- 负载、CPU/IO/Memory pressure；
- `ps` 三张表（按 CPU / 内存 / **累计 CPU 时间**排序，累计时间那张最能看出「谁在长时间烧 CPU」）；
- `docker stats` / `docker ps`；
- **aegis / cloudmonitor 等安全 agent 的进程、fd 数、线程数、IO 计数**；
- `df -hT` / `df -i` / `du`（一级目录与 /var、/srv 占用）；
- `dmesg` 尾部与 OOM 线索、sshd journal、容器日志尾部；
- 紧接着连打 10 次 `/health`（看抖动是否还在）。

拿到文件后：

```bash
scp -i "C:/Users/叶/.ssh/id_ed25519_claude" root@8.145.55.171:/root/aegis-scene-*.txt E:\youxiworkspace\_tmp\
```

然后把文件给我（或贴关键片段），我按 §3 的判定树给处置方案。

---

## 5. 处置方案（按根因分，含「现在就能做的预防」）

### 5.1 若判定为 H2（Aegis / 云监控扫盘）

1. **控制台侧**（需要用户在阿里云 ECS 控制台操作，机器上 aliyun CLI **无凭据**）：
   - 安全中心 → 云安全中心 → 资产管理/安全配置 → **关闭或降频** 病毒扫描/资产采集；
   - 运维监控 → 监控与日志 → 停止高频采集项（进程/文件/网络三件套）；
   - 若有「自定义防护目录/排除目录」：把 `/srv/sanguo`、`/var/lib/docker`、`/var/lib/mysql` 加进排除。
2. **机器侧**（拿到控制台配置后）：确认 agent 进程 CPU 回落、`/health` 稳定在 1s 内。
3. **兜底**：阿里云控制台的「安全组」与「云助手」里停掉对应 agent 进程只是临时手段，
   **下次 agent 自启会复活**，所以必须走控制台配置。

### 5.2 若判定为 H1（磁盘写满）

```bash
# 先看谁在吃盘（脚本已经跑过 du，这里是复核命令）
du -x -h --max-depth=2 /var /srv 2>/dev/null | sort -h | tail -25

# 常见清理点
docker system df                 # 看镜像/容器/卷占用
docker image prune -a -f         # 悬空镜像（谨慎：会删掉未推送的镜像）
journalctl --vacuum-time=7d      # 系统日志
rm -f /var/lib/docker/containers/*/*-json.log   # 容器日志（先配轮转再删）
```

**预防**（这次一并做掉）：

- 给 Docker 配 `daemon.json` 的 `log-opts: {max-size: 50m, max-file: 3}`；
- MySQL 容器加慢查询日志轮转；
- 磁盘使用率 >80% 告警（现在的监控只盯 `/health`，盯不到「慢但没死」）。

### 5.3 若判定为 H3（内存/swap 抖动）

- 机器只有 2 核 2G，MySQL（buffer pool 64M）+ JVM（-Xmx512m）+ Redis（128M）+ nginx 已经偏紧；
- 处置：临时把 JVM 堆降到 `-Xmx384m`、MySQL `innodb_buffer_pool_size` 降到 32M；
- 中期：升配到 4G（这台的瓶颈本来就是内存）。

### 5.4 若判定为 H4（外部进程）

- `ss -antp | head -50` 找外连；`ps -eo pid,etime,cmd --sort=-etime | head -30` 找老进程；
- **立刻做的事**：`docs/infra/服务器.md` 里 root 密码已经出现在聊天记录里，**必须改掉**；
  并把 `PasswordAuthentication no` + `PermitRootLogin prohibit-password` 写进 `/etc/ssh/sshd_config` 后重启 sshd；
- 本波**不改服务器上的任何配置**（等抓完现场再说），改配置需要用户确认。

---

## 6. 需要用户做的事

| # | 事项 | 为什么必须用户做 |
| --- | --- | --- |
| A | **重启服务器**（计划 §7 第 5 条就是「等用户重启后抓现场」） | 重启会销毁现场证据；但不重启机器已经不可用，也没法采集 |
| B | 重启后 5 分钟内跑抓现场脚本（或授权我跑） | agent 的高 CPU 窗口可能几十分钟一轮，晚一步就抓不到 |
| C | 把 `aegis-scene-*.txt` 拿回来给我 | 我按 §3 判定树给处置方案 |
| D | 若判定为 H2，需要在**阿里云控制台**关/降频安全 agent | 机器上的 aliyun CLI **没有凭据**，改不了控制台配置 |
| E | 改 root 密码 + 关闭密码登录 | 密码已出现在聊天记录里，这是基础设施卫生，与本次故障无关但同等重要 |

---

## 7. 本波在这件事上做了什么、没做什么

- **做了**：把现场证据固化（监控日志时间线 + 今天的连通性实测）；写了只读抓现场脚本并**做了语法校验**
  （Git Bash `bash -n` 通过）；写好判定树与四条处置路径；
  确认了「服务端自身不是根因」的关键证据（JVM 活着、端口在听、劣化单调）。
- **没做**：**没有重启、没有改服务器上任何配置、没有 kill 任何进程**——这些都要用户授权，
  且在拿到现场之前改会把证据抹掉。
- **不能做**：控制台的 agent 配置（机器上 aliyun CLI 无凭据）。