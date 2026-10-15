package com.game.config;

import com.game.biz.SensitiveWordService;
import java.nio.file.Path;
import java.nio.file.Paths;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 词库定位与装配。
 *
 * <p>词库在 {@code shared-config/dict/} 下，跟着配置目录走——
 * 导表工具产出的东西都该在同一个目录里，否则「这份配置对应哪个词库版本」
 * 就说不清了。词库**不计入配置表预算**（04 §2.5），但同样跟版本号一起发布。
 */
@Configuration
public class WordDictConfiguration {

    private static final Logger log = LoggerFactory.getLogger(WordDictConfiguration.class);

    @Bean
    public SensitiveWordService.WordDictLocation wordDictLocation(GameProperties props) {
        Path dir = Paths.get(props.getConfigDir()).toAbsolutePath().normalize().resolve("dict");
        log.info("词库目录 {}", dir);
        return fileName -> dir.resolve(fileName);
    }

    /**
     * 占位说明：词库定位本身不需要 DataSource，这里保留 ObjectProvider 只是为了
     * 明确表达「它与数据库无关」，避免以后有人误加依赖。
     */
    @SuppressWarnings("unused")
    private void dbIndependent(ObjectProvider<?> ignored) {
    }
}
