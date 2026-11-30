#!/usr/bin/env bash
# =====================================================================
# 内存/进程看门狗：每 30 秒采一次样；发现失控的扫描容器就掐掉。
#
# 为什么要它（2026-11-30 现场结论）：
#   1. 机器「健康 → 抽搐 → 彻底卡死」只在 34 分钟内发生一次，手上有空窗才抓得到；
#   2. agent 自己的 cgroup（/sys/fs/cgroup/aegis*）**已经自限 300MB**，
#      所以吃掉 1.27GB 的是**它拉起的 docker 扫描容器**——那个容器在 docker 的 cgroup 里，
#      agent 的 300MB 上限管不到它；
#   3. 所以这里的动作是：发现「非业务容器」内存异常上涨就记录并 docker rm -f，
#      让 agent 再拉起也来不及把整机吃穿。
#
# 业务容器白名单（sanguo-*、hotupdate-nginx）永远不碰。
#
# 用法：
#   bash /root/watch-memory.sh once     # 采一次样就退出
#   bash /root/watch-memory.sh           # 常驻（systemd 单元走这条）
# 看结果：tail -100 /root/watch-memory.log
# =====================================================================

LOG=/root/watch-memory.log
INTERVAL=${WATCH_INTERVAL:-30}
# 超过这个内存就认为容器失控（业务容器最大的是 mysqld 约 440MB，但它是白名单）
KILL_THRESHOLD_MB=${WATCH_KILL_MB:-400}

sample() {
    {
        echo "===== $(date "+%F %T") ====="
        echo "--- free ---"
        free -m | head -3
        echo "--- loadavg ---"
        cat /proc/loadavg
        echo "--- memory pressure ---"
        cat /proc/pressure/memory 2>/dev/null
        echo "--- top rss 6 ---"
        ps -eo pid,pcpu,pmem,rss,etime,comm --sort=-rss | head -7
        echo "--- aegis cgroup ---"
        for c in aegis aegisMonitor aegisRtap0 aegisRtap1; do
            cur=$(cat /sys/fs/cgroup/$c/memory.current 2>/dev/null)
            mx=$(cat /sys/fs/cgroup/$c/memory.max 2>/dev/null)
            [ -n "$cur" ] && echo "$c current=$cur max=$mx"
        done
        echo "--- 容器内存（谁在涨）---"
        docker stats --no-stream --format "{{.Name}} {{.MemUsage}} {{.CPUPerc}}" 2>/dev/null | head -10
        echo "--- health ---"
        curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" --max-time 5 http://127.0.0.1:8080/health
    } >> "$LOG" 2>&1
}

# 失控扫描容器检测：非业务容器 + 内存超阈值 → 记录并干掉。
# 只认「容器名/镜像不含业务前缀」，避免误伤 mysql / game-server / redis / nginx。
cull_runaway_containers() {
    local ids names
    ids=$(docker ps -q 2>/dev/null)
    [ -z "$ids" ] && return 0
    for id in $ids; do
        names=$(docker inspect -f "{{.Name}} {{.Config.Image}}" "$id" 2>/dev/null)
        case "$names" in
            *sanguo*|*hotupdate*|*mysql*|*redis*|*nginx*)
                continue ;;
        esac
        local mb
        mb=$(docker stats --no-stream --format "{{.MemUsage}}" "$id" 2>/dev/null | head -1)
        local num
        num=$(echo "$mb" | sed "s/[^0-9.]//g" | cut -d. -f1)
        [ -z "$num" ] && continue
        if [ "$num" -gt "$KILL_THRESHOLD_MB" ]; then
            echo "===== $(date "+%F %T") 失控容器 $names 内存 ${num}MB > ${KILL_THRESHOLD_MB}MB → 干掉 =====" >> "$LOG"
            docker rm -f "$id" >> "$LOG" 2>&1
        fi
    done
}

if [ "${1:-loop}" = "once" ]; then
    sample
    cull_runaway_containers
    echo "wrote $LOG"
    exit 0
fi

echo "watchdog started: every ${INTERVAL}s -> $LOG"
while true; do
    sample
    cull_runaway_containers
    sleep "$INTERVAL"
done