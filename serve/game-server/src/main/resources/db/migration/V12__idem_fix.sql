-- ---------------------------------------------------------------------
-- V12：幂等键收敛到玩家维度
--
-- 缺陷（高危）：idem_record 的主键是 (rid, endpoint)。rid 约定是客户端生成的
-- UUID v4，但服务端没有把它和玩家绑在一起。于是玩家 B 拿同一个 (rid, endpoint)
-- 发起请求时唯一键冲突 -> 走进回放分支 -> **把玩家 A 的响应原样回放给玩家 B**：
-- B 白拿一份 A 的奖励，响应里还带着 A 的资产数据（跨玩家数据泄漏）。
--
-- 修法：主键改成 (player_id, rid)。rid 只需要在「本玩家内」唯一，
-- 跨玩家撞号互不影响；endpoint 列保留（排障时能看出这笔 rid 当时打的哪个接口），
-- 但不再进主键。
--
-- 附带：player_id 从可空改为 NOT NULL。幂等必须绑定玩家，
-- 留一个「没有玩家」的共享键空间等于把跨玩家回放的门又留了一条。
-- ---------------------------------------------------------------------

-- 旧数据里 player_id IS NULL 的行（游客阶段的历史记录）没有玩家可归属，
-- 直接清掉：幂等记录本来就只保留一个 TTL 窗口，丢几行不会影响任何玩家。
DELETE FROM `idem_record` WHERE `player_id` IS NULL;

ALTER TABLE `idem_record`
    DROP PRIMARY KEY,
    MODIFY COLUMN `player_id` BIGINT UNSIGNED NOT NULL
        COMMENT '幂等键的第一段：rid 只在本玩家内唯一',
    ADD PRIMARY KEY (`player_id`, `rid`),
    ADD KEY `idx_endpoint` (`endpoint`),
    ADD KEY `idx_status_created` (`status`, `created_at`);
