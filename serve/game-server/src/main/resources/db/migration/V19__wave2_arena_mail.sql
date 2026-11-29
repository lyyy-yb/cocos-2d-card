-- =====================================================================
-- V19：波 2 擂台 / 邮件 / 公告 的表
--
-- 契约见 doc/contracts/wave2-arena-mail-rank.md（先冻结契约再落表）。
--
-- 1. arena_season   —— 赛季（7 天一期；赛季起算用 start_at，不用自然周）
-- 2. arena_record   —— 玩家赛季档案：积分、胜负、每日次数
-- 3. arena_defense  —— 防守阵容**快照**（冻结）：挑战发起时存下九宫格与战力，
--                      对手之后改阵不影响已被挑战的记录——否则历史战报复现不了
-- 4. arena_battle   —— 每场挑战的元信息（战报本体仍进 battle_report，不另存一份）
-- 5. mail           —— 系统邮件（player_id=0 为全服广播）与附件领奖记录
-- 6. announcement   —— 全服公告
--
-- 排行榜不建表：真相在 MySQL（player.power / level / tower_record.max_floor），
-- Redis 只做热榜（见契约 §2）。
-- =====================================================================

CREATE TABLE IF NOT EXISTS `arena_season` (
    `season_id` INT UNSIGNED    NOT NULL COMMENT '赛季序号',
    `server_id` INT UNSIGNED    NOT NULL,
    `start_at`  DATETIME        NOT NULL COMMENT '赛季开始时间（周期起算用它）',
    `end_at`    DATETIME        NOT NULL,
    `state`     TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0=进行中 1=已结算',
    PRIMARY KEY (`season_id`, `server_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '擂台赛季';

CREATE TABLE IF NOT EXISTS `arena_record` (
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `server_id`  INT UNSIGNED    NOT NULL,
    `season_id`  INT UNSIGNED    NOT NULL,
    `score`      BIGINT          NOT NULL DEFAULT 0 COMMENT '赛季积分',
    `wins`       INT UNSIGNED    NOT NULL DEFAULT 0,
    `losses`     INT UNSIGNED    NOT NULL DEFAULT 0,
    `daily_uses` INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '今日已挑战次数',
    `period`     VARCHAR(10)     NOT NULL COMMENT '日期 yyyy-MM-dd（每日次数按天重置）',
    `updated_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `season_id`),
    KEY `idx_arena_record_rank` (`season_id`, `score`),
    CONSTRAINT `fk_arena_record_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '擂台赛季档案';

CREATE TABLE IF NOT EXISTS `arena_defense` (
    `player_id`      BIGINT UNSIGNED NOT NULL,
    `server_id`      INT UNSIGNED    NOT NULL,
    `season_id`      INT UNSIGNED    NOT NULL,
    `formation_json` LONGTEXT        NOT NULL COMMENT '冻结时的九宫格快照',
    `power`          BIGINT          NOT NULL COMMENT '冻结时的战力（用快照算，不读现值）',
    `camp`           VARCHAR(16)     NOT NULL,
    `frozen_at`      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `season_id`),
    CONSTRAINT `fk_arena_defense_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '擂台防守阵容快照（冻结）';

CREATE TABLE IF NOT EXISTS `arena_battle` (
    `battle_id`    VARCHAR(64)     NOT NULL,
    `attacker_id`  BIGINT UNSIGNED NOT NULL,
    `defender_id`  BIGINT UNSIGNED NOT NULL,
    `server_id`    INT UNSIGNED    NOT NULL,
    `season_id`    INT UNSIGNED    NOT NULL,
    `result`       VARCHAR(8)      NOT NULL COMMENT 'WIN/LOSE/DRAW',
    `score_delta`  BIGINT          NOT NULL DEFAULT 0 COMMENT '本次积分变化',
    `created_at`   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`battle_id`),
    KEY `idx_arena_battle_attacker` (`attacker_id`, `created_at`),
    KEY `idx_arena_battle_defender` (`defender_id`, `created_at`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '擂台挑战记录';

CREATE TABLE IF NOT EXISTS `mail` (
    `mail_id`    VARCHAR(64)     NOT NULL COMMENT '邮件 id（发奖方给的唯一串）',
    `player_id`  BIGINT UNSIGNED NOT NULL COMMENT '0 = 全服广播',
    `server_id`  INT UNSIGNED    NOT NULL,
    `title_term` INT UNSIGNED    NOT NULL,
    `body_term`  INT UNSIGNED    NOT NULL,
    `drop_id`    INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '附件 drop id；0 = 无附件',
    `expire_at`  DATETIME        NULL DEFAULT NULL COMMENT '到期时间；NULL = 永久',
    `is_read`    TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `claimed`    TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `created_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`mail_id`, `player_id`),
    KEY `idx_mail_player_time` (`player_id`, `created_at`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '系统邮件';

CREATE TABLE IF NOT EXISTS `announcement` (
    `announce_id` VARCHAR(64)     NOT NULL,
    `server_id`   INT UNSIGNED    NOT NULL,
    `title_term`  INT UNSIGNED    NOT NULL,
    `body_term`   INT UNSIGNED    NOT NULL,
    `priority`   INT UNSIGNED    NOT NULL DEFAULT 0,
    `start_at`    DATETIME        NOT NULL,
    `end_at`      DATETIME        NOT NULL,
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`announce_id`, `server_id`),
    KEY `idx_announce_active` (`server_id`, `start_at`, `end_at`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '全服公告';