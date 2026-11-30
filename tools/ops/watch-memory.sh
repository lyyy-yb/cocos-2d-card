#!/usr/bin/env bash
# =====================================================================
# 内存/进程看门狗：每 30 秒采一次样，写进日志。
#
# 用途：机器「健康 → 抽搐 → 彻底卡死」的转变只用肉眼抓不住
#   （11-30 08:58 重启，09:08 还正常，09:32 已经又卡死，中间只有一次手上有空窗）。
#   装上它，下一次复发就有完整时间线：谁在涨、涨到多少、被谁 OOM。
#
# 用法（重启后第一时间装）：
#   scp -i ~/.ssh/id_ed25519_claude watch-memory.sh root@8.145.55.171:/root/
#   ssh -i ~/.ssh/id_ed25519_claude root@8.145.55.171 "nohup bash /root/watch-memory.sh >/dev/null 2>&1 &"
# 手动采一次：bash /root/watch-memory.sh once
# 看结果：tail -100 /root/watch-memory.log
# =====================================================================

LOG=/root/watch-memory.log
INTERVAL=${WATCH_INTERVAL:-30}

sample() {
    {
        echo "===== $(date "+%F %T") ====="
        echo "--- free ---"
        free -m | head -3
        echo "--- loadavg ---"
        cat /proc/loadavg
        echo "--- memory pressure ---"
        cat /proc/pressure/memory 2>/dev/null
        echo "--- top rss 8 ---"
        ps -eo pid,pcpu,pmem,rss,etime,comm --sort=-rss | head -9
        echo "--- top cpu 8 ---"
        ps -eo pid,pcpu,pmem,rss,etime,comm --sort=-pcpu | head -9
        echo "--- aegis ---"
        ps -eo pid,pcpu,pmem,rss,etime,comm | grep -Ei "AliYunDun|AliSecCheck|cloudmonitor" | head -6
        echo "--- docker ---"
        docker ps | head -8
        echo "--- docker stats ---"
        docker stats --no-stream --format "{{.Name}} {{.CPUPerc}} {{.MemUsage}}" 2>/dev/null | head -8
        echo "--- health ---"
        curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" --max-time 5 http://127.0.0.1:8080/health
        echo "--- disk ---"
        df -h / | tail -1
    } >> "$LOG" 2>&1
}

if [ "${1:-loop}" = "once" ]; then
    sample
    echo "wrote $LOG"
    exit 0
fi

echo "watchdog started: every ${INTERVAL}s -> $LOG"
while true; do
    sample
    sleep "$INTERVAL"
done