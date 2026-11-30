#!/usr/bin/env bash
# =====================================================================
# 服务器加固（重启后执行，一次性、可回滚）。
#
# 授权范围（2026-11-30 用户拍板）：装看门狗 + 保护 sshd + 清残留容器。
# **不动业务 JVM/Redis 参数**；**不改 root 密码**（密码另议）。
#
# 现场结论（doc/reports/2a-wave4-5）：
#   阿里云 agent 自己的 cgroup 已自限 300MB，吃掉 1.27GB 的是**它拉起的 docker 扫描容器**，
#   那个容器在 docker 的 cgroup 里、agent 的上限管不到 → 只能靠看门狗自动掐掉。
#   本脚本因此做三件事：装看门狗（含自动掐失控容器）、给 sshd 加 OOM 保护、清残留。
#
# 用法（服务器上，root）：bash harden-server.sh
# 回滚：
#   systemctl disable --now watch-memory.service
#   rm -f /etc/systemd/system/watch-memory.service /usr/local/bin/watch-memory.sh
#   rm -f /etc/systemd/system/sshd.service.d/oom.conf && systemctl daemon-reload && systemctl restart sshd
# =====================================================================

set -u

echo "=== 1/3 装内存看门狗（含自动掐失控扫描容器） ==="
if [ ! -f /root/watch-memory.sh ]; then
    echo "!! /root/watch-memory.sh 不存在：先 scp watch-memory.sh 到 /root/ 再跑本脚本"
    exit 1
fi
cp /root/watch-memory.sh /usr/local/bin/watch-memory.sh
chmod +x /usr/local/bin/watch-memory.sh
cat > /etc/systemd/system/watch-memory.service <<UNIT
[Unit]
Description=memory watchdog for the sanguo server (30s sampling + runaway container cull)
After=multi-user.target docker.service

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
sleep 2
systemctl is-active watch-memory.service
echo "  看门狗已启动（开机自启），日志：/root/watch-memory.log"

echo "=== 2/3 给 sshd 加 OOM 保护 ==="
# 为什么要：内存紧张时内核要杀进程；sshd 一死，整机就没法远程救场了。
# 保护 sshd = 让它成为最后被杀的那个。
if sshd -t 2>/dev/null; then
    mkdir -p /etc/systemd/system/sshd.service.d
    cat > /etc/systemd/system/sshd.service.d/oom.conf <<UNIT
[Service]
# 内存吃紧时优先杀别的进程（例如失控的扫描容器），别杀 sshd
OOMScoreAdjust=-1000
UNIT
    systemctl daemon-reload
    if systemctl restart sshd; then
        echo "  sshd 已重启，OOMScoreAdjust=-1000 生效"
    else
        echo "  !! sshd 重启失败，回滚 drop-in"
        rm -f /etc/systemd/system/sshd.service.d/oom.conf
        systemctl daemon-reload
        systemctl restart sshd || true
    fi
else
    echo "  !! sshd -t 校验没过，不动 sshd 配置"
fi

echo "=== 3/3 清理残留容器与悬空镜像 ==="
# 这几个都是 3 个月前 Exited 的构建容器（npm/apt），业务早就不用了。
docker container prune -f | tail -3
docker image prune -f | tail -3

echo "=== 验证 ==="
free -m | head -3
df -h / | tail -1
echo "watchdog: $(systemctl is-active watch-memory.service)"
echo "sshd oom_score_adj: $(cat /proc/$(pgrep -o sshd)/oom_score_adj 2>/dev/null)"
echo "aegis cgroup 上限（agent 自带 300MB，扫描容器不在其中）:"
for c in aegis aegisMonitor; do
    echo "  $c max=$(cat /sys/fs/cgroup/$c/memory.max 2>/dev/null) current=$(cat /sys/fs/cgroup/$c/memory.current 2>/dev/null)"
done
docker ps --format "{{.Names}} {{.Status}}"
curl -s -o /dev/null -w "health %{http_code} %{time_total}s\n" --max-time 5 http://127.0.0.1:8080/health
echo ""
echo "完成。看门狗日志：tail -f /root/watch-memory.log"