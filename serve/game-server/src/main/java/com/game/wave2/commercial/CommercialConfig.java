package com.game.wave2.commercial;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 商业化商品表的读取：<b>shared-config 优先，回落 jar 内 provisional</b>。
 *
 * <p><b>为什么有两层</b>：这张表归内容线，本轮还没有（契约 §1.2）。
 * 但服务端不能因为「内容线的表还没出」就起不来——测试要能跑、联调要能起。
 * 所以 jar 里放一份 <b>形状逐字段一致</b> 的 provisional 兜底
 * （{@code classpath:wave3/commercial.json}）。
 *
 * <p><b>两层不是两份真相</b>：provisional 只是「权威表 schema 的最小样例」，
 * 数值全是占位（reward 全是 0 词条、dropId 指向已有掉落）。
 * 内容线的 `shared-config/commercial.json` 一落位，它就是唯一真相，provisional 自动让位。
 * 服务端<b>不读</b> provisional 里的数值当权威——它就是兜底，读到就是读到。
 *
 * <p><b>读不到就启动即报错</b>（构造器里加载，不懒加载）：
 * 两份都没有 = 商品表整个不存在，让它起不来比带着空表开打好。
 */
@Component
public class CommercialConfig {

    /** 内容线的权威表文件名（放在 {@code game.config-dir} 目录下）。 */
    private static final String FILE_NAME = "commercial.json";

    /** jar 内 provisional 兜底（类路径）。 */
    private static final String CLASSPATH_FALLBACK = "wave3/commercial.json";

    private final Path configDir;
    private final ObjectMapper json;

    /** 解析后的商品行（表内顺序）。 */
    private final java.util.List<CommercialDef> products;

    /** 商品 id → 行。 */
    private final java.util.Map<Integer, CommercialDef> byId;

    /** 这次是从哪一层读到的（给日志与报告用）。 */
    private final String source;
    /** false = 权威表缺文件直接失败（默认）；true = 允许回退 jar 内 provisional（仅本地开发）。 */
    private final boolean allowProvisional;

    public CommercialConfig(@Value("${game.config-dir:../shared-config}") String configDir,
                            @Value("${game.config.allow-provisional:false}") boolean allowProvisional,
                            ObjectMapper json) {
        this.configDir = Path.of(configDir);
        this.allowProvisional = allowProvisional;
        this.json = json;
        Loaded loaded = load();
        this.products = loaded.rows();
        this.source = loaded.source();
        java.util.Map<Integer, CommercialDef> map = new java.util.LinkedHashMap<>();
        for (CommercialDef p : this.products) {
            map.put(p.id(), p);
        }
        this.byId = java.util.Collections.unmodifiableMap(map);
        for (CommercialDef p : this.products) {
            if (!CommercialDef.TYPES.contains(p.type())) {
                throw new IllegalStateException(
                        "commercial.json 第 " + p.id() + " 行的商品类型不认识：" + p.type()
                                + "（支持 " + CommercialDef.TYPES + "）");
            }
        }
    }

    /** 全部商品（表内顺序）。 */
    public java.util.List<CommercialDef> products() {
        return products;
    }

    /** 取商品；不存在返回 null（调用方自己决定报 NOT_FOUND 还是别的）。 */
    public CommercialDef find(int id) {
        return byId.get(id);
    }

    /** 本次配置来源：{@code shared-config} 或 {@code jar-provisional}。 */
    public String source() {
        return source;
    }

    /** 当前配置目录（给日志用）。 */
    public String configDir() {
        return configDir.toString();
    }

    /** 一次读取的结果：行 + 来源。 */
    private record Loaded(java.util.List<CommercialDef> rows, String source) {
    }

    private Loaded load() {
        Path p = configDir.resolve(FILE_NAME);
        if (Files.exists(p)) {
            try {
                CommercialDef.Table table = json.readValue(p.toFile(), CommercialDef.Table.class);
                if (table.rows().isEmpty()) {
                    throw new IllegalStateException("shared-config/commercial.json 里一行商品都没有");
                }
                return new Loaded(table.rows(), "shared-config");
            } catch (IOException e) {
                throw new IllegalStateException("读商业化商品表失败：" + p.toAbsolutePath(), e);
            }
        }
        if (!allowProvisional) {
            throw new IllegalStateException(
                    "shared-config 缺表：" + p.toAbsolutePath()
                            + "。jar 内 provisional 只是过期快照，生产/联调不许静默回退——"
                            + "补齐权威表；本地开发确要兜底，显式加 game.config.allow-provisional=true。");
        }
        try (InputStream in = getClass().getClassLoader()
                .getResourceAsStream(CLASSPATH_FALLBACK)) {
            if (in == null) {
                throw new IllegalStateException(
                        "缺少商业化商品表：shared-config/" + FILE_NAME + " 与 jar 内 " + CLASSPATH_FALLBACK
                                + " 都没有（商品表归内容线；jar 内只应有兜底副本）");
            }
            CommercialDef.Table table = json.readValue(in, CommercialDef.Table.class);
            if (table.rows().isEmpty()) {
                throw new IllegalStateException("jar 内 provisional 商品表一行商品都没有");
            }
            return new Loaded(table.rows(), "jar-provisional");
        } catch (IOException e) {
            throw new IllegalStateException("读 jar 内 provisional 商品表失败：" + CLASSPATH_FALLBACK, e);
        }
    }
}
