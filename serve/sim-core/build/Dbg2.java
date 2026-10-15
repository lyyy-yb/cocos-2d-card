import com.game.sim.*;
import java.util.*;

public class Dbg2 {
    static UnitDef unit(int side, int slot, long hp, long atk) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(500).spd(100)
                .crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }

    static SkillSpec skill(int id, String on, String targetType, List<SkillSpec.EffectSpec> effects) {
        return new SkillSpec(id, on, -1, -1, 0, 100,
                UnitDef.Builder.DamageType.PHYSICAL, targetType, effects);
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    static SkillExecutor.Context ctx(List<UnitDef> units, long[] hp, boolean[] alive,
                                     long seed, SkillSpec... ownedForEveryone) {
        int n = units.size();
        List<SkillExecutor.BuffStack>[] buffs = (List<SkillExecutor.BuffStack>[]) new List[n];
        for (int i = 0; i < n; i++) buffs[i] = new ArrayList<>();
        int[][] cds = new int[n][4];
        int[][] fires = new int[n][4];
        List<SkillSpec> owned = new ArrayList<>(List.of(ownedForEveryone));
        return new SkillExecutor.Context(units, hp, alive, buffs, cds, fires, owned,
                new DeterministicRandom(seed), BattleTuning.defaultTuning());
    }

    public static void main(String[] a) {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(1, 0, 10000, 1000));
        long[] hp = new long[2];
        hp[0] = units.get(0).maxHp; hp[1] = units.get(1).maxHp;
        hp[1] = 0;
        boolean[] alive = new boolean[2];
        Arrays.fill(alive, true);
        alive[1] = false;

        SkillSpec.EffectSpec revive = new SkillSpec.EffectSpec(
                SkillSpec.E_REVIVE, 0L, false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 3000L, 0L, null, 0L);
        SkillSpec s = skill(20005, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, List.of(revive));
        SkillExecutor.execute(s, ctx(units, hp, alive, 1L, s), 0, 0L, 0);
        System.out.println("revive -> alive[1]=" + alive[1] + " hp[1]=" + hp[1]);

        // heal
        List<UnitDef> u2 = List.of(unit(1,0,10000,1000), unit(1,0,10000,1000), unit(2,3,10000,1000));
        long[] h2 = new long[3];
        for (int i=0;i<3;i++) h2[i]=u2.get(i).maxHp;
        h2[1]=9000; h2[2]=0;
        boolean[] al2 = new boolean[3]; Arrays.fill(al2,true); al2[2]=false;
        SkillSpec.EffectSpec heal = new SkillSpec.EffectSpec(
                SkillSpec.E_HEAL, 0L, false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 5000L, 0L, null, 0L);
        SkillSpec s2 = skill(20004, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_ALL, List.of(heal));
        SkillExecutor.execute(s2, ctx(u2, h2, al2, 1L, s2), 0, 0L, 0);
        System.out.println("heal  -> hp[1]=" + h2[1] + " hp[2]=" + h2[2]);
    }
}
