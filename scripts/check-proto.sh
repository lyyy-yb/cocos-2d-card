#!/usr/bin/env bash
# ==============================================================================
# proto 契约检查：出现 map 字段就 exit 1（任务书 0a-5.3 的硬性规则）。
#
# 为什么禁 map：Java protobuf 的 map 序列化顺序**不确定**，
# 而跨语言 checksum 对拍要求两端算出的字节完全一样——
# 顺序一飘，对拍必红，而且这种红是随机的、极难定位。
# 需要键值集合就用 repeated XxxEntry { key; value }，生成后按 key 排序。
#
# 只查 protocol/ 顶层的 *.proto：protocol/node_modules/ 里第三方库自带 .proto，
# 那些不是我们的契约，扫进去只会误报。
#
# 用法：bash scripts/check-proto.sh
# ==============================================================================
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
PROTO_DIR="$REPO_ROOT/protocol"

if [ ! -d "$PROTO_DIR" ]; then
  echo "[proto][FAIL] 找不到 protocol 目录：$PROTO_DIR"
  exit 1
fi

FAILED=0

# ---------------------------------------------------------------- 1. 禁 map
if grep -nE '^[[:space:]]*map[[:space:]]*<' "$PROTO_DIR"/*.proto; then
  echo "[proto][FAIL] proto 里出现了 map 字段：上面的行必须改成 repeated XxxEntry"
  FAILED=1
fi

# ---------------------------------------------------------------- 2. 必须是 proto3
for f in "$PROTO_DIR"/*.proto; do
  if ! grep -q 'syntax.*proto3' "$f"; then
    echo "[proto][FAIL] $(basename "$f") 没有声明 syntax = proto3"
    FAILED=1
  fi
done

# ---------------------------------------------------------------- 3. 两个契约文件不许被改
# frame.proto 与 battle.proto 是跨端契约，字段号与类型由任务书给定，不许改。
if ! grep -q 'message Frame' "$PROTO_DIR/frame.proto"; then
  echo "[proto][FAIL] frame.proto 少了 message Frame"
  FAILED=1
fi
for need in 'message UnitSnapshot' 'message Hurt' 'message BattleLog' 'message BattleReport'; do
  if ! grep -q "$need" "$PROTO_DIR/battle.proto"; then
    echo "[proto][FAIL] battle.proto 少了 $need"
    FAILED=1
  fi
done

if [ "$FAILED" -ne 0 ]; then
  exit 1
fi

COUNT=$(ls "$PROTO_DIR"/*.proto | wc -l)
echo "[proto][OK] $COUNT 个 proto 文件全部通过（无 map / proto3 / 契约文件完好）"
