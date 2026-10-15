package com.game.config;

import java.math.BigInteger;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 等级成长曲线（02 §2.5）。
 *
 * <p>测试里允许用 {@link Math#pow} 当参照：浮点只用来<b>核对</b>整数表算得对不对，
 * 不进任何会影响战斗的路径。
 */
class GrowthCurveTest {

    private static SharedConfig real() {
        String prop = System.getProperty("shared.config.dir");
        Path dir = Paths.get(prop != null ? prop : "../../shared-config").toAbsolutePath().normalize();
        return new ConfigLoader().load(dir);
    }

    @Test
    @DisplayName("1 级属性就是 role.base：配表时看到的数就是新卡上阵的数")
    void levelOneIsBase() {
        SharedConfig cfg = real();
        for (RoleDef r : cfg.roles().values()) {
            assertEquals(r.base(), cfg.statsAt(r, 1), "role " + r.id());
        }
    }

    @Test
    @DisplayName("整数幂表与 (lv−1)^1.35 一致（误差 ≤1/万），且向下取整")
    void powerTableMatchesReference() {
        GrowthCurve c = new GrowthCurve(50, 60, 50, 50, 15, 27, 20, 200);
        for (int lv = 1; lv <= 200; lv++) {
            double ref = GrowthCurve.SCALE * Math.pow(lv - 1, 1.35);
            long got = c.powAt(lv);
            assertTrue(got <= ref + 1e-6 && got > ref - 1.0001, "lv=" + lv + " got=" + got + " ref=" + ref);
        }
    }

    @Test
    @DisplayName("整数开方：floor 语义，边界值正确")
    void nthRootIsFloor() {
        assertEquals(BigInteger.valueOf(3), GrowthCurve.nthRoot(BigInteger.valueOf(27), 3));
        assertEquals(BigInteger.valueOf(2), GrowthCurve.nthRoot(BigInteger.valueOf(26), 3));
        assertEquals(BigInteger.ZERO, GrowthCurve.nthRoot(BigInteger.ZERO, 20));
        assertEquals(BigInteger.ONE, GrowthCurve.nthRoot(BigInteger.ONE, 20));
    }

    @Test
    @DisplayName("曲线前缓后陡：升 10 级的增益随等级变大（这正是换掉线性成长的理由）")
    void gainsAccelerate() {
        SharedConfig cfg = real();
        RoleDef r = cfg.requireRole(cfg.requireConstInt("player.initial_card_role_id"));
        long prevGain = 0;
        for (int lv = 1; lv + 10 <= 60; lv += 10) {
            long gain = cfg.statsAt(r, lv + 10).atk() - cfg.statsAt(r, lv).atk();
            assertTrue(gain > prevGain, "lv " + lv + "→" + (lv + 10) + " 攻击增益 " + gain + " 不大于上一段 " + prevGain);
            prevGain = gain;
        }
    }

    @Test
    @DisplayName("等级越界直接抛，不夹到边界")
    void outOfRangeLevelThrows() {
        SharedConfig cfg = real();
        RoleDef r = cfg.roles().values().iterator().next();
        assertThrows(IllegalArgumentException.class, () -> cfg.statsAt(r, 0));
        int max = cfg.requireConstInt("card.max_level");
        assertThrows(IllegalArgumentException.class, () -> cfg.statsAt(r, max + 1));
    }

    @Test
    @DisplayName("校验器：指数 < 1（前陡后平，与设计相反）与缺 k 都在启动时报错")
    void validatorRejectsBadCurve() {
        assertTrue(errorsWith("growth.exp_num", 15L).stream().anyMatch(m -> m.contains("growth.exp_num")),
                "指数 15/20 < 1 应被拦下");
        assertTrue(errorsWith("growth.k_atk", 0L).stream().anyMatch(m -> m.contains("growth.k_atk")),
                "k_atk = 0 应被拦下");
        assertTrue(errorsWith("growth.k_hp", null).stream().anyMatch(m -> m.contains("growth.k_hp")),
                "缺 growth.k_hp 应被拦下");
        assertTrue(errorsWith("growth.k_hp", 900_000_000_000L).stream().anyMatch(m -> m.contains("溢出")),
                "满级溢出应被拦下");
    }

    /** 真实配置只改一个常量（value 为 null 表示删掉它）后的校验错误。 */
    private static List<String> errorsWith(String key, Long value) {
        SharedConfig real = real();
        Map<String, ConstDef> consts = new LinkedHashMap<>(real.consts());
        ConstDef old = consts.get(key);
        if (value == null) {
            consts.remove(key);
        } else {
            consts.put(key, new ConstDef(key, value, old.type(), old.desc()));
        }
        return new ConfigValidator().validate(new SharedConfig(real.version(), real.persons(), real.roles(),
                real.skills(), real.buffs(), real.terms(), consts, real.camps(),
                real.chapters(), real.stages(), real.drops()), null);
    }
}
