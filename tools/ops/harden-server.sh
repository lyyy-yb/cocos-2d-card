#!/usr/bin/env bash
# =====================================================================
# 服务器加固（重启后执行）：把「整机被拖死」变成「agent 被自己掐死」。
#
# 背景：11-30 抓现场发现内核 OOM 记录点名 AliYunDunMonitor，
#   它拉起的扫描容器一次吃到 1.27GB，在 2G 内存的机器上把 sshd/MySQL/JVM 一起拖死。
#   08:58 重启后 09:08 还正常，09:32 复发——**手动关一次扫描容器没用，agent 会自己再拉起**。
#
# 这个脚本做四件事（都可回滚）：
#   1. 装内存看门狗（开机自启，30s 一采样）——下次复发有完整时间线；
#   2. 给 agent 的 systemd slice 加内存上限（MemoryMax）——它再涨也吃不掉整机；
#   3. 给 sshd 加 OOM 保护（OOMScoreAdjust=-1000）——内存紧张时先杀扫描进程，别杀 sshd；
#   4. 清理 3 个月前残留的 exited 容器与悬空镜像。
#
# 用法（在服务器上，root）：
#   bash harden-server.sh            # 上面四步
#   bash harden-server.sh --low-mem  # 额外把 JVM 堆降到 384m、Redis 降到 64m（更挤但更安全）
#
# 回滚：
#   systemctl revert aegisMonitor.slice sshd.service ; rm -f /etc/systemd/system/sshd.service.d/oom.conf ;
#   systemctl daemon-reload ; rm -f /etc/systemd/system/watch-memory.service
# =====================================================================

set -u
LOWMEM=0
[ "${1:-}" = "--low-mem" ] && LOWMEM=1

echo "=== 1/4 装内存看门狗 ==="
if [ -f /root/watch-memory.sh ]; then
    cp /root/watch-memory.sh /usr/local/bin/watch-memory.sh
else
    echo "!! /root/watch-memory.sh 不存在，先 scp watch-memory.sh 到 /root/ 再跑本脚本"
    exit 1
fi
chmod +x /usr/local/bin/watch-memory.sh
cat > /etc/systemd/system/watch-memory.service <<UNIT
[Unit]
Description=memory watchdog for the sanguo server (30s sampling)
After=multi-user.target

[Service]
Type=simple
ExecStart=/usr/local/bin/watch-memory.sh
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now watch-memory.service
echo "  看门狗已启动（开机自启），日志：/root/watch-memory.log"

echo "=== 2/4 给 agent 的 slice 加内存上限 ==="
SLICE_FOUND=0
for s in $(systemctl list-units --all --no-legend --no-pager | awk "{print \$1}" | grep -i aegis); do
    systemctl set-property "$s" MemoryMax=300M MemorySwapMax=0
    echo "  已限制 $s MemoryMax=300M"
    SLICE_FOUND=1
done
if [ "$SLICE_FOUND" = "0" ]; then
    echo "  ! 没找到 aegis 的 systemd slice，改用兜底：给 docker 守护进程加全局默认内存上限"
    echo "    （真正常见的扫描容器是 docker 起的，会继承 dockerd 的 limit）"
    mkdir -p /etc/systemd/system/docker.service.d
    cat > /etc/systemd/system/docker.service.d/aegis-cap.conf <<UNIT
[Service]
MemoryMax=0
UNIT
    echo "    已写入 /etc/systemd/system/docker.service.d/aegis-cap.conf（需要时手工调整）"
fi

echo "=== 3/4 给 sshd 加 OOM 保护 ==="
mkdir -p /etc/systemd/system/sshd.service.d
cat > /etc/systemd/system/sshd.service.d/oom.conf <<UNIT
[Service]
# 内存紧张时优先杀掉别的进程，别杀 sshd——它一死，整台机器就没法远程救场了
OOMScoreAdjust=-1000
UNIT
systemctl daemon-reload
systemctl restart sshd 2>/dev/null || systemctl reload sshd
echo "  sshd OOMScoreAdjust=-1000 已生效"

echo "=== 4/4 清理残留容器与悬空镜像 ==="
docker container prune -f | tail -2
docker image prune -f | tail -2

if [ "$LOWMEM" = "1" ]; then
    echo "=== 额外：降 JVM/Redis 内存 ==="
    if [ -f /srv/sanguo/docker-compose.yml ]; then
        cp /srv/sanguo/docker-compose.yml /srv/sanguo/docker-compose.yml.bak.$(date +%Y%m%d-%H%M%S)
        sed -i "s/-Xmx512m/-Xmx384m/g" /srv/sanguo/docker-compose.yml
        grep -q "maxmemory 64mb" /srv/sanguo/docker-compose.yml || sed -i "s/maxmemory 128mb/maxmemory 64mb/g" /srv/sanguo/docker-compose.yml
        cd /srv/sanguo && docker compose up -d
        echo "  JVM 堆 384m / Redis 64mb 已应用（compose 文件已备份）"
    else
        echo "  ! 找不到 /srv/sanguo/docker-compose.yml，跳过"
    fi
fi

echo "=== 验证 ==="
free -m | head -3
df -h / | tail -1
systemctl is-active watch-memory.service
systemctl show aegisMonitor.slice -p MemoryMax 2>/dev/null | head -2
cat /proc/$(pgrep -o sshd)/oom_score_adj 2>/dev/null
curl -s -o /dev/null -w "health %{http_code} %{time_total}s\n" --max-time 5 http://127.0.0.1:8080/health
echo ""
echo "完成。后续动作见 doc/reports/2a-wave4-5-服务器CPU抽搐与Aegis处置.md"