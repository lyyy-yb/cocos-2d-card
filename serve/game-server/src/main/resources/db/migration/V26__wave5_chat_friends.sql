-- 波 5：聊天与好友（schema-chat-friends.md §3）。
-- 两张都是新表：回退只需删表，不动既有表。
-- player_id 不建外键：合规要求聊天留痕 180 天，玩家注销号时记录必须还在。

CREATE TABLE IF NOT EXISTS `chat_message` (
    `id`           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '全服单调，客户端按它排序与去重',
    `server_id`    INT UNSIGNED    NOT NULL,
    `channel`      VARCHAR(16)     NOT NULL COMMENT 'WORLD / GUILD / PRIVATE / SYSTEM；MVP 只实现 WORLD',
    `player_id`    BIGINT UNSIGNED NOT NULL COMMENT '发言者；不建外键：删号后聊天记录仍要留痕',
    `target_id`    BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '私聊接收者；WORLD 为 0。私聊历史按会话查询全靠它',
    `player_name`  VARCHAR(32)     NOT NULL COMMENT '名字快照：改名后老消息仍显示当时的名字',
    `content`      VARCHAR(255)    NOT NULL,
    `created_at`   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_channel_time` (`server_id`, `channel`, `id`),
    KEY `idx_player_time` (`player_id`, `id`),
    KEY `idx_private_pair` (`channel`, `player_id`, `target_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '聊天消息';

CREATE TABLE IF NOT EXISTS `friend_relation` (
    `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `player_id`   BIGINT UNSIGNED NOT NULL COMMENT '发起方',
    `target_id`   BIGINT UNSIGNED NOT NULL COMMENT '目标方',
    `state`       VARCHAR(16)     NOT NULL COMMENT 'PENDING 待同意 / ACCEPTED 已好友 / BLOCKED 已拉黑',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_pair` (`player_id`, `target_id`),
    KEY `idx_player_state` (`player_id`, `state`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '好友关系（有向行）';
