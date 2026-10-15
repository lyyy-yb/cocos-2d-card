package com.game.sim;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 一条战报事件。
 *
 * <p>字段用 {@link LinkedHashMap} 而不是类字段：一是事件类型多字段差异大，
 * 二是 checksum 需要一个**插入顺序稳定**的规范化序列化。同一类型的事件永远用同一套
 * 写入顺序，插入顺序即稳定，checksum 才有意义。
 *
 * <p>禁止在事件里塞对象引用或浮点数。字段值只能是 {@link String}、{@link Long}、
 * {@link Integer}、{@link Boolean}。
 */
public final class BattleEvent {

    private final long t;
    private final BattleEventType type;
    private final Map<String, Object> fields = new LinkedHashMap<>();

    public BattleEvent(long t, BattleEventType type) {
        this.t = t;
        this.type = type;
    }

    public BattleEvent put(String key, Object value) {
        fields.put(key, value);
        return this;
    }

    public long t() {
        return t;
    }

    public BattleEventType type() {
        return type;
    }

    public Map<String, Object> fields() {
        return Collections.unmodifiableMap(fields);
    }

    /**
     * 规范化字符串：只与事件内容有关，与实现细节无关。
     * checksum 就是对它算的，所以这个方法的输出必须跨版本稳定（改动它等于改动战斗结果基线）。
     */
    public String canonical() {
        StringBuilder sb = new StringBuilder(64);
        sb.append(t).append('|').append(type.name());
        for (Map.Entry<String, Object> e : fields.entrySet()) {
            sb.append('|').append(e.getKey()).append('=').append(e.getValue());
        }
        return sb.toString();
    }

    @Override
    public String toString() {
        return canonical();
    }
}