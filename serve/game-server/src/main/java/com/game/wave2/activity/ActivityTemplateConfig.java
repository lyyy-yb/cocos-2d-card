package com.game.wave2.activity;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * 活动 3 模板的参数表读取器（内容线权威表 {@code shared-config/activity-template.json}）。
 *
 * <p><b>表里有什么</b>：签到 / 累充 / 兑换 三个模板的参数（天数、档位、补签价、位图槽位…）。
 * 这张表<b>不是</b>活动实例表——它回答「这类活动长什么样」，
 * 真正「开不开、开多久」由 {@code activity_registry} 的实例行回答。
 *
 * <p><b>读取顺序</b>：{@code <game.config-dir>/activity-template.json} 优先，
 * classpath {@code wave3/activity-template.json} 兜底。
 * <b>两个都读不到就是空表 + warn 日志，不抛异常</b>——
 * 三类模板默认 {@code enabled=0}，没有参数表是合法状态（活动没开而已，不该让服务起不来）。
 * 反过来，表在但<b>某一行坏了</b>（时间窗读不出来 / start ≥ end）时，
 * 跳过<b>那一行</b>并打 warn：别的模板行不该被一行脏数据连累。
 *
 * <p><b>为什么时间窗要归一到 Asia/Shanghai</b>：表里的窗口写的是带时区的 ISO-8601
 * （{@code 2026-12-01T00:00:00+08:00}），而 {@code activity_registry.start_at} 是
 * 不带时区的 DATETIME。归一时用「同一时刻转到运营时区再取墙上时间」，
 * 这样表里写 +08:00 就等价于运营时区的 00:00，写 +00:00 则等价于运营时区的 08:00——
 * 直接截字符串会把非 +08:00 的配置读错一天。
 */
@Profile("!local")
@Component
public class ActivityTemplateConfig {

    private static final Logger log = LoggerFactory.getLogger(ActivityTemplateConfig.class);

    /** 内容线的权威表文件名（放在 {@code game.config-dir} 目录下）。 */
    public static final String FILE_NAME = "activity-template.json";

    /** jar 内兜底路径。**当前不存在**：本表没有 provisional 副本，留着只是兜底约定。 */
    public static final String CLASSPATH_FALLBACK = "wave3/activity-template.json";

    /** 运营时区：活动窗口与「今天」都按它算。 */
    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    /** 本包能落地的三种模板（七日的权威表是 seven-day.json，不在本表）。 */
    public static final List<String> SUPPORTED_TYPES = List.of(
            ActivityRegistry.TYPE_SIGNIN, ActivityRegistry.TYPE_ACCUMULATE, ActivityRegistry.TYPE_EXCHANGE);

    private static final TypeReference<Map<String, Object>> MAP_TYPE = new TypeReference<>() {
    };

    /** 模板表的一行。 */
    public record Row(String type, int configId, int nameTerm, int descTerm, boolean enabled,
                      String activityId, LocalDateTime startAt, LocalDateTime endAt,
                      Map<String, Object> params, String paramsJson) {
    }

    /** 全部行（按表内顺序）。 */
    private final List<Row> rows;

    /** 按 type 索引（一行一个 type）。 */
    private final Map<String, Row> byType;

    /** JSON 工具：params 要能读成 Map<String,Object>，所以整个表都用 Jackson 走一遍。 */
    private final ObjectMapper json;
    /** false = 权威表缺文件直接失败（默认）；true = 允许回退 jar 内 provisional（仅本地开发）。 */
    private final boolean allowProvisional;

    public ActivityTemplateConfig(@Value("${game.config-dir:../shared-config}") String configDir,
                                  @Value("${game.config.allow-provisional:false}") boolean allowProvisional,
                                  ObjectMapper json) {
        this.json = json;
        this.allowProvisional = allowProvisional;
        List<Row> loaded = load(configDir, json);
        this.rows = List.copyOf(loaded);
        Map<String, Row> map = new LinkedHashMap<>();
        for (Row r : loaded) {
            map.put(r.type(), r);
        }
        this.byType = Collections.unmodifiableMap(map);
    }

    /** 模板表全部行。 */
    public List<Row> rows() {
        return rows;
    }

    /** 按类型取一行。 */
    public Optional<Row> byType(String type) {
        return Optional.ofNullable(byType.get(type));
    }

    /** 某类型的 params（没有则空表）。 */
    public Map<String, Object> paramsOf(String type) {
        Row r = byType.get(type);
        return r == null ? Map.of() : r.params();
    }

    /** 某类型的 params 的原始 JSON 文本（写进 activity_registry.params_json）。 */
    public String paramsJsonOf(String type) {
        Row r = byType.get(type);
        return r == null ? null : r.paramsJson();
    }

    // ---------------------------------------------------------------- 读取

    private List<Row> load(String configDir, ObjectMapper json) {
        Path p = Path.of(configDir).resolve(FILE_NAME);
        if (Files.exists(p)) {
            return parseFile(p, json);
        }
        // jar 内兜底（默认关：缺表 fail-fast，逼权威表落位）。
        if (!allowProvisional) {
            throw new IllegalStateException(
                    "shared-config 缺表：" + p.toAbsolutePath()
                            + "。jar 内 provisional 只是过期快照，生产/联调不许静默回退——"
                            + "补齐权威表；本地开发确要兜底，显式加 game.config.allow-provisional=true。");
        }
        try (InputStream in = ActivityTemplateConfig.class.getClassLoader()
                .getResourceAsStream(CLASSPATH_FALLBACK)) {
            if (in == null) {
                log.warn("活动模板表没找到（{} 与 classpath:{} 都不存在）：三类模板按「未启用」处理",
                        p.toAbsolutePath(), CLASSPATH_FALLBACK);
                return List.of();
            }
            log.warn("活动模板表从 classpath:{} 读到（{} 不存在）", CLASSPATH_FALLBACK, p.toAbsolutePath());
            return parseTree(json.readTree(in), "classpath:" + CLASSPATH_FALLBACK);
        } catch (Exception e) {
            throw new IllegalStateException("读活动模板表失败：" + CLASSPATH_FALLBACK, e);
        }
    }

    private List<Row> parseFile(Path p, ObjectMapper json) {
        try {
            return parseTree(json.readTree(p.toFile()), p.toAbsolutePath().toString());
        } catch (Exception e) {
            // 表在但读不动 = 部署事故（表被改坏了），必须让服务起不来，而不是带着半张表开服
            throw new IllegalStateException("读活动模板表失败：" + p.toAbsolutePath(), e);
        }
    }

    private List<Row> parseTree(JsonNode root, String source) {
        if (root == null || !root.isObject()) {
            log.warn("活动模板表 {} 不是一个 JSON 对象，按空表处理", source);
            return List.of();
        }
        JsonNode rowsNode = root.path("rows");
        if (!rowsNode.isArray()) {
            log.warn("活动模板表 {} 里没有 rows 数组，按空表处理", source);
            return List.of();
        }
        List<Row> out = new ArrayList<>();
        for (JsonNode node : rowsNode) {
            try {
                Row r = parseRow(node);
                if (r != null) {
                    out.add(r);
                }
            } catch (RuntimeException e) {
                // 一行坏了只跳过这一行：不能因为一行脏数据让另外两个模板也上不了线
                log.warn("活动模板表 {} 里有一行没读出来，已跳过：{}", source, e.getMessage());
            }
        }
        return out;
    }

    private Row parseRow(JsonNode n) {
        String type = text(n, "type");
        if (type == null || type.isBlank()) {
            log.warn("活动模板表里有一行没有 type，已跳过");
            return null;
        }
        if (!SUPPORTED_TYPES.contains(type)) {
            // 七日的权威表是 seven-day.json；这里出现 SEVEN_DAY 就是两份真相，宁可跳过也不能两条都生效
            log.warn("活动模板表里出现了本包不落地的模板类型 {}，已跳过（七日的权威表是 seven-day.json）", type);
            return null;
        }
        String activityId = text(n, "activityId");
        if (activityId == null || activityId.isBlank()) {
            log.warn("活动模板 {} 缺 activityId，已跳过该行", type);
            return null;
        }
        JsonNode window = n.path("window");
        LocalDateTime start = parseTime(text(window, "start"));
        LocalDateTime end = parseTime(text(window, "end"));
        if (start == null || end == null) {
            log.warn("活动模板 {} 的时间窗读不出来（start={} end={}），已跳过该行",
                    type, text(window, "start"), text(window, "end"));
            return null;
        }
        if (!end.isAfter(start)) {
            log.warn("活动模板 {} 的时间窗不对（start={} end={}），已跳过该行", type, start, end);
            return null;
        }
        JsonNode paramsNode = n.path("params");
        Map<String, Object> params = paramsNode.isObject()
                ? json.convertValue(paramsNode, MAP_TYPE) : Map.of();
        String paramsJson = paramsNode.isObject() ? paramsNode.toString() : null;
        return new Row(type, intOf(n, "configId"), intOf(n, "nameTerm"), intOf(n, "descTerm"),
                intOf(n, "enabled") == 1, activityId, start, end, params, paramsJson);
    }

    /** ISO-8601 时间 → 运营时区的墙上时间。读不出来返回 null（由调用方决定跳过还是报错）。 */
    private static LocalDateTime parseTime(String s) {
        if (s == null || s.isBlank()) {
            return null;
        }
        String v = s.trim();
        try {
            return OffsetDateTime.parse(v).atZoneSameInstant(ZONE).toLocalDateTime();
        } catch (DateTimeParseException ignored) {
            try {
                // 没带时区就按运营时区理解
                return LocalDateTime.parse(v);
            } catch (DateTimeParseException e) {
                return null;
            }
        }
    }

    private static String text(JsonNode n, String field) {
        JsonNode v = n.path(field);
        return v.isMissingNode() || v.isNull() ? null : v.asText();
    }

    private static int intOf(JsonNode n, String field) {
        JsonNode v = n.path(field);
        return v.isNumber() ? v.asInt() : 0;
    }
}
