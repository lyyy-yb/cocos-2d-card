#!/usr/bin/env bash
# ==============================================================================
# 生成两端的 proto 产物。
#
#   Java：mvn -pl protocol compile（protobuf-maven-plugin，产物在 serve/protocol/target）
#   TS  ：pbjs -t static-module + pbts（产物在 protocol/ts/，并同步到 app/assets/scripts/net/proto/）
#
# 用法：bash scripts/gen-proto.sh
# ==============================================================================
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
PROTO_DIR="$REPO_ROOT/protocol"
SERVE_DIR="$REPO_ROOT/serve"
TS_OUT="$PROTO_DIR/ts"
APP_OUT="$REPO_ROOT/app/assets/scripts/net/proto"

step() {
  echo ""
  echo "[gen-proto] $1"
}

step "Java：protobuf-maven-plugin 编译契约"
cd "$SERVE_DIR"
mvn -q -pl protocol -am compile -DskipTests

step "TS：pbjs + pbts 生成静态模块"
cd "$PROTO_DIR"
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
fi
mkdir -p "$TS_OUT"
npx pbjs -t static-module -w commonjs -o "$TS_OUT/net.js" ./*.proto
npx pbts -o "$TS_OUT/net.d.ts" "$TS_OUT/net.js"

step "同步到客户端目录 app/assets/scripts/net/proto/"
mkdir -p "$APP_OUT"
cp -f "$TS_OUT/net.js" "$TS_OUT/net.d.ts" "$APP_OUT/"

echo "[gen-proto][OK] Java 产物：serve/protocol/target/generated-sources/protobuf"
echo "[gen-proto][OK] TS 产物：protocol/ts/ 与 app/assets/scripts/net/proto/"
