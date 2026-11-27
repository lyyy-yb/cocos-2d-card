#!/usr/bin/env bash
# ==============================================================================
# 部署脚本：构建 -> 上传 -> 切软链 -> 重启 -> 健康检查（1a-server-battle M4）
#
# 用法：
#   bash scripts/deploy.sh <host> [user] [--dry-run]
#
# 做法：**版本目录 + 软链**，不是「直接覆盖 jar」。
# 直接覆盖的问题是：覆盖到一半失败了，服务器上就是半新半旧的文件，
# 而且没法回退。版本目录的做法是「传完再原子切软链」，
# 切之前旧版本还完整地在那儿，随时能切回去。
#
# 目录结构：
#   /opt/sanguo/releases/<commit>-<时间戳>/   每个版本一个独立目录
#   /opt/sanguo/current -> releases/<...>        软链，指向当前生效的版本
#   /opt/sanguo/previous -> releases/<...>       软链，指向上一个版本（回滚用）
#
# 回滚：bash scripts/rollback.sh <host> [user]
# ==============================================================================
set -euo pipefail

HOST="${1:-}"
USER="${2:-root}"
DRY_RUN=0
for arg in "$@"; do
  if [ "$arg" = "--dry-run" ]; then DRY_RUN=1; fi
done

if [ -z "$HOST" ]; then
  echo "用法：bash scripts/deploy.sh <host> [user] [--dry-run]"
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SERVE_DIR="$REPO_ROOT/serve"

REMOTE_ROOT="/opt/sanguo"
RELEASE_DIR="$REMOTE_ROOT/releases"
STAMP="$(date +%Y%m%d-%H%M%S)"
COMMIT="$(cd "$REPO_ROOT" && git rev-parse --short HEAD)"
RELEASE_NAME="$COMMIT-$STAMP"
REMOTE_RELEASE="$RELEASE_DIR/$RELEASE_NAME"
SERVICE="sanguo-server"
HEALTH_PORT=8080

run() {
  if [ "$DRY_RUN" = "1" ]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

echo "=============================================="
echo "部署 $RELEASE_NAME -> $HOST"
echo "仓库：$REPO_ROOT（commit $COMMIT）"
[ "$DRY_RUN" = "1" ] && echo "**dry-run：不会真的连服务器**"
echo "=============================================="

# ---------------------------------------------------------------- 1. 构建
echo ""
echo "[1/6] 构建 game-server"
cd "$SERVE_DIR"
mvn -q -pl game-server -am package -DskipTests
JAR="$SERVE_DIR/game-server/target/game-server-0.1.0-SNAPSHOT.jar"
[ -f "$JAR" ] || { echo "[FAIL] 没找到 jar：$JAR"; exit 1; }

# ---------------------------------------------------------------- 2. 打包发布目录
echo ""
echo "[2/6] 准备发布目录"
STAGE="$SERVE_DIR/build/release-$RELEASE_NAME"
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -f "$JAR" "$STAGE/game-server.jar"
# 配置与代码一起发布：数值表版本和代码版本必须能对上，
# 只发代码不发表＝线上拿着 A 版代码跑 B 版数值表，checksum 会对不上。
cp -r "$REPO_ROOT/shared-config" "$STAGE/shared-config"

# ---------------------------------------------------------------- 3. 上传
echo ""
echo "[3/6] 上传到 $HOST"
run ssh -o StrictHostKeyChecking=accept-new "$USER@$HOST" "mkdir -p '$REMOTE_RELEASE'"
if [ "$DRY_RUN" != "1" ]; then
  tar -C "$STAGE" -czf - . | ssh "$USER@$HOST" "tar -C '$REMOTE_RELEASE' -xzf -"
fi

# ---------------------------------------------------------------- 4. 切软链
echo ""
echo "[4/6] 切软链（先记下当前版本，回滚要用）"
run ssh "$USER@$HOST" "set -e;
  if [ -L '$REMOTE_ROOT/current' ]; then
    rm -f '$REMOTE_ROOT/previous';
    ln -s \$(readlink -f '$REMOTE_ROOT/current') '$REMOTE_ROOT/previous';
  fi;
  rm -f '$REMOTE_ROOT/current';
  ln -s '$REMOTE_RELEASE' '$REMOTE_ROOT/current';
  chown -R sanguo:sanguo '$REMOTE_ROOT/releases/$RELEASE_NAME' 2>/dev/null || true;
  echo 'current -> ' \$(readlink '$REMOTE_ROOT/current')"

# ---------------------------------------------------------------- 5. 重启
echo ""
echo "[5/6] 重启 $SERVICE"
run ssh "$USER@$HOST" "systemctl restart $SERVICE && sleep 3 && systemctl is-active $SERVICE"

# ---------------------------------------------------------------- 6. 健康检查
echo ""
echo "[6/6] 健康检查"
HEALTH_OK=0
for i in 1 2 3 4 5 6 7 8 9 10; do
  if [ "$DRY_RUN" = "1" ]; then HEALTH_OK=1; break; fi
  if ssh "$USER@$HOST" "curl -fsS --max-time 5 http://127.0.0.1:$HEALTH_PORT/api/health" > /tmp/sanguo-health.txt 2>/dev/null; then
    HEALTH_OK=1
    break
  fi
  echo "  健康检查第 $i 次未通过，5 秒后重试"
  sleep 5
done

if [ "$HEALTH_OK" != "1" ]; then
  echo ""
  echo "[FAIL] 健康检查没通过。服务器上的现状："
  run ssh "$USER@$HOST" "systemctl status $SERVICE --no-pager -l | tail -30; echo '--- 最近日志 ---'; journalctl -u $SERVICE -n 60 --no-pager"
  echo ""
  echo "回滚命令：bash scripts/rollback.sh $HOST $USER"
  exit 1
fi

if [ "$DRY_RUN" != "1" ]; then
  echo "健康检查响应："
  ssh "$USER@$HOST" "cat /tmp/sanguo-health.txt"
fi

echo ""
echo "=============================================="
echo "[OK] 部署完成：$RELEASE_NAME"
echo "  当前版本：$RELEASE_DIR/$RELEASE_NAME"
echo "  回滚命令：bash scripts/rollback.sh $HOST $USER"
echo "=============================================="
