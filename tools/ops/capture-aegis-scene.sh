#!/usr/bin/env bash
# =====================================================================
# 抓 CPU 抽搐现场（只读，不改任何东西）
#
# 背景：8.145.55.171 从 2026-11-29 23:50 起出现周期性 CPU 抽搐，
#   表现为 /health 响应时间在 0.14s ~ 25s（超时）之间翻转，
#   ssh 连上后卡在 banner 交换阶段（sshd 被饿死）。
#   2026-11-30 06:00 之后 /health 持续超时，机器已不可用。
#
# 用法（重启之后立刻跑，越早越能抓到现场）：
#   ssh -i ~/.ssh/id_ed25519_claude root@8.145.55.171 'bash -s' < capture-aegis-scene.sh
# 或先 scp 上去再执行：
#   scp -i ~/.ssh/id_ed25519_claude capture-aegis-scene.sh root@8.145.55.171:/root/
#   ssh -i ~/.ssh/id_ed25519_claude root@8.145.55.171 'bash /root/capture-aegis-scene.sh'
#
# 脚本只读：只跑 top/ps/docker stats/df/du/journalctl 之类，不 kill、不改配置。
# =====================================================================

set -u
OUT="/root/aegis-scene-$(date +%Y%m%d-%H%M%S).txt"

section() {
    echo "" >> "$OUT"
    echo "===================== $* =====================" >> "$OUT"
}

section "时间与负载"
{
    date
    uptime
    cat /proc/loadavg
    nproc
    echo "--- /proc/pressure (若有) ---"
    cat /proc/pressure/cpu /proc/pressure/io /proc/pressure/memory 2>/dev/null || true
} >> "$OUT" 2>&1

section "CPU 占用 top30"
ps aux --sort=-%cpu | head -31 >> "$OUT" 2>&1

section "内存占用 top15"
ps aux --sort=-%mem | head -16 >> "$OUT" 2>&1

section "累计 CPU 时间 top20（谁在长时间烧 CPU）"
ps -eo pid,ppid,user,etime,time,pcpu,pmem,comm --sort=-time | head -21 >> "$OUT" 2>&1

section "容器资源占用"
docker stats --no-stream >> "$OUT" 2>&1
docker ps -a >> "$OUT" 2>&1

section "安全 agent / 云监控进程（阿里云 Aegis、cloudmonitor、aegis）"
ps -ef | grep -Ei "aegis|aliyun|alibaba|cloudmonitor|cloudmonitoragent|yunjing|opsworks|assist|anti_virus" | grep -v grep >> "$OUT" 2>&1
echo "--- agent 安装目录 ---" >> "$OUT"
for d in /usr/local/aegis /opt/aegis /usr/local/cloudmonitor /var/log/aegis /etc/aegis; do
    [ -e "$d" ] && ls -la "$d" >> "$OUT" 2>&1
done

section "谁在扫盘（agent 的打开文件数）"
for p in $(pgrep -f "aegis|cloudmonitor" 2>/dev/null); do
    echo "--- pid=$p cmdline=$(tr "\0" " " < /proc/$p/cmdline 2>/dev/null) ---" >> "$OUT"
    echo "open files: $(ls /proc/$p/fd 2>/dev/null | wc -l)" >> "$OUT"
    echo "threads: $(ls /proc/$p/task 2>/dev/null | wc -l)" >> "$OUT"
    cat /proc/$p/io 2>/dev/null >> "$OUT"
done

section "磁盘与 inode（磁盘满也会表现成全面卡死）"
df -hT >> "$OUT" 2>&1
df -i >> "$OUT" 2>&1
echo "--- / 一级目录占用 ---" >> "$OUT"
du -x -h --max-depth=1 / 2>/dev/null | sort -h | tail -20 >> "$OUT"
echo "--- /var 与 /srv 占用 ---" >> "$OUT"
du -x -h --max-depth=2 /var /srv 2>/dev/null | sort -h | tail -25 >> "$OUT"

section "内核与 OOM 线索"
dmesg -T 2>/dev/null | tail -80 >> "$OUT" 2>&1
echo "--- journal 里最近的 oom/kill ---" >> "$OUT"
journalctl --no-pager -n 200 2>/dev/null | grep -Ei "oom|killed process|out of memory|blocked for more than" | tail -20 >> "$OUT" 2>&1

section "sshd 侧（看它是不是被饿死了）"
journalctl -u sshd --no-pager -n 60 2>/dev/null >> "$OUT" 2>&1

section "游戏服与 MySQL 日志尾部"
docker logs --tail 80 sanguo-game-server >> "$OUT" 2>&1
docker logs --tail 80 sanguo-mysql >> "$OUT" 2>&1

section "健康检查连打 10 次（看抖动是否还在）"
for i in $(seq 1 10); do
    curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" --max-time 5 http://127.0.0.1:8080/health >> "$OUT" 2>&1
    sleep 2
done

echo ""
echo "现场已存到：$OUT"
echo "把它 scp 回本地：scp -i ~/.ssh/id_ed25519_claude root@8.145.55.171:$OUT ."