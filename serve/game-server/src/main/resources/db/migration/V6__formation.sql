-- =====================================================================
-- V6 阵容落库（02 §4.2）
--
-- 阵容是九宫格：9 格，每格放一张卡、君主、或者空。
-- 三条硬约束在服务端校验（config 表已经给了上限，代码不写死）：
--   1. ≤5 张将卡（君主另占 1 格）；
--   2. 君主必上阵；
--   3. 同一 role 不能两个版本同时上阵。
--
-- 为什么 slots 存 JSON 而不是拆成 9 个子表或 9 列：
-- 九宫格是**整体替换**的（保存阵容 = 覆盖全部 9 格），没有单格查询需求；
-- 拆成 9 行会让每次保存变成 9 次写，还要处理"删掉哪几格"的中间态。
-- JSON 一行一次覆盖，是这个访问模式最省事也最不容易出错的形态。
--
-- 对应 version.json 的 sqlVersion = 6。
-- =====================================================================

-- 阵容类型：主线 / 天梯防守 / 公会战防守。
-- M5 的天梯与公会战还没做，但**类型列现在就留好**——补做时不用回头改已上线玩家的表。
CREATE TABLE IF NOT EXISTS `formation` (
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `type`       VARCHAR(16)     NOT NULL COMMENT 'MAIN 主线 / LADDER 天梯防守 / GUILD_WAR 公会战防守',
    `slots_json` JSON            NOT NULL COMMENT '9 个元素：数字=card_uid，字符串 "LORD"=君主，null=空',
    `updated_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `type`),
    CONSTRAINT `fk_formation_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家阵容（九宫格）';