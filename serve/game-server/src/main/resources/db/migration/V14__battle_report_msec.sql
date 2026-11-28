-- =====================================================================
-- V14：battle_report.created_at 精确到毫秒
--
-- 为什么改：战报列表按 created_at 倒序排，而 created_at 原来是 DATETIME（秒级）。
-- 一次连打 5 场，5 条记录的 created_at 完全相同 → 列表顺序变成不确定，
-- 玩家看到「刚才那两场谁先谁后」是随机的，刷新一次就换一个顺序。
-- 保留策略（只留最近 N 条）的裁剪顺序也一样不确定：
-- 同秒写入的战报，裁掉哪几条取决于 battle_id 的字典序，而不是真正的先后。
--
-- 改成 DATETIME(3) 之后，两处都按真实写入顺序排。
-- 索引 idx_battle_report_player_time (player_id, created_at) 不受影响。
-- =====================================================================
ALTER TABLE `battle_report`
    MODIFY COLUMN `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);
