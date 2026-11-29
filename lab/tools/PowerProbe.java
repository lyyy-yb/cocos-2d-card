import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.BattleSnapshotService;
import com.game.config.ConfigLoader;
import com.game.config.PowerCalculator;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import com.game.sim.UnitDef;
import com.game.wave1.dungeon.DungeonDef;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** 独立战力探针：复刻 LineupService.enemySide + toUnits，不依赖 DB。 */
public final class PowerProbe {
    public static void main(String[] args) throws Exception {
        Path dir = Path.of(args[0]);
        SharedConfig cfg = new ConfigLoader().load(dir);
        BattleSnapshotService snaps = new BattleSnapshotService(cfg);
        PowerCalculator pc = new PowerCalculator(cfg);
        long scale = cfg.requireConst("battle.scale");
        DungeonDef def = new ObjectMapper().readValue(
                Files.readString(dir.resolve("dungeon.json")), DungeonDef.class);
        for (DungeonDef.Row row : def.rows()) {
            List<BattleSnapshotService.RawUnit> raws = new ArrayList<>();
            List<int[]> skills = new ArrayList<>();
            for (StageDef.Monster m : row.monsters()) {
                RoleDef role = cfg.requireRole(m.roleId());
                String camp = "ANY".equals(role.camp()) ? "DEMON" : role.camp();
                RoleDef.Stats st = cfg.statsAt(role, m.level());
                raws.add(new BattleSnapshotService.RawUnit(m.slot(), role.id(),
                        st.hp(), st.atk(), st.pdef(), st.mdef(), st.spd(),
                        cfg.requireConst("battle.base_crit"), cfg.requireConst("battle.base_crit_dmg"),
                        role.defaultDamageType(), camp));
                skills.add(role.skills().stream().filter(i -> i != 0).mapToInt(Integer::intValue).toArray());
            }
            List<BattleSnapshotService.UnitSnapshot> snapshot = snaps.build(raws);
            List<UnitDef> units = new ArrayList<>();
            for (int i = 0; i < snapshot.size(); i++) {
                BattleSnapshotService.UnitSnapshot s = snapshot.get(i);
                units.add(UnitDef.builder()
                        .side(2).slot(s.slot()).cardId(s.cardId())
                        .maxHp(s.maxHp()).atk(s.atk()).pdef(s.pdef()).mdef(s.mdef()).spd(s.spd())
                        .crit(s.crit()).critDmg(s.critDmg()).atkCoef(scale)
                        .damageType(s.damageType()).skillIds(skills.get(i)).build());
            }
            System.out.println(row.id() + "," + row.enemyPower() + "," + pc.teamPower(units));
        }
    }
}
