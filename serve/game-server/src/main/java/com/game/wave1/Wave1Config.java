package com.game.wave1;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 波 1 玩法的配置读取。
 *
 * <p>配置来源分两层：
 * <ol>
 *   <li><b>shared-config 目录下的同名文件</b>——内容线的权威表，优先；</li>
 *   <li><b>jar 内置的 provisional 表</b>（类路径 {@code wave1/}）——内容线的表还没落位时兜底。</li>
 * </ol>
 *
 * <p>为什么要有兜底层：数值归内容线，服务端只消费。
 * 内容线的表没到位时服务端也得能起来、能跑测试——
 * 但 provisional 只是<b>权威表 schema 的最小样例</b>（取权威表的前几行原样拷贝），
 * 形状必须与权威表逐字段一致，否则「同一个读取器、两种文件形状」又会撞车。
 *
 * <p><b>兜底默认是关的</b>（{@code game.config.allow-provisional=false}）：
 * provisional 是快照，内容线每次出表它就旧一截；部署漏拷 shared-config 时，
 * 静默回退等于「服务器跑着过期数值还没人知道」（波 2b provisional 复活事故的同款坑）。
 * 所以权威表缺文件直接启动失败，逼人补表；只有本地开发
 * （{@code application-local.yml} 已显式放开）才允许兜底。
 *
 * <p><b>文件名以内容线为准</b>：{@code dungeon / tower / world-boss / achievement /
 * daily-task / signin}（注意是连字符，不是 provisional 时期的 {@code worldboss / dailytask}）。
 * 类路径兜底文件用同一个名字，所以两层的文件名不可能再对不上。
 *
 * <p>各玩法自己定义 record 形状（{@code rows} 容器 + 权威字段），本类只负责
 * 「把文件读成那个形状」，不在这里堆一堆 getter——那是把六份配置塞进一个类里的开始。
 */
@Component
public class Wave1Config {

    private final Path configDir;
    /** false = 权威表缺文件直接失败（默认）；true = 允许回退 jar 内 provisional（仅本地开发）。 */
    private final boolean allowProvisional;
    private final ObjectMapper json;

    /**
     * @param configDir shared-config 目录（相对进程工作目录或绝对路径）
     * @param allowProvisional 是否允许 classpath provisional 兜底（默认 false，生产必须 false）
     * @param json      Spring 配好的 Jackson
     */
    public Wave1Config(@Value("${game.config-dir:../shared-config}") String configDir,
                       @Value("${game.config.allow-provisional:false}") boolean allowProvisional,
                       ObjectMapper json) {
        this.configDir = Path.of(configDir);
        this.allowProvisional = allowProvisional;
        this.json = json;
    }

    /**
     * 读一个玩法配置：shared-config 优先，否则读 jar 内 provisional。
     *
     * @param name 内容线文件名（不含扩展名），如 dungeon / tower / world-boss / daily-task
     * @param type 目标形状，由调用方自己的 record 定义
     * @param <T>  目标类型
     * @return 解析后的配置对象
     */
    public <T> T read(String name, Class<T> type) {
        Path p = configDir.resolve(name + ".json");
        try {
            if (Files.exists(p)) {
                return json.readValue(p.toFile(), type);
            }
            if (!allowProvisional) {
                throw new IllegalStateException(
                        "shared-config 缺表：" + p.toAbsolutePath()
                                + "。jar 内 provisional 只是过期快照，生产/联调不许静默回退——"
                                + "补齐权威表；本地开发确要兜底，显式加 game.config.allow-provisional=true。");
            }
            try (InputStream in = getClass().getClassLoader()
                    .getResourceAsStream("wave1/" + name + ".json")) {
                if (in == null) {
                    throw new IllegalStateException(
                            "找不到玩法配置：" + name + ".json（shared-config 与内置 provisional 都没有）");
                }
                return json.readValue(in, type);
            }
        } catch (IOException e) {
            throw new IllegalStateException("读玩法配置失败：" + name + ".json", e);
        }
    }

    /**
     * 当前配置目录（给日志与报告用）。
     *
     * @return 配置目录路径
     */
    public String configDir() {
        return configDir.toString();
    }
}
