-- =====================================================================
-- V21：波 3 活动框架骨架（ActivityRegistry + 活动记录）
--
-- 活动框架要解决的是「每加一个活动就要建一套表」：
--   activity_registry —— **活动实例**（开哪个活动、开多久、参数是什么）
--   activity_record   —— 玩家在某活动里的进度与领奖状态
--
-- 为什么进度不按活动类型分表：签到 / 累充 / 兑换 / 七日 的进度形态不同，
-- 但「进度 + 是否领过 + 领奖幂等」这三件事是共性的；
-- 差异放在 activity_type + params_json 里，模板层再按类型解释。
--
-- 状态位：0=未开始 1=进行中 2=已结束。结算幂等靠 activity_record.claimed
-- 与 activity_registry.state 两层（领奖一次就 claimed=1；活动结束靠 state 抢状态）。
-- =====================================================================

CREATE TABLE IF NOT EXISTS `activity_registry` (
    `activity_id`   VARCHAR(64)     NOT NULL COMMENT '活动实例 id（同类型多期时带期号）',
    `server_id`     INT UNSIGNED    NOT NULL,
    `activity_type` VARCHAR(32)     NOT NULL COMMENT 'SEVEN_DAY/ACCUMULATE/EXCHANGE/SIGNIN',
    `config_id`     INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '对应的内容表 id（七日目标等）',
    `start_at`      DATETIME        NOT NULL,
    `end_at`        DATETIME        NOT NULL,
    `state`         TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0=未开始 1=进行中 2=已结束',
    `params_json`   JSON            NULL COMMENT '后台活动参数（开关、倍率、档位覆盖）',
    `updated_at`    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`activity_id`, `server_id`),
    KEY `idx_activity_type_state` (`activity_type`, `state`, `server_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '活动实例注册表';

CREATE TABLE IF NOT EXISTS `activity_record` (
    `player_id`   BIGINT UNSIGNED NOT NULL,
    `activity_id` VARCHAR(64)     NOT NULL,
    `server_id`   INT UNSIGNED    NOT NULL,
    `progress`    BIGINT          NOT NULL DEFAULT 0 COMMENT '当前进度（口径由模板定义）',
    `claimed`     TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '1=已领奖（防重复领取）',
    `updated_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `activity_id`),
    KEY `idx_activity_record_activity` (`activity_id`, `claimed`),
    CONSTRAINT `fk_activity_record_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家活动进度与领奖';