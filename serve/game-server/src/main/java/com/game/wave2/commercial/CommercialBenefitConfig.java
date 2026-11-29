package com.game.wave2.commercial;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.core.io.ResourceLoader;
import org.springframework.stereotype.Component;

/**
 * 领取权益表的读取：<b>shared-config 优先，回落 jar 内 provisional</b>。
 *
 * <p>读取范式照抄 {@link CommercialConfig}（同一个仓库里同一个问题的两份答案，不各写一套）：
 * <pre>
 * game.commercial.benefit-file（显式指定，最优先，仅测试 / 运维临时用）
 *   ↓ 没配
 * &lt;config-dir&gt;/commercial-benefit.json      ← 内容线的权威表
 *   ↓ 没有
 * classpath:wave3/commercial-benefit.json       ← jar 内 provisional 兜底
 *   ↓ 没有
 * 空表（只 warn，不报错）
 * </pre>
 *
 * <p><b>为什么读不到不报错，而 {@link CommercialConfig} 读不到就启动即失败</b>：
 * 商品表是「没有它就没有商城」，缺了必须起不来；权益表是「没有它就没有领取入口」，
 * 而这三种权益<b>默认本来就没配置</b>（奖励内容归内容线）——为了一个可选功能把整个服务拖挂，
 * 收益是零。所以这里是「空表 + warn」，起得来、领不到（领的时候明确报「奖励未配置」）。
 *
 * <p><b>表里有行但行本身坏了</b>（类型不认识、判重主体不认识）则是<b>启动即报错</b>：
 * 那说明配置写错了，静默跳过等于「这份权益永远不会发出去」，而没人会知道。
 */
@Component
public class CommercialBenefitConfig {

    private static final Logger log = LoggerFactory.getLogger(CommercialBenefitConfig.class);

    /** 内容线的权威表文件名（放在 {@code game.config-dir} 目录下）。 */
    private static final String FILE_NAME = "commercial-benefit.json";

    /** jar 内 provisional 兜底（类路径）。 */
    private static final String CLASSPATH_FALLBACK = "wave3/commercial-benefit.json";

    private final Path configDir;

    /** 显式指定的配置文件（Spring Resource 写法：file: / classpath: / 裸路径）。空 = 不指定。 */
    private final String benefitFile;

    private final ResourceLoader resources;
    private final ObjectMapper json;

    /** 解析后的权益行（表内顺序）。 */
    private final List<CommercialBenefitDef> rows;

    /** 这次是从哪一层读到的（给日志与接口返回用）。 */
    private final String source;
    /** false = 权威表缺文件直接失败（默认）；true = 允许回退 jar 内 provisional（仅本地开发）。 */
    private final boolean allowProvisional;

    public CommercialBenefitConfig(@Value("${game.config-dir:../shared-config}") String configDir,
                                   @Value("${game.commercial.benefit-file:}") String benefitFile,
                                   @Value("${game.config.allow-provisional:false}") boolean allowProvisional,
                                   ResourceLoader resources,
                                   ObjectMapper json) {
        this.configDir = Path.of(configDir);
        this.allowProvisional = allowProvisional;
        this.benefitFile = benefitFile == null ? "" : benefitFile.trim();
        this.resources = resources;
        this.json = json;
        Loaded loaded = load();
        this.rows = loaded.rows();
        this.source = loaded.source();
        log.info("商业化领取权益表加载完成 source={} rows={}", this.source, this.rows.size());
    }

    /** 全部权益行（表内顺序）。 */
    public List<CommercialBenefitDef> rows() {
        return rows;
    }

    /** 本次配置来源：{@code explicit} / {@code shared-config} / {@code jar-provisional} / {@code none}。 */
    public String source() {
        return source;
    }

    /** 当前配置目录（给日志用）。 */
    public String configDir() {
        return configDir.toString();
    }

    /** 一次读取的结果：行 + 来源。 */
    private record Loaded(List<CommercialBenefitDef> rows, String source) {
    }

    private Loaded load() {
        // 1) 显式指定：最高优先级。指了却指不到 = 配置错误，必须炸出来（静默回落等于测了个寂寞）。
        if (!benefitFile.isBlank()) {
            Resource res = resources.getResource(benefitFile);
            if (!res.exists()) {
                throw new IllegalStateException(
                        "指定的商业化权益配置文件不存在：" + benefitFile
                                + "（game.commercial.benefit-file 配错了）");
            }
            try (InputStream in = res.getInputStream()) {
                return new Loaded(parse(in), "explicit:" + benefitFile);
            } catch (IOException e) {
                throw new IllegalStateException("读商业化权益表失败：" + benefitFile, e);
            }
        }

        // 2) shared-config：内容线的权威表。
        Path p = configDir.resolve(FILE_NAME);
        if (Files.exists(p)) {
            try (InputStream in = Files.newInputStream(p)) {
                return new Loaded(parse(in), "shared-config");
            } catch (IOException e) {
                throw new IllegalStateException("读商业化权益表失败：" + p.toAbsolutePath(), e);
            }
        }

        // 3) jar 内 provisional 兜底（默认关：缺表 fail-fast，逼权威表落位）。
        if (!allowProvisional) {
            throw new IllegalStateException(
                    "shared-config 缺表：" + p.toAbsolutePath()
                            + "。jar 内 provisional 只是过期快照，生产/联调不许静默回退——"
                            + "补齐权威表；本地开发确要兜底，显式加 game.config.allow-provisional=true。");
        }
        try (InputStream in = getClass().getClassLoader().getResourceAsStream(CLASSPATH_FALLBACK)) {
            if (in == null) {
                log.warn("没有商业化领取权益表：shared-config/{} 与 jar 内 {} 都没有。"
                        + "三种领取权益将全部不可领（不报错：权益默认没配置）",
                        FILE_NAME, CLASSPATH_FALLBACK);
                return new Loaded(List.of(), "none");
            }
            return new Loaded(parse(in), "jar-provisional");
        } catch (IOException e) {
            throw new IllegalStateException("读 jar 内 provisional 权益表失败：" + CLASSPATH_FALLBACK, e);
        }
    }

    /** 解析并校验。校验不过就启动失败——写错的配置比没有配置更危险。 */
    private List<CommercialBenefitDef> parse(InputStream in) throws IOException {
        CommercialBenefitDef.Table table = json.readValue(in, CommercialBenefitDef.Table.class);
        List<CommercialBenefitDef> out = new ArrayList<>();
        for (CommercialBenefitDef row : table.rows()) {
            if (row.type() == null || !CommercialBenefitDef.TYPES.contains(row.type())) {
                throw new IllegalStateException(
                        "commercial-benefit.json 里有不认识的模板类型：" + row.type()
                                + "（支持 " + CommercialBenefitDef.TYPES + "）");
            }
            if (!CommercialBenefitDef.SCOPE_PLAYER.equals(row.scope())
                    && !CommercialBenefitDef.SCOPE_ACCOUNT.equals(row.scope())) {
                throw new IllegalStateException(
                        "commercial-benefit.json 的 " + row.type() + " 行判重主体不认识：" + row.scope()
                                + "（只能是 P 按角色 / A 按账号）");
            }
            out.add(row);
        }
        return List.copyOf(out);
    }
}
