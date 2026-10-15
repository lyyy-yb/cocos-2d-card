package com.game.config;

import com.game.common.ErrorCode;
import com.game.common.BizException;
import javax.sql.DataSource;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationInitializer;
import java.nio.file.Path;
import java.nio.file.Paths;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 配置装配。
 *
 * <p>{@link SharedConfig} 在**启动期**构建完成：目录缺文件、JSON 解析失败、字段缺失，
 * 三种情况都会让应用起不来。这是刻意的——宁可起不来，也不能带着脏配置对外开打。
 */
@Configuration
@EnableConfigurationProperties(GameProperties.class)
public class SharedConfigConfiguration {

    private static final Logger log = LoggerFactory.getLogger(SharedConfigConfiguration.class);

    @Bean
    public SharedConfig sharedConfig(GameProperties props) {
        Path dir = Paths.get(props.getConfigDir()).toAbsolutePath().normalize();
        SharedConfig config = new ConfigLoader().load(dir);
        log.info("配置加载完成 dir={} configVersion={} clientVersion={} minClientVersion={} "
                        + "sqlVersion={} roles={} skills={} buffs={} terms={}",
                dir, config.configVersion(),
                config.version().clientVersion(), config.version().minClientVersion(),
                config.version().sqlVersion(),
                config.roles().size(), config.skills().size(),
                config.buffs().size(), config.terms().size());
        return config;
    }

    @Bean
    public ConfigVersionGuard configVersionGuard(SharedConfig config, GameProperties props) {
        return new ConfigVersionGuard(
                config.configVersion(),
                config.version().clientVersion(),
                config.version().minClientVersion(),
                props.isStrictConfigVersion());
    }

    /**
     * 数据库结构版本校验。
     *
     * <p>用 {@link ObjectProvider} 显式取数据源，而不是 {@code @ConditionalOnBean}：
     * 那个注解只在自动配置类上按顺序可靠，用在普通 {@code @Configuration} 的
     * {@code @Bean} 方法上会不会生效取决于装配顺序——实测就是不生效，
     * 校验器压根没被创建，还以为"通过了"。
     *
     * <p>必须读「迁移后」的版本，所以显式先取 {@link FlywayMigrationInitializer}（取到即执行迁移）。
     * 本 Bean 只依赖 DataSource，Spring 并不保证 Flyway 先于它初始化，靠的是装配顺序碰巧对；
     * 这里把依赖写明。{@code local} 档没有 Flyway，取到 null 即跳过。
     */
    @Bean
    public SqlVersionChecker sqlVersionChecker(ObjectProvider<DataSource> dataSources,
                                               ObjectProvider<FlywayMigrationInitializer> flywayInit,
                                               SharedConfig config) {
        flywayInit.getIfAvailable();
        SqlVersionChecker checker = new SqlVersionChecker(
                dataSources.getIfAvailable(), config.version().sqlVersion());
        checker.verifyAtStartup();
        return checker;
    }
}