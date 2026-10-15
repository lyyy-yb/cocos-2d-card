-- =====================================================================
-- V1 地基迁移：区服 / 账号 / 玩家 / 钱包 / 幂等 / 资产流水
--
-- 三条硬约束（违反等于埋雷）：
--   1. 所有玩家相关表带 server_id —— 单服起步，日后新开服不用全表迁移。
--   2. 迁移只向前兼容：不写 DROP COLUMN、不改已发布列的语义。
--      真要删字段，先停止使用 → 下个版本再删。
--   3. 字符集 utf8mb4：人名要能存生僻字（"㐀"这种 GBK 存不下的）。
--
-- 版本号语义：本文件对应 version.json 的 sqlVersion。
-- 加了新迁移脚本就把 sqlVersion +1，否则 §2.2 的启动期校验会拒绝启动。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 区服：逻辑服架构，一套部署承载多个服
-- 新开服 = 插一行 here，不新部署进程
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `server` (
    `id`          INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name`        VARCHAR(64)  NOT NULL COMMENT '服名，如「三国·无双」',
    `status`      TINYINT      NOT NULL DEFAULT 0 COMMENT '0=正常 1=维护 2=火爆 3=新服',
    `recommend`   TINYINT      NOT NULL DEFAULT 0 COMMENT '是否推荐新玩家进入',
    `open_at`     DATETIME     NOT NULL COMMENT '开服时间：开服活动/排行赛季的基准',
    `seq`         INT          NOT NULL DEFAULT 0 COMMENT '列表排序，小的在前',
    `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_status_seq` (`status`, `seq`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '区服列表';

-- ---------------------------------------------------------------------
-- 账号：一个手机号 = 一个账号，可跨服
-- provider 预留渠道联运（当前只做官网/TapTap）
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `account` (
    `id`               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `phone`            VARCHAR(32)     NOT NULL COMMENT '登录手机号；游客登录时存生成的虚拟号',
    `realname_status`  TINYINT         NOT NULL DEFAULT 0 COMMENT '0=未实名 1=已实名 2=实名有误',
    `realname_id`      VARCHAR(64)     NULL COMMENT '实名标识（hash，不存明文）',
    `birth_ym`         CHAR(7)         NULL COMMENT '出生年月 YYYY-MM，防沉迷与充值限额用',
    `provider`         VARCHAR(32)     NOT NULL DEFAULT 'OFFICIAL' COMMENT 'OFFICIAL / TAPTAP / 渠道',
    `banned_until`     DATETIME        NULL COMMENT '封禁到期时间；NULL=未封',
    `created_at`       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_phone_provider` (`phone`, `provider`),
    KEY `idx_banned` (`banned_until`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '账号';

-- ---------------------------------------------------------------------
-- 玩家：account × server_id → player
-- 一个账号在每个服各有一个角色
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `player` (
    `id`             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `account_id`     BIGINT UNSIGNED NOT NULL,
    `server_id`      INT UNSIGNED    NOT NULL,
    `name`           VARCHAR(32)     NOT NULL COMMENT '角色名，过敏感词；VARCHAR 留足扩展',
    `level`          INT             NOT NULL DEFAULT 1,
    `exp`            BIGINT          NOT NULL DEFAULT 0,
    `power`          BIGINT          NOT NULL DEFAULT 0 COMMENT '战力，由 settle 统一重算，不允许业务代码直接写',
    `config_version` VARCHAR(16)     NOT NULL COMMENT '玩家战力/阵容结算时用的配置版本，排障时能定位是哪张表算的',
    `created_at`     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_server_name` (`server_id`, `name`),
    UNIQUE KEY `uk_account_server` (`account_id`, `server_id`),
    KEY `idx_server_power` (`server_id`, `power` DESC) COMMENT '排行榜按服取战力榜',
    CONSTRAINT `fk_player_account` FOREIGN KEY (`account_id`) REFERENCES `account` (`id`),
    CONSTRAINT `fk_player_server` FOREIGN KEY (`server_id`) REFERENCES `server` (`id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家';

-- ---------------------------------------------------------------------
-- 钱包：货币独立表，便于原子扣减（UPDATE ... WHERE balance >= x）
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wallet` (
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `coin`       BIGINT          NOT NULL DEFAULT 0 COMMENT '元宝（软货币）',
    `silver`     BIGINT          NOT NULL DEFAULT 0 COMMENT '银两',
    `stamina`    INT             NOT NULL DEFAULT 0,
    `diamond`    BIGINT          NOT NULL DEFAULT 0 COMMENT '钻石（硬货币，充值获得）',
    `updated_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`),
    CONSTRAINT `fk_wallet_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家钱包';

-- ---------------------------------------------------------------------
-- 幂等记录：rid → 请求结果
-- 「同一 rid 连发 10 次，资产只变一次」靠这张表（配合唯一键）
-- 不做分布式锁：唯一键冲突即代表另一个线程正在处理，直接返回处理中
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `idem_record` (
    `rid`         VARCHAR(64)     NOT NULL COMMENT '客户端生成的请求 id',
    `player_id`   BIGINT UNSIGNED NULL COMMENT '游客登录阶段还没有 player_id',
    `endpoint`    VARCHAR(64)     NOT NULL COMMENT '接口路径：同一 rid 打到不同接口视为不同请求',
    `status`      TINYINT         NOT NULL DEFAULT 0 COMMENT '0=处理中 1=已完成',
    `response`    MEDIUMTEXT      NULL COMMENT '已完成时的响应体，原样回放',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `expires_at`  DATETIME        NOT NULL COMMENT '过期时间，取自 const.idempotency.ttl_seconds',
    PRIMARY KEY (`rid`, `endpoint`),
    KEY `idx_expires` (`expires_at`) COMMENT '过期记录靠这个索引清理',
    CONSTRAINT `fk_idem_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '请求幂等记录';

-- ---------------------------------------------------------------------
-- 资产流水：所有加减资源都要记一行
-- 对账、日报、客诉排查全靠它；参考项目把「点击获得金币」都记账，我们照做
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `asset_log` (
    `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `player_id`   BIGINT UNSIGNED NOT NULL,
    `server_id`   INT UNSIGNED    NOT NULL COMMENT '冗余 server_id：跨服查账不必回表 join',
    `item_key`    VARCHAR(64)     NOT NULL COMMENT '资源类型：coin / silver / item_1001 …',
    `delta`       BIGINT          NOT NULL COMMENT '变化量，正入负出',
    `balance`     BIGINT          NOT NULL COMMENT '变化后余额，快查用',
    `reason`      VARCHAR(64)     NOT NULL COMMENT '来源：BATTLE_REWARD / GM_GRANT / SHOP_BUY …',
    `rid`         VARCHAR(64)     NULL COMMENT '触发本次变动的请求 id，可回溯到幂等记录',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_player_time` (`player_id`, `created_at`),
    KEY `idx_item_time` (`item_key`, `created_at`) COMMENT '日报按资源类型聚合',
    KEY `idx_rid` (`rid`),
    CONSTRAINT `fk_asset_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '资产流水';

-- ---------------------------------------------------------------------
-- 首个区服：保证「插一行就能出现第二个服」这条验收可以现场演示
-- ---------------------------------------------------------------------
INSERT INTO `server` (`name`, `status`, `recommend`, `open_at`, `seq`)
SELECT '三国·无双', 0, 1, NOW(), 1
WHERE NOT EXISTS (SELECT 1 FROM `server` WHERE `seq` = 1);
