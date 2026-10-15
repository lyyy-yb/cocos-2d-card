import com.game.sim.*;
import java.util.*;

public class Dbg3 {
    public static void main(String[] a) {
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        specs.put(999, new BuffSpec(999, BuffSpec.T_BUFF, BuffSpec.A_HP, 5000, 2, false, false));
        List<UnitDef> units = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(100000).atk(100)
                        .pdef(0).mdef(0).spd(150).crit(0).atkCoef(10000)
                        .skillIds(new int[] {20003}).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(500000).atk(50)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build());
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(20003, new SkillSpec(20003, SkillSpec.ON_BATTLE_START, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L, false, 0L,
                        999, SkillSpec.T_SELF, 2, 0L, 0L, null, 0L))));

        BattleResult r = BattleEngine.simulate(
                new BattleInput("HP_EXP", 13L, "0.8.0", 6, units, skills, specs),
                BattleTuning.defaultTuning());
        System.out.println("result=" + r.outcome + " rounds=" + r.rounds + " events=" + r.events.size());
        for (BattleEvent e : r.events) { System.out.println("  " + e); }

        System.out.println("--- SPD 场景 ---");
        List<UnitDef> slow = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(200).atk(100)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(200).atk(100)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build());
        BattleResult r2 = BattleEngine.simulate(
                new BattleInput("S", 7L, "0.8.0", 30, slow, Map.of(), specs),
                BattleTuning.defaultTuning());
        System.out.println("result=" + r2.outcome + " rounds=" + r2.rounds);
        for (BattleEvent e : r2.events) { System.out.println("  " + e); }
    }
}
