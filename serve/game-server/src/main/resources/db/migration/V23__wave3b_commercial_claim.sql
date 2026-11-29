-- =====================================================================
-- V23：波 3b 商业化**领取模板**（首充 / 月卡每日 / 成长基金 / VIP 权益 / 限时礼包）
--
-- **只有这一张表**，五个模板共用。理由：
--   五个模板要记的东西其实是同一件事——「这个主体，这个键，已经领过了」；
--   差别只在「键怎么拼」和「条件是什么」，而那两件事都在代码里（claim_key 规则 + 条件校验），
--   不在表结构里。为每个模板建一张表，等于把同一套判重逻辑抄五遍，
--   以后加第六个模板就要第六张表 + 第六份 DDL + 第六个迁移脚本，
--   而它们除了主键名以外一模一样。
--
-- 判重主体用 (scope_type, scope_id) 两列表达，而不是分成两张表：
--   首充是**账号级**（一个账号在每个服各有一个角色，按角色算等于每开一服白拿一次），
--   其余是**角色级**。两种主体放在同一张表里，就不需要两张结构相同的表。
--
-- 主键 (scope_type, scope_id, claim_key) 就是判重键：
--   写入用 INSERT IGNORE，靠**影响行数**判断是不是我领的（1 = 领到了，0 = 已经有人领过），
--   不做「先查再插」——那两步之间会被并发插进来，双发奖励是这类系统最贵的线上事故。
--
-- claim_key 的拼法见 CommercialBenefitDef#claimKey：
--   FIRST_RECHARGE / MONTH_CARD_DAILY:<refId>:<yyyy-MM-dd> / FUND_TIER:<tier>
--   / VIP_BENEFIT:<needVipLevel> / GIFT_CLAIM:<refId>
-- =====================================================================

CREATE TABLE IF NOT EXISTS `commercial_claim` (
    `scope_type` VARCHAR(2)      NOT NULL COMMENT '判重主体：P=按角色 / A=按账号',
    `scope_id`   BIGINT UNSIGNED NOT NULL COMMENT 'player_id 或 account_id',
    `claim_key`  VARCHAR(96)     NOT NULL COMMENT '模板+参数的稳定键',
    `template`   VARCHAR(32)     NOT NULL,
    `server_id`  INT UNSIGNED    NOT NULL,
    `claimed_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`scope_type`, `scope_id`, `claim_key`),
    KEY `idx_claim_scope` (`scope_type`, `scope_id`, `template`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '商业化领取记录';
