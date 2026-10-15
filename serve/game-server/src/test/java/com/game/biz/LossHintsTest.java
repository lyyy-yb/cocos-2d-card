package com.game.biz;

import com.game.sim.UnitDef;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** 失败归因规则（{@link BattleService#lossHints}），纯函数，不连库。 */
class LossHintsTest {

    private static UnitDef unit(int slot, long pdef, long mdef, String dmg) {
        return UnitDef.builder().side(1).slot(slot).cardId(1).maxHp(1000).atk(100)
                .pdef(pdef).mdef(mdef).spd(100).crit(0).atkCoef(10000).damageType(dmg).build();
    }

    private static final String P = UnitDef.Builder.DamageType.PHYSICAL;
    private static final String M = UnitDef.Builder.DamageType.MAGIC;

    @Test
    @DisplayName("战力低 + 物理队打重甲：同时给出 POWER 与 NEED_MAGIC，战力在前")
    void powerAndMagic() {
        List<String> h = BattleService.lossHints(100, 200,
                List.of(unit(0, 1, 1, P), unit(1, 1, 1, P), unit(2, 1, 1, M)),
                List.of(unit(0, 9000, 1000, P), unit(1, 9000, 1000, P)));
        assertEquals(List.of(BattleService.HINT_POWER, BattleService.HINT_NEED_MAGIC), h);
    }

    @Test
    @DisplayName("法术队打高法防：NEED_PHYSICAL")
    void needPhysical() {
        List<String> h = BattleService.lossHints(300, 200,
                List.of(unit(0, 1, 1, M), unit(1, 1, 1, M)),
                List.of(unit(0, 500, 3000, P)));
        assertEquals(List.of(BattleService.HINT_NEED_PHYSICAL), h);
    }

    @Test
    @DisplayName("战力够、伤害类型也对：只能是站位 / 阵营问题")
    void lineupOnly() {
        List<String> h = BattleService.lossHints(300, 200,
                List.of(unit(0, 1, 1, M), unit(1, 1, 1, P)),
                List.of(unit(0, 9000, 1000, P)));
        assertEquals(List.of(BattleService.HINT_LINEUP), h,
                "物理与法术各半时不该提示缺法术——提示要指向玩家真能改的方向");
    }
}
