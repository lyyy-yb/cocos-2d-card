package com.game.tools;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.game.config.ConfigLoader;
import com.game.config.SharedConfig;
import com.game.sim.BattleEngine;
import com.game.sim.BattleResult;
import com.game.sim.Checksum;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 兼容模式的 checksum 基线（1a-server-battle M1 硬验收）。
 *
 * <p><b>这条测试守的是什么</b>：战斗内核 v2 加了一堆新能力（10 种效果、15 种触发、
 * 12 种 state、护盾、能量、天平……）。这些能力全部是**开关打开才生效**的，
 * 开关关闭时必须与 v1 <b>逐位相同</b>。
 *
 * <p>「逐位相同」怎么验？靠 checksum——它是事件流的哈希，
 * 事件流变了（多一条事件、少一个字段、顺序动了）checksum 立刻变。
 * 所以这里把 18 场真实战斗的 checksum <b>硬编码</b>下来：
 *
 * <ul>
 *   <li>任何一个字节的偏移 → 这个测试立刻红，并指出是哪一场；</li>
 *   <li>比「重新生成 fixtures 再和仓库里的文件比」更强：
 *       后者会被「顺手把 fixtures 也重新生成了」一起改掉，
 *       于是基线跟着漂移，谁都发现不了。</li>
 * </ul>
 *
 * <p><b>基线怎么来的</b>：v1 引擎（commit d8fd31e，0a-gateway）跑出来的，
 * 落盘在 {@code doc/fixtures/battle-report-v1.json}。
 * 这 18 场覆盖：纯普攻胜负、回合上限、AOE 多目标、治疗、驱散、
 * 开战 / 回合开始 / 受击 / 血量阈值 / 友军阵亡 五类被动、免死、
 * 最低血目标、一路贯穿、条件加伤、随机目标。
 */
class CompatChecksumBaselineTest {

    /** battleId → v1 基线 checksum（十六进制字符串）。 */
    private static final Map<String, String> BASELINE = new LinkedHashMap<>();

    static {
        put("FX_01_WIN_BASIC", "9cbd236bbeaf3cfb");
        put("FX_02_LOSE_BASIC", "7c0d30665e8de99c");
        put("FX_03_ROUND_LIMIT", "e4be3f59ac9b8320");
        put("FX_04_FRONT_RANK_BUFF", "72bc19277c8c349e");
        put("FX_05_AOE_DEBUFF", "6eba2fb651d725dd");
        put("FX_06_HEAL_DISPEL", "e397e9cd93236db9");
        put("FX_07_ALLY_AOE_HEAL", "5f71d8dfac145420");
        put("FX_08_BATTLE_START", "d9a578c76c5964e1");
        put("FX_09_ROUND_START", "80b258eb99d56337");
        put("FX_10_ON_HIT", "5848142d2bcfb97f");
        put("FX_11_HP_BELOW", "d01b9d896173b375");
        put("FX_12_ALLY_DEAD", "50ce6ac69ddbc142");
        put("FX_13_DEATH_GUARD", "80ce9c7483d6b720");
        put("FX_14_LOWEST_HP_TARGET", "435833132507cb59");
        put("FX_15_LANE_TARGET", "d7abe5a2d5a2c394");
        put("FX_16_COND_COEF_BONUS", "3133b5e5c3ef87b2");
        put("FX_17_ALLY_LOWEST_HEAL", "25a17d2424df9abd");
        put("FX_18_RANDOM_TARGET", "2bfac7ca10eda504");
    }

    private static void put(String id, String checksum) {
        BASELINE.put(id, checksum);
    }

    @Test
    @DisplayName("兼容模式（input.mode == null）下，18 场战斗的 checksum 与 v1 基线逐位相同")
    void compatModeMatchesV1Baseline() {
        SharedConfig cfg = new ConfigLoader().load(Path.of("../../shared-config"));
        java.util.List<BattleFixtureMain.Scenario> scenarios = BattleFixtureMain.scenarios(cfg);
        assertEquals(BASELINE.size(), scenarios.size(),
                "场景数与基线不一致：新加场景要同时在这里登记一条基线");

        for (BattleFixtureMain.Scenario s : scenarios) {
            assertTrue(s.input.mode == null,
                    s.id + " 必须是兼容模式（mode == null）才能对 v1 基线");
            BattleResult result = BattleEngine.simulate(
                    s.input, new com.game.config.BattleSpecAssembler(cfg).battleTuning());
            String actual = Checksum.hex(result.checksum);
            String expected = BASELINE.get(s.id);
            assertEquals(expected, actual,
                    s.id + " 的 checksum 与 v1 基线不一致：兼容模式必须与 v1 逐位相同。"
                            + "要么是新能力在开关关闭时也生效了（不该），"
                            + "要么是结算顺序被动了（更不该）。");
        }
    }
}
