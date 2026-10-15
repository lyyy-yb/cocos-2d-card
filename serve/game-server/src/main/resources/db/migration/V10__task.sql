-- =====================================================================
-- V10：任务领奖记录
--
-- 只记"领过哪个任务"，不记进度：主线的完成条件全是现状（通关了没有、君主几级、累计抽了几次……），
-- 每次现查即可（见 TaskDef）。不存进度就不存在"进度和真实状态对不上"的问题。
-- 主键 (player_id, task_id) 同时是防重领的最后一道闸：两个并发领取只有一个能插进来。
-- 以后每日任务也写这张表时，再加 period（日期）列进主键。
-- =====================================================================
CREATE TABLE IF NOT EXISTS `task_record` (
    `player_id`   BIGINT UNSIGNED NOT NULL,
    `task_id`     INT UNSIGNED    NOT NULL COMMENT 'task.json 的 id',
    `server_id`   INT UNSIGNED    NOT NULL,
    `rid`         VARCHAR(64)     NOT NULL COMMENT '领奖请求 id，可回溯到 asset_log',
    `claimed_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `task_id`),
    CONSTRAINT `fk_task_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '任务领奖记录';
