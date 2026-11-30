-- 波 6：GM 系统（schema-gm.md §3）。
-- 四张新表 + 三个内置角色，全部 IF NOT EXISTS / INSERT IGNORE —— 回退只需删表，
-- 不动既有表；重复执行不改变已有数据。
--
-- 设计要点（与工单逐条对应）：
--   * gm_user 为空 = 没有任何人能进后台（§G10，默认安全）
--   * gm_role_perm 按操作码授权，加角色不用改代码（§G2/G3）
--   * gm_audit 只增不改不删，应用层不提供删除入口（§G5/S2）
--   * 封号复用 account.banned_until，不新增字段（§G8）

-- ---------------------------------------------------------------------
-- 谁能进后台：一行 = 一个账号 + 一个角色
-- 与玩家共用 account 表：不另立一套「后台账号」，出了事才能顺着 account 查人。
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `gm_user` (
    `account_id`  BIGINT UNSIGNED NOT NULL COMMENT '账号 id（与玩家同一个账号表）',
    `role_id`     INT UNSIGNED    NOT NULL COMMENT '角色 id（gm_role.role_id）',
    `enabled`     TINYINT(1)      NOT NULL DEFAULT 1 COMMENT '0=停用，立即失效',
    `expire_at`   DATETIME        NULL COMMENT 'NULL=长期；非空=到期自动失效',
    `created_by`  BIGINT UNSIGNED NULL COMMENT '谁给他开的',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`account_id`),
    KEY `idx_role` (`role_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = 'GM 账号授权';

-- ---------------------------------------------------------------------
-- 角色：role_key 给代码/配置引用，name 给人看
-- built_in=1 的角色不允许删除（应用层约束，库里只做标记）
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `gm_role` (
    `role_id`   INT UNSIGNED NOT NULL,
    `role_key`  VARCHAR(32) NOT NULL COMMENT 'CS 客服 / OPS 运营 / SUPER 超级管理员',
    `name`      VARCHAR(64) NOT NULL,
    `built_in`  TINYINT(1)  NOT NULL DEFAULT 0 COMMENT '1=内置角色（不可删）',
    PRIMARY KEY (`role_id`),
    UNIQUE KEY `uk_role_key` (`role_key`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = 'GM 角色';

-- ---------------------------------------------------------------------
-- 角色权限：一行 = 该角色拥有一个操作码
-- 操作码见 GmPermission（PLAYER_QUERY / REWARD / BAN / ACTIVITY / ANNOUNCE /
-- MAIL / MOCK_PAY / RECHARGE）。
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `gm_role_perm` (
    `role_id`   INT UNSIGNED NOT NULL,
    `perm_key`  VARCHAR(32) NOT NULL COMMENT '操作码',
    PRIMARY KEY (`role_id`, `perm_key`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '角色权限';

-- ---------------------------------------------------------------------
-- 审计：只增不改不删
-- target_type + target_id 两列而不是一个 id：玩家/账号/活动/邮件/订单的 id 空间不同，
-- 混成一列迟早把「给玩家 A 发奖」记成「给活动 X 发奖」。
-- params_json 落脱敏后的入参；created_at 用 DATETIME(3)：同一毫秒多条操作也能排先后。
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `gm_audit` (
    `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `actor_id`    BIGINT UNSIGNED NOT NULL COMMENT '操作人（gm_user.account_id）',
    `actor_name`  VARCHAR(64)     NOT NULL COMMENT '操作人名字快照（改名后仍可查）',
    `perm_key`    VARCHAR(32)     NOT NULL COMMENT '操作码',
    `target_type` VARCHAR(32)     NOT NULL COMMENT 'PLAYER / ACCOUNT / ACTIVITY / MAIL / ORDER',
    `target_id`   VARCHAR(64)     NOT NULL DEFAULT '',
    `params_json` JSON            NULL COMMENT '入参（敏感字段脱敏后存）',
    `result`      VARCHAR(16)     NOT NULL COMMENT 'OK / REJECTED / ERROR',
    `message`     VARCHAR(255)    NULL COMMENT '失败原因',
    `cost_ms`     INT UNSIGNED    NOT NULL DEFAULT 0,
    `created_at`  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    KEY `idx_actor_time` (`actor_id`, `id`),
    KEY `idx_target` (`target_type`, `target_id`),
    KEY `idx_perm_time` (`perm_key`, `id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = 'GM 操作审计（只增不改不删）';

-- ---------------------------------------------------------------------
-- 内置角色与权限（INSERT IGNORE：已有同 id / 同 key 时保持原样，不覆盖运营改过的配置）
--   CS    客服：只读查询
--   OPS   运营：查询 + 发奖 + 活动 + 公告 + 邮件
--   SUPER 超管：全部（含封号、模拟发货）
-- 封号与模拟发货刻意不给 OPS：这两件事一个是断玩家服务、一个是伪造支付回调，
-- 都该留一道人手确认的门槛；真需要临时开放，加一行 gm_role_perm 即可。
-- ---------------------------------------------------------------------
INSERT IGNORE INTO `gm_role` (`role_id`, `role_key`, `name`, `built_in`) VALUES
    (1, 'CS',    '客服',       1),
    (2, 'OPS',   '运营',       1),
    (3, 'SUPER', '超级管理员', 1);

INSERT IGNORE INTO `gm_role_perm` (`role_id`, `perm_key`) VALUES
    (1, 'PLAYER_QUERY'),
    (1, 'RECHARGE'),
    (2, 'PLAYER_QUERY'),
    (2, 'REWARD'),
    (2, 'ACTIVITY'),
    (2, 'ANNOUNCE'),
    (2, 'MAIL'),
    (2, 'RECHARGE'),
    (3, 'PLAYER_QUERY'),
    (3, 'REWARD'),
    (3, 'BAN'),
    (3, 'ACTIVITY'),
    (3, 'ANNOUNCE'),
    (3, 'MAIL'),
    (3, 'MOCK_PAY'),
    (3, 'RECHARGE');
