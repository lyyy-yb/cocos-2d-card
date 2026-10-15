import com.game.sim.*;
import java.util.*;

public class Dbg {
    static UnitDef unit(int side, int slot, long hp, long atk) {
        return UnitDef.builder().side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(500).spd(100).crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL).build();
    }

    public static void main(String[] a) {
        List<UnitDef> units = List.of(unit(1,0,10000,1000), unit(1,0,10000,1000));
        long[] hp = {10000, 0};
        boolean[] alive = {true, false};
        @SuppressWarnings({"unchecked","rawtypes"})
        List<SkillExecutor.BuffStack>[] buffs = (List<SkillExecutor.BuffStack>[]) new List[2];
        buffs[0] = new ArrayList<>(); buffs[1] = new ArrayList<>();
        SkillSpec.EffectSpec revive = new SkillSpec.EffectSpec(
                SkillSpec.E_REVIVE, 0L, false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 3000L, 0L, null, 0L);
        SkillSpec s = new SkillSpec(20005, SkillSpec.ON_TURN_READY, -1, -1, 0, 100,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ALLY_ALL, List.of(revive));
        SkillExecutor.Context c = new SkillExecutor.Context(units, hp, alive, buffs,
                new int[2][4], new int[2][4], List.of(s),
                new DeterministicRandom(1L), BattleTuning.defaultTuning());
        System.out.println("selectIncludingDead = " + TargetSelector.selectIncludingDead(units, alive, 0, SkillSpec.T_ALLY_ALL));
        System.out.println("select(ALLY_ALL)    = " + TargetSelector.select(units, hp, alive, 0, SkillSpec.T_ALLY_ALL, new DeterministicRandom(1L)));
        SkillExecutor.Outcome o = SkillExecutor.execute(s, c, 0, 0L, 0);
        System.out.println("alive[1]=" + alive[1] + " hp[1]=" + hp[1] + " events=" + o.events.size());
        o.events.forEach(e -> System.out.println("  " + e));
    }
}
