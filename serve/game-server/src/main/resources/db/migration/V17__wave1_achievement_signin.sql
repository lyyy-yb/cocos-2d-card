-- =====================================================================
-- V17：波 1 每日任务 / 成就 / 签到
--
-- 每日任务单独一张表，不复用 task_record：
-- task_record 的主键是 (player_id, task_id)，而每日任务每天要重置，
-- 硬塞进来就得改主键，那会牵动已经冻结的主线任务记录。
-- 另起一张表，主线那套一行都不动。
--
-- 签到按月记（period = yyyy-MM）：月卡式奖励，跨月重新开始，
-- 但连续签到天数（streak）要跨月保留，所以 streak 放在同一行里由服务维护。
-- =====================================================================
CREATE TABLE IF NOT EXISTS `daily_task_record` (
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `server_id`  INT UNSIGNED    NOT NULL,
    `task_id`    INT UNSIGNED    NOT NULL,
    `period`     VARCHAR(10)     NOT NULL COMMENT '日期 yyyy-MM-dd',
    `claimed`    TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `claimed_at` DATETIME        NULL DEFAULT NULL,
    PRIMARY KEY (`player_id`, `task_id`, `period`),
    CONSTRAINT `fk_daily_task_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '每日任务领奖记录（按天重置）';

CREATE TABLE IF NOT EXISTS `achievement_record` (
    `player_id`      BIGINT UNSIGNED NOT NULL,
    `server_id`      INT UNSIGNED    NOT NULL,
    `achievement_id` INT UNSIGNED    NOT NULL,
    `progress`       INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '当前进度',
    `claimed`        TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `claimed_at`     DATETIME        NULL DEFAULT NULL,
    `updated_at`     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `achievement_id`),
    CONSTRAINT `fk_ach_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '成就进度与领奖';

CREATE TABLE IF NOT EXISTS `signin_record` (
    `player_id` BIGINT UNSIGNED NOT NULL,
    `server_id` INT UNSIGNED    NOT NULL,
    `period`    VARCHAR(10)     NOT NULL COMMENT '月份 yyyy-MM',
    `sign_days` INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '本月累计签到天数',
    `streak`    INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '当前连续签到天数（跨月保留）',
    `last_day`  VARCHAR(10)     NOT NULL DEFAULT '' COMMENT '最后签到日期 yyyy-MM-dd',
    `updated_at` DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `period`),
    CONSTRAINT `fk_signin_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '签到记录';
