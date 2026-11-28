# 部署与回滚（1a-server-battle M4）

> 分支：`1a-server-battle` ｜ 执行：MiniMax ｜ 日期：2026-11-28
> 配套脚本：`scripts/deploy.sh`、`scripts/rollback.sh`、`scripts/sanguo-server.service`

---

## 0. 一句话版本

```bash
# 部署
bash scripts/deploy.sh <host> [user]

# 回滚
bash scripts/rollback.sh <host> [user]
```

其余细节（首次装机、目录、端口、JVM 参数、排查）见下文。

---

## 1. 目录结构

```
/opt/sanguo/
├── current -> releases/957cdcd-20261128-005300     # 当前生效版本（软链）
├── previous -> releases/84f33ab-20261127-221000    # 上一个版本（回滚用）
├── releases/                                       # 每个版本一个独立目录
│   ├── 957cdcd-20261128-005300/
│   │   ├── game-server.jar
│   │   └── shared-config/                           # 数值表跟着代码一起发
│   └── 84f33ab-20261127-221000/
├── dumps/                                           # OOM heap dump
└── logs/                                            # 应用侧日志（如启用文件日志）
```

**为什么是「版本目录 + 软链」而不是「直接覆盖 jar」**：

直接覆盖的问题是**没有中间安全态**——传到一半失败，服务器上就是半新半旧的文件，
而且没法回退（旧的已经被覆盖了）。版本目录的做法是：

1. 新版本传到一个**全新目录**，传完再切软链；
2. 切软链是**原子**操作（`ln -sfn` + `mv`），不存在「指向不存在的目录」的瞬间；
3. 旧版本目录**保留**，回滚就是再切一次软链，秒级完成。

所以：**部署脚本永远不删旧版本目录**。清理是独立的一步（见 §6）。

---

## 2. 首次装机（一次性）

### 2.1 系统准备

```bash
# Java 17
apt-get install -y openjdk-17-jdk-headless

# 服务账号
useradd -r -s /usr/sbin/nologin sanguo
mkdir -p /opt/sanguo/releases /opt/sanguo/dumps
chown -R sanguo:sanguo /opt/sanguo
```

### 2.2 systemd 单元

```bash
cp scripts/sanguo-server.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable sanguo-server
```

### 2.3 数据库

```sql
CREATE DATABASE sanguo DEFAULT CHARSET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'sanguo'@'%' IDENTIFIED BY '<密码>';
GRANT ALL PRIVILEGES ON sanguo.* TO 'sanguo'@'%';
```

**迁移不用手工跑**：应用启动时 Flyway 自动执行 `db/migration` 下的脚本
（`validate-on-migrate=true`、`repair-on-migrate=false`——脚本被改过就拒绝启动，
不自动 repair，因为「脚本被人改过」正是最该发现的时刻）。

> `sqlVersion` 与迁移脚本的编号必须同步：新增一个迁移脚本就把
> `shared-config/version.json` 的 `sqlVersion` 加 1。
> `SqlVersionChecker` 在启动时核对两者，不一致**拒绝启动**。

---

## 3. 运行参数

### 3.1 端口

| 项 | 值 | 说明 |
|---|---|---|
| HTTP / WS | `8080` | REST 与 WS **同进程同端口**（WS 路径 `/ws`） |
| WS 握手 | `Sec-WebSocket-Protocol: sanguo-v1, ticket.<b64>` | ticket 一次性，不进 URL |
| 健康检查 | `GET /api/health` | 部署脚本用它判定部署成功 |

### 3.2 JVM

| 参数 | 值 | 为什么 |
|---|---|---|
| `-Xms2g -Xmx2g` | 固定堆 | 堆大小随机器浮动会让 GC 行为随机器变，同一场战斗在不同机器上的结算耗时对不上，基准数据失去参考价值 |
| `-XX:+UseG1GC` | G1 | 大对象（战报）多，G1 的回收停顿比 Parallel 更可控 |
| `-XX:MaxGCPauseMillis=100` | 100ms | 战斗结算在请求线程里跑，长停顿直接表现为「点了没反应」 |
| `-XX:+HeapDumpOnOutOfMemoryError` | 开 | OOM 时自动 dump，不 dump 就只能靠猜 |
| `-XX:HeapDumpPath=/opt/sanguo/dumps` | 路径 | dump 文件很大，别写进系统盘 |

### 3.3 数据库连接池

`application-db.yml` 里：

| 参数 | 值 | 说明 |
|---|---|---|
| `maximum-pool-size` | 10 | 单实例 10 个连接足够；再高只会让 MySQL 端的并发争抢更激烈 |
| `minimum-idle` | 2 | 保底连接，避免流量突增时现建连接 |
| `connection-timeout` | 10000ms | 拿不到连接就快速失败，不要把请求挂死 |

---

## 4. 部署流程（脚本实际做的事）

```
[1/6] 构建        mvn -pl game-server -am package -DskipTests
[2/6] 准备发布目录  jar + shared-config 一起打进去
[3/6] 上传        tar | ssh → /opt/sanguo/releases/<commit>-<时间戳>/
[4/6] 切软链      previous ← current；current ← 新版本
[5/6] 重启        systemctl restart sanguo-server
[6/6] 健康检查    GET /api/health，10 次重试、每次间隔 5 秒
```

### 4.1 两个刻意的设计

**① 数值表跟着代码一起发。**
只发代码不发表＝线上拿着 A 版代码跑 B 版数值表。
战斗的 checksum 是**事件流**的哈希，事件流里的伤害数字由数值表决定——
表和代码对不上时，客户端复算的 checksum 与服务端下发的必然不等，
而这种问题在「打得过打不过」上完全看不出来。

**② 健康检查失败时脚本不自动回滚，而是打印排查信息并以非 0 退出。**
自动回滚会让「为什么部署失败」这个信息被吃掉——回滚之后一切正常，
没人知道刚才那一下是新代码的问题还是环境的问题。脚本把
`systemctl status` 与最近 60 行日志一起打出来，然后提示回滚命令，由人决定。

### 4.2 dry-run

```bash
bash scripts/deploy.sh <host> <user> --dry-run
```
只走构建与本地准备，**不连服务器**。用于验证构建能过。

---

## 5. 回滚

```bash
bash scripts/rollback.sh <host> [user]
```

做的事：

1. 读 `previous` 软链拿到回滚目标；没有就直接失败并列出可用版本；
2. 把当前版本记到 `previous`（**来回切换**用：滚回去还能再滚回来）；
3. `current` 指向旧版本，重启，健康检查。

回滚是**切软链**，不是「重新传一遍旧文件」——
重新传的过程中服务器上没有完整版本，出问题就两头都救不回来。

### 5.1 什么时候该回滚

| 症状 | 处置 |
|---|---|
| 健康检查不过、启动即崩 | 先看日志；确认是代码问题就回滚 |
| 战报 checksum 对不上 | **立刻回滚**：这是「客户端会拒绝这份战报」的级别 |
| 结算慢 / GC 抖 | 先看是不是流量问题；不是就回滚 |
| 数值不对（墙的位置变了） | **不要回滚**，那是数值表的问题，改表重发（见 §4.1 ①） |

---

## 6. 清理旧版本

部署脚本不删旧版本。清理单独做，**保留最近 5 个**：

```bash
ssh <user>@<host> 'cd /opt/sanguo/releases && ls -1dt */ | tail -n +6 | xargs -r rm -rf'
```

> 删之前先确认 `current` 与 `previous` 都不在待删列表里——
> `ls -1dt */` 按时间倒序，前 5 个是最近的，`current` 指向的必然在里面，
> 但 `previous` 有可能刚好是第 6 个（连续两次部署到同一个时间戳等情况）。

---

## 7. 排查

| 现象 | 命令 |
|---|---|
| 服务状态 | `systemctl status sanguo-server` |
| 最近日志 | `journalctl -u sanguo-server -n 100 --no-pager` |
| 跟日志 | `journalctl -u sanguo-server -f` |
| 配置版本 / 数值表加载 | 启动日志里的「配置加载完成 ... configVersion=0.19.0」 |
| DB 结构版本 | 启动日志里的「数据库结构版本校验通过 sqlVersion=13」 |
| checksum 不一致 | 日志里必须带 `traceId`（`GlobalExceptionHandler` 打业务异常时带） |

### 7.1 启动失败的三种典型原因

| 报错 | 原因 | 处置 |
|---|---|---|
| `数据库结构版本与配置声明不一致，拒绝启动` | `sqlVersion` 与迁移脚本编号没同步 | 补迁移脚本或改 `version.json` |
| `Flyway upgrade recommended: MySQL 9.6 is newer...` | 只是警告 | 无需处理 |
| `配置版本与服务端不一致` | 客户端 configVersion 与服务端不符 | 客户端热更对齐 |

---

## 8. 回滚演练

**每次发版前都应该演练一次**，而不是出事才第一次用：

```bash
# 1. 部署
bash scripts/deploy.sh <host> <user>

# 2. 确认当前版本
ssh <user>@<host> 'readlink -f /opt/sanguo/current'

# 3. 回滚
bash scripts/rollback.sh <host> <user>

# 4. 确认回到上一版本
ssh <user>@<host> 'readlink -f /opt/sanguo/current'

# 5. 再滚回新版本（previous 已经指向它了）
bash scripts/rollback.sh <host> <user>
```

演练的产出要记进 `doc/reports/1a-4-性能与运维.md`：
两个版本的 commit、回滚耗时、健康检查结果。
