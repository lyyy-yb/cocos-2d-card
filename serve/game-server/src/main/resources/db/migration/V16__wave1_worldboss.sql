-- =====================================================================
-- V16：波 1 世界 Boss（周 3 次，全服伤害结算）
--
-- 两张表的分工：
--   world_boss_record —— 每个玩家在本周（period）对某个 Boss 的累计（伤害/次数/单次最高）
--   world_boss_battle —— 每次挑战一行明细，全服伤害榜从这里 SUM 出来
--
-- 为什么要明细表：全服排行是「所有玩家的所有次挑战」的聚合，
-- 只留累计值就没法出「谁打了一次 500 万伤害」这种明细，也没法复核。
-- period 用 yyyy-Www（ISO 周），跨自然周自动重置。
-- =====================================================================
CREATE TABLE IF NOT EXISTS `world_boss_record` (
    `player_id`    BIGINT UNSIGNED NOT NULL,
    `server_id`    INT UNSIGNED    NOT NULL,
    `boss_id`      INT UNSIGNED    NOT NULL,
    `period`       VARCHAR(10)     NOT NULL COMMENT 'ISO 周 yyyy-Www（跨周自动重置）',
    `damage`       BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '本周累计伤害',
    `attempts`     INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '本周挑战次数',
    `best_damage`  BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '本周单次最高伤害',
    `updated_at`   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `boss_id`, `period`),
    CONSTRAINT `fk_wbr_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '世界 Boss 本周累计';

CREATE TABLE IF NOT EXISTS `world_boss_battle` (
    `battle_id`   VARCHAR(64)     NOT NULL COMMENT '与 battle_report.battle_id 同源',
    `player_id`   BIGINT UNSIGNED NOT NULL,
    `server_id`   INT UNSIGNED    NOT NULL,
    `boss_id`     INT UNSIGNED    NOT NULL,
    `period`      VARCHAR(10)     NOT NULL COMMENT 'ISO 周 yyyy-Www',
    `damage`      BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '本次造成的伤害',
    `result`      VARCHAR(8)      NOT NULL COMMENT 'WIN/LOSE/DRAW（按伤害排名，不等于传统胜负）',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`battle_id`),
    KEY `idx_wbb_player_period` (`player_id`, `period`),
    KEY `idx_wbb_server_period_damage` (`server_id`, `period`, `damage`),
    CONSTRAINT `fk_wbb_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '世界 Boss 每次挑战明细';
