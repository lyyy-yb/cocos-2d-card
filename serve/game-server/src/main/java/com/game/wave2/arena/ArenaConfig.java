package com.game.wave2.arena;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 擂台配置的读取：<b>只读内容线的权威表 {@code shared-config/arena.json}</b>。
 *
 * <p><b>收口决定：jar 内不再留 provisional 副本</b>。内容线已经出了权威表，
 * 服务端 jar 里再打包一份 {@code wave2/arena.json} 就是<b>两份真相</b>——
 * 两份表一旦对不上，「服务端现在跑的是哪一份」就没人说得清了，
 * 而过期的那份还恰好是会出错的那份（机器人阶梯过期 ⇒ 中期玩家匹配不到对手）。
 *
 * <p>所以口径是：
 * <ul>
 *   <li><b>只读 {@code shared-config/arena.json}</b>（{@code game.config-dir} 目录下）；</li>
 *   <li><b>读不到就启动即报错</b>——构造函数里就加载，缺文件直接让 Spring 装配失败，
 *       错误信息写清「缺少 shared-config/arena.json（擂台配置归内容线）」。</li>
 * </ul>
 *
 * <p><b>宁可起不来，也不能带着一份过期数据开打。</b>
 */
@Component
public class ArenaConfig {

    /** 内容线的权威表文件名（放在 {@code game.config-dir} 目录下）。 */
    private static final String FILE_NAME = "arena.json";

    private final Path configDir;
    private final ObjectMapper json;

    /**
     * 解析后的配置行。
     *
     * <p><b>启动期就加载</b>（不是第一次用时懒加载）：表读不到、表坏了、行不对，
     * 都应该在服务起来之前就炸，而不是等到第一个玩家点开擂台才发现。
     */
    private final ArenaDef def;

    public ArenaConfig(@Value("${game.config-dir:../shared-config}") String configDir, ObjectMapper json) {
        this.configDir = Path.of(configDir);
        this.json = json;
        this.def = load();
    }

    /**
     * 擂台配置（内容线权威表的那一行）。
     *
     * @return 配置行
     */
    public ArenaDef def() {
        return def;
    }

    /** 当前配置目录（给日志与报告用）。 */
    public String configDir() {
        return configDir.toString();
    }

    private ArenaDef load() {
        Path p = configDir.resolve(FILE_NAME);
        if (!Files.exists(p)) {
            throw new IllegalStateException(
                    "缺少 shared-config/arena.json（擂台配置归内容线）：" + p.toAbsolutePath()
                            + "（jar 内已不再打包 provisional 副本；擂台配置只有内容线这一份真相）");
        }
        ArenaDef.Table table;
        try {
            table = json.readValue(p.toFile(), ArenaDef.Table.class);
        } catch (IOException e) {
            throw new IllegalStateException("读擂台配置失败：" + p.toAbsolutePath(), e);
        }
        if (table.rows().isEmpty()) {
            throw new IllegalStateException("shared-config/arena.json 里一行配置都没有");
        }
        for (ArenaDef row : table.rows()) {
            if (row.id() == 1) {
                return row;
            }
        }
        throw new IllegalStateException("shared-config/arena.json 里没有 id=1 的配置行");
    }
}
