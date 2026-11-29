-- =====================================================================
-- V15：波 1 日常副本 + 试炼塔
--
-- 日常副本：每种玩法每天有次数上限，所以记录必须带 period（日期）进主键。
-- 「今天打了几次」与「这一层通没通」是两件事，分两张语义更清楚：
--   dungeon_record      —— 每日次数（period 进主键）
--   dungeon_floor_log   —— 每层首通（首次通关奖励的判定依据）
--
-- 试炼塔：当前层与历史最高层要分开记——「历史最高」是成就/奖励的依据，
-- 「当前层」是下一次挑战的入口；今天打过几层单独记，免得玩家靠刷低层
-- 把次数用光之后还刷不出进度。
-- =====================================================================
CREATE TABLE IF NOT EXISTS `dungeon_record` (
    `player_id`   BIGINT UNSIGNED NOT NULL,
    `server_id`   INT UNSIGNED    NOT NULL,
    `mode_id`     INT UNSIGNED    NOT NULL COMMENT '2=经验 3=金币 4=装备',
    `period`      VARCHAR(10)     NOT NULL COMMENT '日期 yyyy-MM-dd（每日次数按天重置）',
    `attempts`    INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '今日已挑战次数',
    `clears`      INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '今日通关次数',
    `updated_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `mode_id`, `period`),
    CONSTRAINT `fk_dungeon_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '日常副本每日进度';

CREATE TABLE IF NOT EXISTS `dungeon_floor_log` (
    `player_id`   BIGINT UNSIGNED NOT NULL,
    `server_id`   INT UNSIGNED    NOT NULL,
    `mode_id`     INT UNSIGNED    NOT NULL,
    `level`       INT UNSIGNED    NOT NULL COMMENT '副本层数/难度档',
    `battle_id`   VARCHAR(64)     NOT NULL COMMENT '首通那一场的战报 id',
    `first_at`    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `mode_id`, `level`),
    KEY `idx_dungeon_floor_battle` (`battle_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '日常副本每层首通记录';

CREATE TABLE IF NOT EXISTS `tower_record` (
    `player_id`     BIGINT UNSIGNED NOT NULL,
    `server_id`     INT UNSIGNED    NOT NULL,
    `max_floor`     INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '历史最高层',
    `cur_floor`     INT UNSIGNED    NOT NULL DEFAULT 1 COMMENT '当前挑战层',
    `period`        VARCHAR(10)     NOT NULL COMMENT '日期 yyyy-MM-dd',
    `today_cleared` INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '今日已通关层数',
    `today_attempts` INT UNSIGNED   NOT NULL DEFAULT 0 COMMENT '今日挑战次数',
    `updated_at`    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`),
    CONSTRAINT `fk_tower_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '试炼塔进度';

CREATE TABLE IF NOT EXISTS `tower_floor_log` (
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `server_id`  INT UNSIGNED    NOT NULL,
    `floor`      INT UNSIGNED    NOT NULL,
    `result`     VARCHAR(8)      NOT NULL COMMENT 'WIN/LOSE/DRAW',
    `battle_id`  VARCHAR(64)     NOT NULL,
    `created_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `floor`),
    KEY `idx_tower_floor_battle` (`battle_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '试炼塔每层挑战记录';
