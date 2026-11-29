package com.game.wave2.arena;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 擂台配置的读取（两层）。
 *
 * <p><b>第一层：{@code shared-config/arena.json}</b>——内容线的权威表，优先。
 * <p><b>第二层：jar 内 {@code wave2/arena.json}</b>——权威表还没落位时的 provisional 副本。
 *
 * <p>为什么要有兜底层：数值归内容线，服务端只消费；但内容线的表没到位时服务端也得能起来、
 * 能跑测试。所以 provisional <b>只是权威表 schema 的一行样例</b>（形状逐字段一致），
 * 而不是"另一套形状的配置文件"。
 *
 * <p>与波 1 的 {@code Wave1Config} 同一口径，差别只有一处：jar 内兜底路径在
 * {@code wave2/} 而不是 {@code wave1/}——{@code Wave1Config} 的类路径前缀写死在
 * {@code wave1/}，波 2 的表不该寄存在波 1 的目录底下，所以这一层自己读。
 */
@Component
public class ArenaConfig {

    /** 内容线的权威表文件名（放在 {@code game.config-dir} 下）。 */
    private static final String FILE_NAME = "arena.json";

    /** jar 内 provisional 副本的类路径。 */
    private static final String CLASSPATH = "wave2/arena.json";

    private final Path configDir;
    private final ObjectMapper json;

    /** 解析后的配置行；缓存是因为每次读都要走一次文件 IO，而配置在一次运行期内不变。 */
    private volatile ArenaDef cached;

    public ArenaConfig(@Value("${game.config-dir:../shared-config}") String configDir, ObjectMapper json) {
        this.configDir = Path.of(configDir);
        this.json = json;
    }

    /**
     * 擂台配置。
     *
     * @return 配置行；表读不到就抛异常（配置坏了就该在启动时失败，不要静默编一份数值）
     */
    public ArenaDef def() {
        ArenaDef d = cached;
        if (d == null) {
            synchronized (this) {
                d = cached;
                if (d == null) {
                    d = load();
                    cached = d;
                }
            }
        }
        return d;
    }

    /** 当前配置目录（给日志与报告用）。 */
    public String configDir() {
        return configDir.toString();
    }

    private ArenaDef load() {
        ArenaDef.Table table = read();
        if (table.rows().isEmpty()) {
            throw new IllegalStateException("arena.json 里一行配置都没有");
        }
        for (ArenaDef row : table.rows()) {
            if (row.id() == 1) {
                return row;
            }
        }
        throw new IllegalStateException("arena.json 里没有 id=1 的配置行");
    }

    private ArenaDef.Table read() {
        Path p = configDir.resolve(FILE_NAME);
        try {
            if (Files.exists(p)) {
                return json.readValue(p.toFile(), ArenaDef.Table.class);
            }
            try (InputStream in = getClass().getClassLoader().getResourceAsStream(CLASSPATH)) {
                if (in == null) {
                    throw new IllegalStateException(
                            "找不到擂台配置：" + FILE_NAME + "（shared-config 与 jar 内 provisional 都没有）");
                }
                return json.readValue(in, ArenaDef.Table.class);
            }
        } catch (IOException e) {
            throw new IllegalStateException("读擂台配置失败：" + FILE_NAME, e);
        }
    }
}
