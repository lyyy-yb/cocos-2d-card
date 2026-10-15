package com.game.config;

import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 数据库结构版本校验（04 §2.2 三版本号里的 {@code sqlVersion}）。
 *
 * <p>要防的事故：代码里的 Mapper 按新结构写，而数据库还停在旧结构。
 * 表现是某个字段永远是 null、或者某条插入直接报「列不存在」，而这类问题
 * 只有在<b>那条特定路径被走到时</b>才炸——可能上线三天后才第一次有人充值失败。
 *
 * <p>所以规则很硬：<b>不一致就拒绝启动</b>，不降级、不警告后继续。
 *
 * <p>取库里的实际版本用 {@code MAX(CAST(version AS UNSIGNED))}：Flyway 的 {@code version} 列是 VARCHAR，
 * 直接 {@code MAX} 按字符串比，'9' 大于 '10'——V10 一加进来校验器就读成 v9 拒绝启动（2026-10-15 实际踩到）。
 * {@code version} 是 Flyway 的数字版本号（V1、V2 …），与 {@code version.json} 的 {@code sqlVersion} 是同一套编号，
 * 规则：<b>新增一个迁移脚本就把 sqlVersion 加 1</b>。
 */
public class SqlVersionChecker {

    private static final Logger log = LoggerFactory.getLogger(SqlVersionChecker.class);

    private final DataSource dataSource;
    private final int declared;

    /**
     * @param dataSource 可以为 null —— local profile 明确排除了数据源。
     *                   这时**不假装校验过**，只打一条说清「没校验」的日志。
     */
    public SqlVersionChecker(DataSource dataSource, int declared) {
        this.dataSource = dataSource;
        this.declared = declared;
    }

    /**
     * 启动期校验。不一致直接抛异常，让进程起不来。
     *
     * @return 实际版本；跳过校验时返回声明值（并已在日志里说明跳过）
     */
    public int verifyAtStartup() {
        if (dataSource == null) {
            log.warn("当前 profile 无数据源，**跳过**数据库结构版本校验。"
                    + "version.json 声明 sqlVersion={}，本次未做任何核对", declared);
            return declared;
        }

        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        Integer actual = jdbc.queryForObject(
                "SELECT MAX(CAST(version AS UNSIGNED)) FROM flyway_schema_history WHERE success = 1",
                Integer.class);
        int dbVersion = actual == null ? 0 : actual;

        if (dbVersion != declared) {
            throw new IllegalStateException(
                    "数据库结构版本与配置声明不一致，拒绝启动：数据库当前 v" + dbVersion
                            + "（flyway_schema_history），version.json 声明 sqlVersion=" + declared
                            + (dbVersion < declared
                            ? "。缺迁移脚本，先执行 Flyway 迁移再启动"
                            : "。数据库比代码新，多半是回滚了代码，应把 sqlVersion 调到 "
                            + dbVersion + " 或重新部署对应版本"));
        }
        log.info("数据库结构版本校验通过 sqlVersion={}", dbVersion);
        return dbVersion;
    }

    public int declared() {
        return declared;
    }
}
