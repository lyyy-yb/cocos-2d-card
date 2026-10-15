-- =====================================================================
-- V4 玩家初始化：卡牌实例 + 君主卡
--
-- 这一版把 02 §4.2 的「君主卡链接人物卡」真正落库。两条设计要在这里钉死：
--   1. 卡牌是**实例**（player_card 一行一张），不是引用：同一张卡抽到两次就是两行，
--      否则「用重复卡升星」这件事无法表达。
--   2. 君主卡**不存等级与职业**（player_lord 里没有 level/profession 列），
--      每次实时从 linked_card_uid 指向的卡读取。存了就会出现两份真相，
--      而这两份迟早会不一致。
--
-- 对应 version.json 的 sqlVersion = 4。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 卡牌实例。
--
-- `card_uid` 单调自增，作为全服唯一的卡实例标识：升级、装备、君主链接、
-- 分解都只认它，不认 (player_id, role_id)——同一个 role 可以有很多张。
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `player_card` (
    `card_uid`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '卡牌实例 id，全服唯一',
    `player_id`        BIGINT UNSIGNED NOT NULL,
    `server_id`        INT UNSIGNED    NOT NULL COMMENT '铁律 10：玩家数据第一天就带 server_id',
    `role_id`          INT UNSIGNED    NOT NULL COMMENT 'role.json 里的 roleId；君主卡不在这里',
    `level`            INT UNSIGNED    NOT NULL DEFAULT 1,
    `star`             TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '星级 0~6；君主卡恒为 0',
    `breakthrough`     INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '突破阶数',
    `exp`              BIGINT UNSIGNED NOT NULL DEFAULT 0,
    `skill_levels_json` JSON            NULL COMMENT '各技能等级，键为 skillId',
    `chosen_camp`      VARCHAR(16)     NULL COMMENT '仅 camp=ANY 的魂卡用；普通卡为 NULL',
    `locked`           TINYINT(1)      NOT NULL DEFAULT 0 COMMENT '锁定后不可被分解/当材料',
    `created_at`       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`card_uid`),
    -- 卡包列表按 player_id 查；分页排序也走这个索引
    KEY `idx_player_card` (`player_id`, `role_id`),
    CONSTRAINT `fk_card_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家卡牌实例';

-- ---------------------------------------------------------------------
-- 君主卡：每玩家一行。
--
-- `look_id` 存的是 role.json 里 roleType=LORD 的模板行 id（90001~90004），
-- 由玩家所选职业决定；阵营存 `camp`，由玩家自己选（所以模板行 camp 必须是 ANY）。
--
-- 刻意**没有** level / profession 两列：它们实时取自 linked_card_uid 指向的卡。
-- 存下来的那一刻就是两份真相的第一份，而两份真相迟早不一致。
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `player_lord` (
    `player_id`          BIGINT UNSIGNED NOT NULL,
    `server_id`          INT UNSIGNED    NOT NULL,
    `look_id`            INT UNSIGNED    NOT NULL COMMENT '君主模板 roleId（roleType=LORD）',
    `linked_card_uid`    BIGINT UNSIGNED NULL COMMENT '链接的人物卡；等级与职业实时取自它',
    `camp`               VARCHAR(16)     NOT NULL COMMENT '玩家自选阵营：WEI/SHU/WU/GOD/DEMON',
    `breakthrough`       INT UNSIGNED    NOT NULL DEFAULT 0,
    `points_json`        JSON            NULL COMMENT '潜能点已分配量，替代星级',
    `skill_library_json` JSON            NULL COMMENT '技能库：技能id → 来源卡/来源槽位/职业',
    `equipped_json`      JSON            NULL COMMENT '4 槽装配；只能放当前职业 + 对应槽位的技能',
    `reset_count`        INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '洗点次数',
    `created_at`         DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`         DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`),
    -- 链接的卡被删/分解时要能反查持有它的君主，所以给它单独建索引
    KEY `idx_lord_linked` (`linked_card_uid`),
    CONSTRAINT `fk_lord_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家君主卡';