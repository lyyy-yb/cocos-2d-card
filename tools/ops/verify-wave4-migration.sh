#!/usr/bin/env bash
# =====================================================================
# 核 MySQL 侧：V25 迁移 + 装备搬迁（波 4 部署后跑）
#
# 用法（服务器上，root）：bash verify-wave4-migration.sh
# 部署方主导部署；这个脚本只做「读」——确认库已经到 v25、装备已经从堆搬成实例。
# =====================================================================

set -u
ENV=/srv/sanguo/.env

if [ ! -f "$ENV" ]; then
    echo "!! 找不到 $ENV（数据库密码在里面）"
    exit 1
fi
DBPASS=$(grep -E "^DB_PASSWORD=" "$ENV" | cut -d= -f2-)
DBNAME=$(grep -E "^DB_NAME=" "$ENV" | cut -d= -f2-)
[ -z "$DBNAME" ] && DBNAME=sanguo

q() {
    docker exec -e MYSQL_PWD="$DBPASS" sanguo-mysql mysql -uroot -N -B "$DBNAME" -e "$1"
}

echo "=== 1. Flyway 迁移历史（最后 5 条）==="
q "SELECT version, description, success, installed_on FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 5;"

echo "=== 2. 库当前结构版本 vs version.json 声明 ==="
DBV=$(q "SELECT COALESCE(MAX(CAST(version AS UNSIGNED)),0) FROM flyway_schema_history WHERE success=1 AND version REGEXP "^[0-9]+$";")
CFG=$(grep -oE "\"sqlVersion\"[[:space:]]*:[[:space:]]*[0-9]+" /srv/sanguo/app/shared-config/version.json 2>/dev/null | grep -oE "[0-9]+")
echo "  数据库结构版本 = ${DBV:-?}"
echo "  version.json sqlVersion = ${CFG:-?}"
if [ -n "$DBV" ] && [ -n "$CFG" ] && [ "$DBV" = "$CFG" ]; then
    echo "  ✅ 一致（版本闸门会放行）"
else
    echo "  ❌ 不一致——服务端会拒绝启动（数据库结构版本不一致，请执行迁移）"
fi

echo "=== 3. V25 迁移是否成功 ==="
V25=$(q "SELECT success FROM flyway_schema_history WHERE version='25';")
if [ "$V25" = "1" ]; then
    echo "  ✅ V25 已成功执行"
else
    echo "  ❌ V25 未成功执行（success=${V25:-缺失}）"
fi

echo "=== 4. player_equip 表与行数 ==="
q "SELECT COUNT(*) AS rows_in_player_equip FROM player_equip;"
q "SHOW COLUMNS FROM player_equip;" | awk "{print "    " $1, $2}"

echo "=== 5. 装备搬迁核对 ===
  （player_item 里不该再有 equip.* 的堆；它们应该在 player_equip 里）"
LEFT=$(q "SELECT COUNT(*) FROM player_item WHERE item_key LIKE 'equip.%';")
INST=$(q "SELECT COUNT(*) FROM player_equip;")
echo "  player_item 里的 equip.* 残留 = ${LEFT:-0}"
echo "  player_equip 的装备实例数     = ${INST:-0}"
if [ "${LEFT:-0}" = "0" ]; then
    echo "  ✅ 没有残留的堆（搬迁完成）"
else
    echo "  ⚠ 还有 ${LEFT} 行 equip.* 堆在 player_item：多半是 V25 执行前产生的，V25 只搬迁一次，"
    echo "     需要人工处理（先备份再删这批堆，或按 id 重新搬迁）"
fi

echo "=== 6. 抽样看几件装备 ==="
q "SELECT equip_uid, item_key, enhance_level, equipped_card_uid FROM player_equip ORDER BY equip_uid DESC LIMIT 5;"

echo "=== 7. 服务端健康 ==="
curl -s -o /dev/null -w "  /health %{http_code} %{time_total}s\n" --max-time 5 http://127.0.0.1:8080/health
curl -s http://127.0.0.1:8080/health | head -c 400; echo