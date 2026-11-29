#!/usr/bin/env bash
# ==============================================================================
# CI 门禁：把机器能替人把关的事一次跑完，任何一步失败就 exit 1。
#
# 门禁清单（任务书 0a-3.5）：
#   1. 编译零告警   —— javac 出的 warning 一条都不许有
#   2. 全量测试     —— sim-core + config-loader + game-server（连真库的集成测试）
#   3. 确定性       —— 同 seed 必同结果（DeterminismTest，含在全量测试内）
#   4. 对拍正向     —— Java 与 TypeScript 的战报校验和逐场一致
#   5. 对拍负向     —— 故意改坏战报，校验脚本必须 FAIL（证明它不是在空跑）
#   6. 配置全表校验 —— 启动期 ConfigValidator 全量校验（覆盖在全量测试内）
#   7. 版本对齐     —— 三版本号规则（覆盖在全量测试内）
#
# 用法：
#   bash scripts/ci.sh          # Windows Git Bash / Linux 均可
#   pwsh -File scripts/ci.ps1   # Windows PowerShell 版（同一套门禁）
#
# 前置条件：本机 MySQL 在跑。集成测试连真库，
# 连不上数据库时第 2 步会红——这是故意的。
# ==============================================================================
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
SERVE_DIR="$REPO_ROOT/serve"

# Git Bash / MSYS 下的路径是 /e/youxiworkspace/game 这种 POSIX 形式。
# 直接把它交给 Windows 上的 JVM，Java 会当成"当前盘符下的相对路径"解析，
# 于是 /e/youxiworkspace/game/shared-config 变成 \e\youxiworkspace\game\shared-config，
# 文件找不到（0a 基线复验时踩到：mvn clean test 全绿，卡在第 4 步对拍正向）。
# 这里统一转成 E:/youxiworkspace/game 这种 Windows 也认的绝对路径。
to_native() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -m "$1"
  else
    printf '%s' "$1"
  fi
}

STEP=0
step() {
  STEP=$((STEP + 1))
  echo ""
  echo "=============================================================================="
  echo "[CI][$STEP] $1"
  echo "=============================================================================="
}
fail() {
  echo ""
  echo "[CI][FAIL] $1"
  exit 1
}

if [ -z "${JAVA_HOME:-}" ]; then
  for candidate in "/c/Program Files/Eclipse Adoptium/jdk-17.0.17.10-hotspot" "/usr/lib/jvm/temurin-17-jdk-amd64" "/usr/lib/jvm/java-17-openjdk-amd64"; do
    if [ -d "$candidate" ]; then
      export JAVA_HOME="$candidate"
      break
    fi
  done
fi
[ -n "${JAVA_HOME:-}" ] || fail "没有 JAVA_HOME：请先设置 JDK 17"

LOG_DIR="${TMPDIR:-/tmp}/sanguo-ci"
mkdir -p "$LOG_DIR"
TEST_LOG="$LOG_DIR/mvn-test.log"

step "环境自检（JDK / Maven / Node）"
"$JAVA_HOME/bin/java" -version 2>&1 | head -3
mvn -v | head -2
node -v
echo "[CI] 仓库根目录：$REPO_ROOT"

step "编译 + 全量测试（连真库的集成测试）"
cd "$SERVE_DIR"
set +e
mvn clean test -B 2>&1 | tee "$TEST_LOG"
MVN_RC=${PIPESTATUS[0]}
set -e
[ "$MVN_RC" -eq 0 ] || fail "mvn clean test 失败（退出码 $MVN_RC），日志：$TEST_LOG"

step "编译零告警（javac 的 warning 一条都不许有）"
if grep -nE '\.java:[0-9]+: warning' "$TEST_LOG" > "$LOG_DIR/warnings.txt"; then
  cat "$LOG_DIR/warnings.txt"
  fail "编译有告警，见上"
fi
echo "[CI] 编译零告警 OK"

step "对拍正向：重新生成战报样例，Java 与 TypeScript 的校验和逐场一致"
mvn -q -pl tools -am install -DskipTests
# 用绝对路径：exec:java 的工作目录在不同 Maven 版本下不一致，相对路径会踩空
mvn -q -pl tools exec:java -Dexec.mainClass=com.game.tools.BattleDumpMain -Dexec.args="$(to_native "$SERVE_DIR/build") $(to_native "$REPO_ROOT/shared-config")"
cd "$REPO_ROOT"
node serve/tools/verify-checksum.mjs serve/build/battle-report.json

step "对拍负向：故意改坏战报，校验脚本必须 FAIL"
node serve/tools/verify-negative.mjs

step "fixtures 对拍：仓库里的战报样例逐场复算 checksum + 负向篡改必须被检出"
node serve/tools/verify-fixtures.mjs

step "proto 契约检查：禁 map / 必须是 proto3 / 契约文件完好"
bash "$SCRIPT_DIR/check-proto.sh"

step "导表幂等：重新导出 person/term，配置表不得有任何变化"
# 必须先回到 serve/：-pl <module> 只在 reactor 根目录下有效，
# 而上面第 4 步为了跑 node 脚本 cd 到了仓库根（E:\youxiworkspace\game 没有 pom.xml），
# 在那儿执行会报 "Could not find the selected project in the reactor: config-pipeline"。
cd "$SERVE_DIR"
mvn -q -pl config-pipeline exec:java -Dexec.mainClass=com.game.pipeline.ExportMain -Dexec.args="$(to_native "$REPO_ROOT/config-excel") $(to_native "$REPO_ROOT/shared-config")"
cd "$REPO_ROOT"
if ! git diff --exit-code -- shared-config > "$LOG_DIR/export-diff.txt"; then
  cat "$LOG_DIR/export-diff.txt"
  fail "导表后配置表变了：导表必须幂等，且 shared-config 只能由导表产出"
fi
echo "[CI] 导表幂等 OK"


echo ""
echo "=============================================================================="
echo "[CI] 全部门禁通过"
echo "  1. 编译零告警   OK"
echo "  2. 全量测试     OK"
echo "  3. 确定性       OK（在全量测试内）"
echo "  4. 对拍正向     OK"
echo "  5. 对拍负向     OK"
echo "  6. 配置全表校验 OK（在全量测试内）"
echo "  7. 版本对齐     OK（在全量测试内）"
echo "=============================================================================="

# ------------------------------------------------------------------------------
# 可选门：验收机器人全墙位（默认关——12 号×两墙约半分钟，×墙数才是全量）。
# 开法：CI_ACCEPTANCE=1 bash scripts/ci.sh
# 墙位数量来自配置显式声明（stage.json 的 wall:true）；没有声明时退回 0/1 两个墙位
# （旧公式口径）。墙数变了这里不用改：越界的 wall-index 会被机器人自己的断言拦下并说清。
# ------------------------------------------------------------------------------
if [ "${CI_ACCEPTANCE:-0}" = "1" ]; then
  DECLARED=$(grep -o '"wall": *true' "$REPO_ROOT/shared-config/stage.json" | wc -l)
  if [ "$DECLARED" -gt 0 ]; then
    IDX_LIST=$(seq 0 $((DECLARED - 1)))
  else
    IDX_LIST="0 1"
  fi
  for IDX in $IDX_LIST; do
    step "验收机器人：wall-index=$IDX（CI_ACCEPTANCE 可选门）"
    cd "$SERVE_DIR"
    set +e
    mvn -B -pl game-server test -Dsurefire.excludedGroups= \
      -Dtest=AcceptanceTest -Dgame.acceptance.wall-index="$IDX" 2>&1 | tee "$LOG_DIR/acceptance-$IDX.log"
    ACC_RC=${PIPESTATUS[0]}
    set -e
    [ "$ACC_RC" -eq 0 ] || fail "验收机器人 wall-index=$IDX 失败（退出码 $ACC_RC），日志：$LOG_DIR/acceptance-$IDX.log"
  done
  echo "[CI] 验收机器人全墙位 OK（共 $(( $(echo $IDX_LIST | wc -w) )) 道墙）"
fi
