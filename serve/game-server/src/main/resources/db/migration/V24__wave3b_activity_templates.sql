-- =====================================================================
-- V24：波 3b 活动 3 模板的按天领取记录
--
-- 为什么单独建表：
--   activity_record.claimed 是**槽位位图**，表达不了「按天」的语义。
--   签到模板是 7 天各一档、同一天只能领一次——位图只有一个槽位，
--   塞进 7 天就得给位图发明「天」的编码，改一次配置就得改一次解码，
--   而且解码错了看不出是「配置错了」还是「玩家多领了」。
--   所以签到的判重落在本表：主键 (player_id, activity_id, day)，
--   判重用 INSERT 的影响行数，不做「先查再插」。
--
-- 与 activity_record 的关系：
--   activity_record —— 活动级的进度与档位位图（累充 / 兑换用，签到只放兜底位）；
--   本表           —— 签到的按天明细，是签到判重的**权威**。
-- =====================================================================

CREATE TABLE IF NOT EXISTS `activity_signin_record` (
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `activity_id` VARCHAR(64)     NOT NULL,
    `server_id`  INT UNSIGNED    NOT NULL,
    `day`        INT UNSIGNED    NOT NULL COMMENT '第几天（1~7）',
    `claimed_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `activity_id`, `day`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '签到模板的按天领取记录';
