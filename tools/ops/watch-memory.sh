#!/usr/bin/env bash
# =====================================================================
# 内存/进程看门狗：每 30 秒采一次样；发现失控的扫描容器就掐掉。
#
# 2026-11-30 更新（第二版）：
#   1. 掐除失控扫描容器：agent 拉起的 docker 扫描容器（hermes-agent）不受 agent
#      自己的 300MB cgroup 限制，能涨到 1.27GB 把整机吃穿 → 超 400MB 就掐掉；
#   2. **业务容器 OOM 保护**：mysqld(400MB) / game-server(240MB) 原来 oom_score_adj=0，
#      内存吃紧时被内核挑中的就是它们 → 压到 -500（先杀 agent，别杀业务）；
#   3. **agent 优先被杀**：aegis / aegisMonitor cgroup 里的进程 oom_score_adj 抬到 500。
#      （上次只给 sshd 做了保护，agent 本身没保护——它才是元凶）
#
# 业务容器白名单：sanguo-*、hotupdate-*、mysql、redis、nginx
# 任何时候都不碰它们的内存参数。
# =====================================================================

LOG=/root/watch-memory.log
INTERVAL=${WATCH_INTERVAL:-30}
KILL_THRESHOLD_MB=${WATCH_KILL_MB:-400}
BUSINESS="sanguo-game-server sanguo-mysql sanguo-redis hotupdate-nginx"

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
        echo "--- oom 保护现状 ---"
        oom_report
        echo "--- aegis cgroup ---"
        for c in aegis aegisMonitor aegisRtap0 aegisRtap1; do
            cur=$(cat /sys/fs/cgroup/$c/memory.current 2>/dev/null)
            mx=$(cat /sys/fs/cgroup/$c/memory.max 2>/dev/null)
            if [ -n "$cur" ]; then echo "$c current=$cur max=$mx"; fi
        done
        echo "--- 容器内存（谁在涨）---"
        docker stats --no-stream --format "{{.Name}} {{.MemUsage}} {{.CPUPerc}}" 2>/dev/null | head -10
        echo "--- health ---"
        curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" --max-time 5 http://127.0.0.1:8080/health
    } >> "$LOG" 2>&1
}

# 业务容器的 oom_score_adj（-500 = 内存吃紧时优先杀别人）
protect_business() {
    # 直接改容器 init 进程的 oom_score_adj：
    #   mysqld / java 都是「单进程多线程」，写主 PID 即覆盖它的全部线程；
    #   这台机器的 docker 版本不支持 docker update --oom-score-adj，
    #   所以靠看门狗每轮重放——容器重建后 30 秒内自动补上。
    for c in $BUSINESS; do
        pid=$(docker inspect -f "{{.State.Pid}}" "$c" 2>/dev/null)
        [ -z "$pid" ] && continue
        echo "-500" > /proc/$pid/oom_score_adj 2>/dev/null
    done
}

# agent 优先被 OOM 选中（+500）
protect_agent_first() {
    for c in aegis aegisMonitor; do
        for p in $(cat /sys/fs/cgroup/$c/cgroup.procs 2>/dev/null); do
            echo "500" > /proc/$p/oom_score_adj 2>/dev/null
        done
    done
}

oom_report() {
    for c in $BUSINESS; do
        pid=$(docker inspect -f "{{.State.Pid}}" "$c" 2>/dev/null)
        if [ -n "$pid" ]; then
            echo "$c oom_score_adj=$(cat /proc/$pid/oom_score_adj 2>/dev/null)"
        fi
    done
    for c in aegis aegisMonitor; do
        p=$(cat /sys/fs/cgroup/$c/cgroup.procs 2>/dev/null | head -1)
        if [ -n "$p" ]; then
            echo "$c oom_score_adj=$(cat /proc/$p/oom_score_adj 2>/dev/null)"
        fi
    done
}

cull_runaway_containers() {
    local ids names num mb
    ids=$(docker ps -q 2>/dev/null)
    [ -z "$ids" ] && return 0
    for id in $ids; do
        names=$(docker inspect -f "{{.Name}} {{.Config.Image}}" "$id" 2>/dev/null)
        case "$names" in
            *sanguo*|*hotupdate*|*mysql*|*redis*|*nginx*) continue ;;
        esac
        mb=$(docker stats --no-stream --format "{{.MemUsage}}" "$id" 2>/dev/null | head -1)
        num=$(echo "$mb" | sed "s/[^0-9.]//g" | cut -d. -f1)
        [ -z "$num" ] && continue
        if [ "$num" -gt "$KILL_THRESHOLD_MB" ]; then
            echo "===== $(date "+%F %T") 失控容器 $names 内存 ${num}MB > ${KILL_THRESHOLD_MB}MB → 干掉 =====" >> "$LOG"
            docker rm -f "$id" >> "$LOG" 2>&1
        fi
    done
}

if [ "${1:-loop}" = "once" ]; then
    protect_business
    protect_agent_first
    sample
    cull_runaway_containers
    echo "wrote $LOG"
    exit 0
fi

echo "watchdog started: every ${INTERVAL}s -> $LOG"
while true; do
    protect_business
    protect_agent_first
    sample
    cull_runaway_containers
    sleep "$INTERVAL"
done
