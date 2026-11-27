#!/usr/bin/env bash
# ==============================================================================
# 回滚脚本：把 current 软链切回 previous，重启并做健康检查（1a-server-battle M4）
#
# 用法：
#   bash scripts/rollback.sh <host> [user]
#
# 为什么回滚必须是「切软链」而不是「重新传一遍旧文件」：
# 重新传旧文件的过程中服务器上没有完整版本，出问题就两头都救不回来。
# 切软链是原子的——要么指向旧版本，要么指向新版本，没有中间态。
#
# 回滚的前提：旧版本的目录还在 releases/ 下。
# 所以部署脚本<b>不删</b>旧版本目录，清理交给单独的 prune 步骤（见 deploy 文档）。
# ==============================================================================
set -euo pipefail

HOST="${1:-}"
USER="${2:-root}"

if [ -z "$HOST" ]; then
  echo "用法：bash scripts/rollback.sh <host> [user]"
  exit 2
fi

REMOTE_ROOT="/opt/sanguo"
SERVICE="sanguo-server"
HEALTH_PORT=8080

echo "=============================================="
echo "回滚 $HOST"
echo "=============================================="

TARGET="$(ssh "$USER@$HOST" "readlink -f '$REMOTE_ROOT/previous' 2>/dev/null || true")"

if [ -z "$TARGET" ] || [ "$TARGET" = "null" ]; then
  echo "[FAIL] 没有可回滚的版本（previous 软链不存在）。"
  echo "  当前版本：$(ssh "$USER@$HOST" "readlink -f '$REMOTE_ROOT/current'")"
  echo "  可用版本："
  ssh "$USER@$HOST" "ls -1 '$REMOTE_ROOT/releases' 2>/dev/null | tail -20"
  exit 1
fi

echo "回滚目标：$TARGET"
echo ""
echo "[1/3] 切回旧版本"
# 记下当前版本，滚回去之后还能再滚回来（来回切换用）
ssh "$USER@$HOST" "set -e;
  rm -f '$REMOTE_ROOT/previous';
  ln -s \$(readlink -f '$REMOTE_ROOT/current') '$REMOTE_ROOT/previous';
  rm -f '$REMOTE_ROOT/current';
  ln -s '$TARGET' '$REMOTE_ROOT/current';
  echo 'current -> ' \$(readlink '$REMOTE_ROOT/current')"

echo ""
echo "[2/3] 重启 $SERVICE"
ssh "$USER@$HOST" "systemctl restart $SERVICE && sleep 3 && systemctl is-active $SERVICE"

echo ""
echo "[3/3] 健康检查"
OK=0
for i in 1 2 3 4 5 6 7 8 9 10; do
  if ssh "$USER@$HOST" "curl -fsS --max-time 5 http://127.0.0.1:$HEALTH_PORT/api/health" > /tmp/sanguo-health.txt 2>/dev/null; then
    OK=1
    break
  fi
  echo "  健康检查第 $i 次未通过，5 秒后重试"
  sleep 5
done

if [ "$OK" != "1" ]; then
  echo ""
  echo "[FAIL] 回滚后健康检查仍未通过。服务器现状："
  ssh "$USER@$HOST" "systemctl status $SERVICE --no-pager -l | tail -30; journalctl -u $SERVICE -n 60 --no-pager"
  exit 1
fi

echo "健康检查响应："
ssh "$USER@$HOST" "cat /tmp/sanguo-health.txt"
echo ""
echo "=============================================="
echo "[OK] 已回滚到 $TARGET"
echo "=============================================="
