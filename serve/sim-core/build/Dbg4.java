import com.game.sim.*;
import java.util.*;

public class Dbg4 {
    static Map<Integer, BuffSpec> real() {
        Map<Integer, BuffSpec> m = new LinkedHashMap<>();
        m.put(501, new BuffSpec(501, BuffSpec.T_BUFF, BuffSpec.A_DEF, 3000, 2, false, true));
        m.put(505, new BuffSpec(505, BuffSpec.T_DEBUFF, BuffSpec.A_SPD, -3000, 2, false, true));
        return m;
    }
    static int casts(BattleResult r, String who) {
        int c = 0;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.SKILL_CAST && who.equals(e.fields().get("caster"))) c++;
        }
        return c;
    }
    public static void main(String[] a) {
        List<UnitDef> slow = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(5000).atk(100)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(5000).atk(100)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build());
        List<UnitDef> fast = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(5000).atk(100)
                        .pdef(0).mdef(0).spd(300).crit(0).atkCoef(10000).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(5000).atk(100)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build());
        BattleResult r1 = BattleEngine.simulate(new BattleInput("SLOW", 7L, "0.8.0", 30, slow, Map.of(), real()), BattleTuning.defaultTuning());
        BattleResult r2 = BattleEngine.simulate(new BattleInput("FAST", 7L, "0.8.0", 30, fast, Map.of(), real()), BattleTuning.defaultTuning());
        System.out.println("SLOW: out=" + r1.outcome + " rounds=" + r1.rounds + " p=" + casts(r1, "p_10001") + " e=" + casts(r1, "e_20001"));
        System.out.println("FAST: out=" + r2.outcome + " rounds=" + r2.rounds + " p=" + casts(r2, "p_10001") + " e=" + casts(r2, "e_20001"));
        System.out.println("--- FAST 前 16 条 ---");
        for (int i = 0; i < Math.min(16, r2.events.size()); i++) System.out.println("  " + r2.events.get(i));
    }
}
