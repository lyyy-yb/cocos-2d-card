-- =====================================================================
-- V9：玩家计时状态（挂机 / 体力恢复 / 快速挂机次数）
--
-- 三样东西都是"按时间累积、领取时结算"，放一张表、一行一个玩家：
-- 收益和体力都不在后台定时发放（成千上万玩家每分钟扫一遍毫无必要），
-- 而是在玩家下次请求时按时间差一次算清——所以只需要记"上次结算到什么时候"。
-- =====================================================================
CREATE TABLE IF NOT EXISTS `player_timer` (
    `player_id`         BIGINT UNSIGNED  NOT NULL,
    `server_id`         INT UNSIGNED     NOT NULL,
    `idle_claim_at`     DATETIME         NOT NULL COMMENT '离线挂机上次领取时间；收益从这里起算，封顶 offline.max_hours',
    `stamina_regen_at`  DATETIME         NOT NULL COMMENT '体力恢复已结算到的时间点（满体力时随请求推进到当前）',
    `quick_date`        DATE             NULL COMMENT '快速挂机次数所属日期；换日即清零',
    `quick_free_used`   TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `quick_paid_used`   TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `updated_at`        DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`),
    CONSTRAINT `fk_timer_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家计时状态（挂机 / 体力 / 快速挂机）';
