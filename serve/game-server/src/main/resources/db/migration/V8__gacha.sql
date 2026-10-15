-- =====================================================================
-- V8：抽卡（M2）
--
-- player_gacha：每个玩家每个卡池的保底计数。保底是"玩家 × 卡池"的状态，
--   放在玩家宽表上的话，每加一个限定池就要加一列——那正是参考项目玩家表膨胀的路数。
-- gacha_log：每一抽一行。抽卡结果是玩家最容易起争议的数据（"我抽了 200 次没出"），
--   必须能逐抽追溯：哪个池、哪次请求（rid）、第几张、是否保底、生成了哪张卡。
-- =====================================================================
CREATE TABLE IF NOT EXISTS `player_gacha` (
    `player_id`    BIGINT UNSIGNED NOT NULL,
    `pool_id`      INT UNSIGNED    NOT NULL COMMENT 'gacha.json 的卡池 id',
    `server_id`    INT UNSIGNED    NOT NULL,
    `pity_counter` INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '距上次出保底稀有度已抽了几次',
    `total_draws`  INT UNSIGNED    NOT NULL DEFAULT 0,
    `updated_at`   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `pool_id`),
    CONSTRAINT `fk_gacha_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家卡池保底状态';

CREATE TABLE IF NOT EXISTS `gacha_log` (
    `id`          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
    `player_id`   BIGINT UNSIGNED  NOT NULL,
    `server_id`   INT UNSIGNED     NOT NULL,
    `pool_id`     INT UNSIGNED     NOT NULL,
    `rid`         VARCHAR(64)      NOT NULL COMMENT '触发本次抽卡的请求 id',
    `seq`         TINYINT UNSIGNED NOT NULL COMMENT '本次请求内的第几抽（0 起）',
    `role_id`     INT UNSIGNED     NOT NULL,
    `rarity`      TINYINT UNSIGNED NOT NULL,
    `card_uid`    BIGINT UNSIGNED  NOT NULL COMMENT '生成的卡牌实例',
    `guarantee`   VARCHAR(8)       NULL COMMENT 'HARD = 硬保底，TEN = 十连保底，NULL = 正常抽出',
    `created_at`  DATETIME(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    KEY `idx_gacha_player_time` (`player_id`, `created_at`),
    CONSTRAINT `fk_gachalog_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '抽卡记录（逐抽）';
