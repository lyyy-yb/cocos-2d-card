package com.game.biz;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.game.config.ConfigLoader;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 「同一人物不能两个版本同时上阵」这条规则的<b>纯逻辑</b>测试。
 *
 * <p>为什么单独拿一个测试类，而不是往 {@code FormationServiceIntegrationTest} 里加一条：
 * 那边的场景只能造出「两张同 roleId 的卡」。而按 roleId 判和按 personId 判
 * <b>两种实现都会拒掉它</b>——这种测试无论代码怎么写都绿，证明不了任何东西。
 *
 * <p>真要证明判的是 personId，就得有一个 person 挂着两个 roleId 的配置，
 * 而仓库里的 role.json 目前 10 人 10 卡、每人一版，没有这种场景。
 * 所以这里用 {@link SharedConfig#forTest} 在内存里拼一个出来。
 *
 * <p>不依赖 Spring 与数据库：这条规则是纯函数，测它只需要一张卡 uid → roleId 的表。
 */
class FormationPersonRuleTest {

    private static Path configDir() {
        return Paths.get("../../shared-config").toAbsolutePath().normalize();
    }

    /** 拿真实配置，并把关羽扩成 BASE + GOD 两个版本。 */
    private static SharedConfig configWithGodGuanYu() {
        SharedConfig real = new ConfigLoader().load(configDir());
        RoleDef base = real.requireRole(10001);   // 关羽 BASE，personId=501

        // 神·关羽：独立 roleId、独立阵营与历史标注，但人物仍是关羽（501）。
        RoleDef god = new RoleDef(
                10111, base.personId(), RoleDef.V_GOD,
                RoleDef.NO_TERM, RoleDef.NO_TERM,
                "HERO", base.rarity(), "GOD", base.profession(), "虚构",
                base.base(), base.growth(), base.skills(),
                0, null, base.rarityColor(), base.art());

        Map<Integer, RoleDef> roles = new LinkedHashMap<>(real.roles());
        roles.put(god.id(), god);
        return SharedConfig.forTest(real.configVersion(), real.persons(), roles,
                real.skills(), real.buffs(), real.camps());
    }

    private static Map<Long, Integer> cards(long... pairs) {
        Map<Long, Integer> m = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            m.put(pairs[i], (int) pairs[i + 1]);
        }
        return m;
    }

    @Test
    @DisplayName("同一人物的两个版本不能同时上阵（判定按 personId，不是 roleId）")
    void samePersonDifferentVersionIsRejected() {
        SharedConfig cfg = configWithGodGuanYu();

        // 蜀关羽(10001) + 神关羽(10111)：两个不同 roleId，同一个 personId=501
        Map<Long, Integer> formation = cards(1001L, 10001, 1002L, 10111);

        // 前置条件：这个场景只有按 personId 判才会被拒
        assertNotEquals(formation.get(1001L), formation.get(1002L),
                "前置条件：两张卡必须是不同 roleId，否则这条测的就不是 personId 语义");
        assertEquals(cfg.requireRole(10001).personId(), cfg.requireRole(10111).personId(),
                "前置条件：两张卡必须指向同一个人物");

        Integer dup = FormationService.findDuplicatePerson(formation, -1L, cfg);

        assertEquals(501, dup,
                "同一个人物的两个版本同时上阵却没被拒——说明判定还在按 roleId，"
                        + "一人多卡上线后玩家就能同时上同一人物的所有版本");
    }

    @Test
    @DisplayName("不同人物同职业可以同时上阵（别把规则写过头）")
    void differentPersonsAreAllowed() {
        SharedConfig cfg = configWithGodGuanYu();

        // 关羽(10001) + 张飞(10002)：不同人物，应当放行
        Integer dup = FormationService.findDuplicatePerson(
                cards(1001L, 10001, 1002L, 10002), -1L, cfg);

        assertNull(dup, "不同人物被误判成同一人，实际 personId=" + dup);
    }

    @Test
    @DisplayName("君主链接的那张卡不受这条约束（链接与独立上阵是两回事）")
    void linkedCardIsExempt() {
        SharedConfig cfg = configWithGodGuanYu();

        // 1001 是君主链接的卡，和 1002 同人物但应当放行
        Integer dup = FormationService.findDuplicatePerson(
                cards(1001L, 10001, 1002L, 10111), 1001L, cfg);

        assertNull(dup,
                "君主链接的卡被当成普通上阵卡拦了——它已经通过链接把等级和职业"
                        + "借给君主了（doc/02 明确豁免），实际 personId=" + dup);
    }

    @Test
    @DisplayName("报错信息里是人名而不是 roleId（运维看日志要能直接认出是谁）")
    void errorNamesThePerson() {
        // 这里用**真实**配置而不是 forTest 拼的：人名要靠 person→term 查，
        // 而 forTest 给的是空词条表，拿它测只会得到 "person 501" 这个兜底串。
        SharedConfig real = new ConfigLoader().load(configDir());

        String name = FormationService.personName(real, 501);

        assertEquals("关羽", name, "人物名取错了，实际: " + name);
        assertTrue(name.indexOf(' ') < 0,
                "人物名回落到 " + name + " 了，说明 person→term 这条链没走通");
    }

    @Test
    @DisplayName("roleId 查不到配置就抛，不兜底成 roleId 本身")
    void unknownRoleIdThrowsInsteadOfFallingBack() {
        SharedConfig cfg = configWithGodGuanYu();

        // 兜底成 roleId 当人物，会让这条约束悄悄变回拆表前那个"碰巧对"的样子
        com.game.config.ConfigValidationException e =
                org.junit.jupiter.api.Assertions.assertThrows(
                        com.game.config.ConfigValidationException.class,
                        () -> FormationService.personIdOfRole(cfg, 999999));
        assertTrue(e.getMessage().contains("999999"),
                "报错要说清缺的是哪个 roleId，实际: " + e.getMessage());
    }
}
