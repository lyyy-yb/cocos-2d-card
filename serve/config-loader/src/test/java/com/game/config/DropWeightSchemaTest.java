package com.game.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 掉落权重 schema 的解析与校验（第 1 期：只解析 + 校验；抽取器 {@code DropRoller} 是第 2 期）。
 *
 * <p>schema 见 {@code doc/contracts/wave3b-drop-weight-schema.md}。这一期要钉死的三件事：
 * <ol>
 *   <li><b>老行零改动</b>：现有 254 行 drop 解析结果与今天逐字节一致（{@code groups} 归一成空列表）；</li>
 *   <li><b>缺字段不炸</b>：Jackson 对「字段缺失」的集合给 {@code null}，必须归一，否则调用方一 isEmpty 就 NPE；</li>
 *   <li><b>错配置当场拦</b>：概率是公示项，公示与实际不符要在启动期炸，不能带着错配置跑一整个版本。</li>
 * </ol>
 */
class DropWeightSchemaTest {

    private static Path configDir() {
        String prop = System.getProperty("shared.config.dir");
        return Paths.get(prop != null ? prop : "../../shared-config").toAbsolutePath().normalize();
    }

    private static SharedConfig load() {
        return new ConfigLoader().load(configDir());
    }

    /** 只挑出掉落本身的错误：stage 引用了不存在的 drop 也会带 "drop id=" 字样，不能混进来。 */
    private static List<String> dropErrors(DropDef... drops) {
        SharedConfig real = load();
        Map<Integer, DropDef> map = new LinkedHashMap<>();
        for (DropDef d : drops) {
            map.put(d.id(), d);
        }
        SharedConfig c = new SharedConfig(real.version(), real.persons(),
                real.roles(), real.skills(), real.buffs(), real.terms(),
                real.consts(), real.camps(), real.chapters(), real.stages(), map);
        List<String> out = new ArrayList<>();
        for (String m : new ConfigValidator().validate(c, real.version())) {
            if (m.startsWith("drop id=")) {
                out.add(m);
            }
        }
        return out;
    }

    @Test
    @DisplayName("老行零改动：仓库里的 254 行 drop 解析后 groups 都是空列表（不是 null）")
    void oldRowsParseToEmptyGroups() {
        SharedConfig cfg = load();
        assertFalse(cfg.drops().isEmpty(), "掉落表不能是空的");
        for (DropDef d : cfg.drops().values()) {
            assertNotNull(d.groups(), "drop id=" + d.id() + " 的 groups 不能是 null");
            assertTrue(d.groups().isEmpty(),
                    "drop id=" + d.id() + " 现在还没有权重组，groups 应当为空");
            assertNotNull(d.items(), "drop id=" + d.id() + " 的 items 不能是 null");
        }
    }

    @Test
    @DisplayName("含权重的行能解析；缺 items / groups 的行被归一成空列表而不是 null")
    void weightedRowParsesAndNormalizes() throws Exception {
        JsonMapper mapper = JsonMapper.builder().build();

        String fullJson = """
                {"id":9901,"items":[{"key":"coin","count":100}],
                 "groups":[{"name":"A","entries":[
                 {"key":"silver","count":0,"odds":7000,"min":100,"max":300},
                 {"key":"diamond","count":0,"odds":2000,"min":1,"max":1}]}]}
                """;
        DropDef full = mapper.readValue(fullJson, DropDef.class);
        assertEquals(9901, full.id());
        assertEquals(1, full.items().size());
        assertEquals(1, full.groups().size());
        DropDef.Group g = full.groups().get(0);
        assertEquals("A", g.name());
        assertEquals(2, g.entries().size());
        DropDef.Item e0 = g.entries().get(0);
        assertEquals("silver", e0.key());
        assertEquals(7000, e0.odds());
        assertEquals(100, e0.min());
        assertEquals(300, e0.max());
        assertTrue(e0.weighted(), "odds>0 的条目是概率项");
        assertFalse(full.items().get(0).weighted(), "固定掉落不是概率项");

        String noGroupsJson = """
                {"id":9902,"items":[{"key":"coin","count":1}]}
                """;
        DropDef noGroups = mapper.readValue(noGroupsJson, DropDef.class);
        assertNotNull(noGroups.groups(), "缺 groups 的老行必须归一成空列表，不能是 null");
        assertTrue(noGroups.groups().isEmpty());

        String emptyJson = """
                {"id":9903}
                """;
        DropDef empty = mapper.readValue(emptyJson, DropDef.class);
        assertNotNull(empty.items(), "缺 items 的行必须归一成空列表");
        assertNotNull(empty.groups());
    }

    @Test
    @DisplayName("合法的概率掉落（items 空 + groups 非空）不报错")
    void legalWeightedDropPasses() {
        DropDef ok = new DropDef(9001, List.of(), List.of(
                new DropDef.Group("A", List.of(
                        new DropDef.Item("silver", 0, 7000, 100, 300),
                        new DropDef.Item("diamond", 0, 2000, 1, 1)))));
        List<String> errors = dropErrors(ok);
        assertTrue(errors.isEmpty(), "合法配置不该报错，实际：" + errors);
    }

    @Test
    @DisplayName("权重组的每种错配都被拦下（概率公示与实际发奖必须一致）")
    void illegalGroupsAreRejected() {
        List<DropDef> bad = List.of(
                // items 与 groups 同时为空
                new DropDef(9001, List.of(), List.of()),
                // 组名为空
                new DropDef(9002, List.of(), List.of(
                        new DropDef.Group("", List.of(new DropDef.Item("silver", 10, 10000, 0, 0))))),
                // 组名重复
                new DropDef(9003, List.of(), List.of(
                        new DropDef.Group("A", List.of(new DropDef.Item("silver", 10, 5000, 0, 0))),
                        new DropDef.Group("A", List.of(new DropDef.Item("silver", 10, 5000, 0, 0))))),
                // 空组
                new DropDef(9004, List.of(), List.of(new DropDef.Group("A", List.of()))),
                // odds 没填
                new DropDef(9005, List.of(), List.of(
                        new DropDef.Group("A", List.of(new DropDef.Item("silver", 10, 0, 0, 0))))),
                // odds 之和超过 10000
                new DropDef(9006, List.of(), List.of(
                        new DropDef.Group("A", List.of(
                                new DropDef.Item("silver", 10, 7000, 0, 0),
                                new DropDef.Item("diamond", 10, 7000, 0, 0))))),
                // odds 之和为 0（这组永远不中）
                new DropDef(9007, List.of(), List.of(
                        new DropDef.Group("A", List.of(new DropDef.Item("silver", 10, 0, 0, 0))))),
                // min 大于 max
                new DropDef(9008, List.of(), List.of(
                        new DropDef.Group("A", List.of(new DropDef.Item("silver", 0, 10000, 300, 100))))),
                // min>0 而 max=0（静默变成固定数）
                new DropDef(9009, List.of(), List.of(
                        new DropDef.Group("A", List.of(new DropDef.Item("silver", 0, 10000, 100, 0))))),
                // 没有数量
                new DropDef(9010, List.of(), List.of(
                        new DropDef.Group("A", List.of(new DropDef.Item("silver", 0, 10000, 0, 0))))),
                // key 没在注册表
                new DropDef(9011, List.of(), List.of(
                        new DropDef.Group("A", List.of(new DropDef.Item("magic_sword", 1, 10000, 0, 0))))),
                // count 为负
                new DropDef(9012, List.of(), List.of(
                        new DropDef.Group("A", List.of(new DropDef.Item("silver", -1, 10000, 0, 0)))))
        );
        List<String> all = new ArrayList<>();
        for (DropDef d : bad) {
            all.addAll(dropErrors(d));
        }
        String joined = String.join(" | ", all);
        assertTrue(all.size() >= 12, "12 个坏配置至少要报 12 条错，实际 " + all.size() + " 条：" + joined);
        assertTrue(joined.contains("不能同时为空"), joined);
        assertTrue(joined.contains("name 不能为空"), joined);
        assertTrue(joined.contains("name 重复"), joined);
        assertTrue(joined.contains("entries 不能为空"), joined);
        assertTrue(joined.contains("必须配 odds"), joined);
        assertTrue(joined.contains("超过 10000"), joined);
        assertTrue(joined.contains("永远不可能命中"), joined);
        assertTrue(joined.contains("区间反了"), joined);
        assertTrue(joined.contains("但 max=0"), joined);
        assertTrue(joined.contains("没有数量"), joined);
        assertTrue(joined.contains("没有在道具注册表"), joined);
        assertTrue(joined.contains("count 不能为负"), joined);
    }
}