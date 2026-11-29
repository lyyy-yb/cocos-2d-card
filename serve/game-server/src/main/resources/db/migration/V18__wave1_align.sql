-- =====================================================================
-- V18：波 1 对齐遗留补的三张表
--
-- 1. activity_box_record —— 活跃度宝箱领奖记录（每档每日限领 1 次）
-- 2. signin_day_record   —— 签到逐日记录（补签要记「这天是补的」，
--                            只看 signin_record 的 sign_days 连续天数算不出补签）
-- 3. world_boss_hp       —— 世界 Boss 全服共享血条（hp 是全服共享的总量，
--                            不是每个玩家各有一条）
--
-- 共享血条按「区服 + Boss + 周」一行：同区服同周的玩家打同一条血，
-- 所以主键里必须有 server_id。
-- =====================================================================

CREATE TABLE IF NOT EXISTS `activity_box_record` (
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `server_id`  INT UNSIGNED    NOT NULL,
    `box_id`     INT UNSIGNED    NOT NULL COMMENT 'activity-box.json 的 id',
    `period`     VARCHAR(10)     NOT NULL COMMENT '日期 yyyy-MM-dd（宝箱每日重置）',
    `claimed_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `box_id`, `period`),
    CONSTRAINT `fk_activity_box_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '活跃度宝箱领奖记录';

CREATE TABLE IF NOT EXISTS `signin_day_record` (
    `player_id`   BIGINT UNSIGNED NOT NULL,
    `server_id`   INT UNSIGNED    NOT NULL,
    `sign_date`   VARCHAR(10)     NOT NULL COMMENT '签到的日期 yyyy-MM-dd',
    `day_no`      INT UNSIGNED    NOT NULL COMMENT '周期内第几天（1..cycleDays）',
    `makeup`      TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '1 = 补签',
    `makeup_cost` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '补签消耗的 coin',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `sign_date`),
    KEY `idx_signin_day_player_day` (`player_id`, `day_no`),
    CONSTRAINT `fk_signin_day_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '签到逐日记录（含补签标记）';

CREATE TABLE IF NOT EXISTS `world_boss_hp` (
    `boss_id`    INT UNSIGNED    NOT NULL COMMENT 'world-boss.json 的 id',
    `server_id`  INT UNSIGNED    NOT NULL COMMENT '区服；共享血条按服各一条',
    `period`     VARCHAR(10)     NOT NULL COMMENT 'ISO 周 yyyy-Www（跨周自动重置）',
    `total_hp`   BIGINT UNSIGNED NOT NULL COMMENT '本周期血条总量（取自配置 hp）',
    `hp_left`    BIGINT UNSIGNED NOT NULL COMMENT '剩余血量；<= 0 表示本周期已被打空',
    `updated_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`boss_id`, `server_id`, `period`)
    -- 不建外键：Boss 的权威表在 shared-config/world-boss.json（JSON 表），库里没有对应行
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '世界 Boss 全服共享血条';