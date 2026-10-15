package com.game.biz;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link BattleSnapshotService} 集成测试。
 *
 * <p>阵营加成的核心风险只有两个，都在这里覆盖：
 * <ul>
 *   <li>加成<b>真的</b>折算进了属性——没折算等于功能没做，而代码里看不出来；</li>
 *   <li>每个单位<b>只算一个</b>阵营人头——一张卡同时算两个阵营，凑阵营就变成纯数学游戏。</li>
 * </ul>
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class BattleSnapshotServiceIntegrationTest {

    @Autowired
    private BattleSnapshotService snapshot;

    private static BattleSnapshotService.RawUnit unit(int slot, String camp) {
        return new BattleSnapshotService.RawUnit(
                slot, 10000 + slot,
                10000L, 1000L, 500L, 500L, 100L,
                500L, 5000L, "PHYSICAL", camp);
    }

    @Test
    @DisplayName("凑同阵营人数越多，每个单位的攻击越高（凑阵营 → 战力上涨可见）")
    void moreSameCampMeansStrongerUnits() {
        BattleSnapshotService.UnitSnapshot one = snapshot.build(List.of(unit(0, "SHU"))).get(0);
        BattleSnapshotService.UnitSnapshot two = snapshot.build(
                List.of(unit(0, "SHU"), unit(1, "SHU"))).get(0);
        BattleSnapshotService.UnitSnapshot three = snapshot.build(
                List.of(unit(0, "SHU"), unit(1, "SHU"), unit(2, "SHU"))).get(0);

        assertTrue(two.atk() > one.atk(),
                "2 人上阵的蜀将应比 1 人更强：one=" + one.atk() + " two=" + two.atk());
        assertTrue(three.atk() > two.atk(),
                "3 人应比 2 人更强：two=" + two.atk() + " three=" + three.atk());
        assertEquals(1, one.sameCampCount());
        assertEquals(3, three.sameCampCount());
    }

    @Test
    @DisplayName("不同阵营各算各的：混合阵容不会互相加成")
    void mixedCampDoesNotStack() {
        List<BattleSnapshotService.UnitSnapshot> built = snapshot.build(
                List.of(unit(0, "SHU"), unit(1, "WEI")));

        for (BattleSnapshotService.UnitSnapshot u : built) {
            assertEquals(1, u.sameCampCount(),
                    "每个阵营只有 1 人，各自都不该有加成：card=" + u.cardId());
            assertEquals(1000L, u.atk(), "1 人上阵不应有攻击加成");
            assertEquals(10000L, u.maxHp(), "1 人上阵不应有生命加成");
        }
    }

    @Test
    @DisplayName("同一个人不会被算成两个阵营")
    void oneUnitOneCampOnly() {
        Map<String, Integer> counts = snapshot.countByCamp(
                List.of(unit(0, "SHU"), unit(1, "SHU"), unit(2, "WEI")));

        assertEquals(2, counts.get("SHU"));
        assertEquals(1, counts.get("WEI"));
        assertEquals(2, counts.size(), "只应统计两个阵营，不该凭空多出人头");
    }

    @Test
    @DisplayName("ANY / 未知阵营直接拒绝——它必须先换成玩家实际选的阵营")
    void anyCampIsRejected() {
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> snapshot.build(List.of(unit(0, "ANY"))));
        assertTrue(e.getMessage().contains("ANY"),
                "报错要说清 ANY 需要先落成真实阵营，实际: " + e.getMessage());

        assertThrows(IllegalArgumentException.class,
                () -> snapshot.build(List.of(unit(0, "GELTIN"))));
    }

    @Test
    @DisplayName("加成只作用于 hp / atk，不该顺带改防御与速度")
    void bonusOnlyTouchesHpAndAtk() {
        BattleSnapshotService.RawUnit raw = unit(0, "SHU");
        BattleSnapshotService.UnitSnapshot out = snapshot.build(
                List.of(raw, unit(1, "SHU"))).get(0);

        assertNotEquals(raw.atk(), out.atk(), "攻击应被加成提高");
        assertTrue(out.maxHp() > raw.maxHp(), "生命应被加成提高");
        assertEquals(raw.pdef(), out.pdef(), "物防不受阵营加成影响");
        assertEquals(raw.mdef(), out.mdef(), "法防不受阵营加成影响");
        assertEquals(raw.spd(), out.spd(), "速度不受阵营加成影响");
    }

    @Test
    @DisplayName("快照带上阵营档位，复盘时能说清「这一刀为什么是这个数」")
    void snapshotCarriesProvenance() {
        BattleSnapshotService.UnitSnapshot out = snapshot.build(
                List.of(unit(0, "SHU"), unit(1, "SHU"), unit(2, "SHU"))).get(0);

        assertEquals("SHU", out.camp());
        assertEquals(3, out.sameCampCount());
        assertEquals(3, out.bonusTier(), "应记录命中的档位起始人数");
    }

    @Test
    @DisplayName("单人上阵没有档位记录（加成 0，不假装命中了某一档）")
    void noBonusMeansNoTier() {
        BattleSnapshotService.UnitSnapshot out = snapshot.build(List.of(unit(0, "SHU"))).get(0);
        assertEquals(0, out.bonusTier(), "没加成时档位应为 0");
    }

    @Test
    @DisplayName("战力预览与实际折算用同一套加成，不会出现两套算法")
    void previewMatchesActual() {
        // 10001 是关羽（SHU），1 级基础 atk = 2400；2 人蜀将档 atkPct = 500（5%）
        // 2400 × 1.05 = 2520（定点数：2400 × 10500 / 10000）
        long preview = snapshot.previewAtk(10001, 1, "SHU", 2);
        // 构造一张同为 2400 攻击的 10001，2 人蜀将阵容，第一个单位就是它
        BattleSnapshotService.RawUnit chu = new BattleSnapshotService.RawUnit(
                0, 10001, 10000L, 2400L, 500L, 500L, 100L,
                500L, 5000L, "PHYSICAL", "SHU");
        BattleSnapshotService.UnitSnapshot real = snapshot.build(
                List.of(chu, unit(1, "SHU"))).get(0);

        assertEquals(2520L, preview, "2 人蜀将时关羽 1 级攻击应为 2400 × 1.05");
        assertEquals(2520L, real.atk(), "快照折算结果应与预览一致");
        assertEquals(preview, real.atk(),
                "预览与实际折算若不等，就说明存在两套加成算法——这是最隐蔽的一类数值 bug");
    }
}