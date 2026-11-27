-- =====================================================================
-- V13：战报落库（battle_report）
--
-- 一场打完了，"当时到底发生了什么"必须能原样取回来：客户端要能按 battle_id 重放，
-- 事后对账要能复现同一场战斗，数值改动后要能回看旧战报。
-- 所以这里落的是**完整战报**（事件流 + 快照 + checksum），不是一个摘要。
--
-- 三条设计决定：
--
-- 1. report 存 LONGTEXT 而不是 JSON 列：战报体积大（12 单位 30 回合可达几百 KB），
--    JSON 列会把它整体塞进 InnoDB 的 undo/溢出页，列表查询一旦带上这列就会拖垮主库。
--    列表页只查元信息列（见 idx_battle_report_player_time），report 列只在按
--    battle_id 精确查询时才读——那是唯一必须读整份的时候。
--
-- 2. seed / checksum 存 VARCHAR 而不是 BIGINT：Java long 超出 JS 安全整数范围，
--    当 number 传输会被截断；战报要下发到客户端，字符串是最省事的口径。
--
-- 3. 权限靠 (player_id, battle_id) 联合索引兜底：查别人的 battle_id 时，
--    WHERE player_id = ? 这一条直接不命中，不用先查存在性再判归属（那是两次查询，
--    而且两次之间还可能被并发改动）。
-- =====================================================================
CREATE TABLE IF NOT EXISTS `battle_report` (
    `battle_id`      VARCHAR(64)     NOT NULL COMMENT '战斗 id，与请求 rid 一致',
    `player_id`      BIGINT UNSIGNED NOT NULL,
    `server_id`      INT UNSIGNED    NOT NULL COMMENT '区服 id',
    `stage_id`       INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '关卡 id；非关卡玩法为 0',
    `battle_mode`    INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '战斗模式 id，1=PVE 主线',
    `config_version` VARCHAR(32)     NOT NULL COMMENT '数值表版本，参与复现校验',
    `seed`           VARCHAR(32)     NOT NULL COMMENT '战斗种子（字符串，见上方第 2 条）',
    `checksum`       VARCHAR(32)     NOT NULL COMMENT '事件流校验和（十六进制字符串）',
    `result`         VARCHAR(8)      NOT NULL COMMENT 'WIN / LOSE / DRAW',
    `rounds`         INT UNSIGNED    NOT NULL DEFAULT 0,
    `elapsed_ticks`  BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'CTB 逻辑 tick 数（不是毫秒）',
    `report`         LONGTEXT        NOT NULL COMMENT '完整战报 JSON（单位快照 + 事件流）',
    `created_at`     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`battle_id`),
    KEY `idx_battle_report_player_time` (`player_id`, `created_at`),
    KEY `idx_battle_report_player_battle` (`player_id`, `battle_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '战斗战报（可回放）';
