import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.BattleSnapshotService;
import com.game.config.ConfigLoader;
import com.game.config.PowerCalculator;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import com.game.sim.UnitDef;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/**
 * 关卡推荐战力探针：复刻 LineupService.enemySide + toUnits，输出每一关的敌方现算战力。
 *
 * <p>StageDef 没有 recommendPower 字段（服务端按怪物现算），规划文档里的「推荐战力」
 * 必须来自这个探针而不是估。输入文件与 stage.json 同形状（{"table":"stage","rows":[...]}），
 * 可以是 shared-config/stage.json，也可以是 doc 里的规划草案，不会改任何权威表。
 *
 * 用法：
 *   javac -cp "<classpath>" -d /tmp/probe StagePowerProbe.java
 *   java -cp "/tmp/probe;<classpath>" StagePowerProbe <shared-config目录> <stageJson路径>
 */
public final class StagePowerProbe {
    public static void main(String[] args) throws Exception {
        Path dir = Path.of(args[0]);
        Path stageFile = Path.of(args[1]);
        SharedConfig cfg = new ConfigLoader().load(dir);
        BattleSnapshotService snaps = new BattleSnapshotService(cfg);
        PowerCalculator pc = new PowerCalculator(cfg);
        long scale = cfg.requireConst("battle.scale");
        Container stages = new ObjectMapper().readValue(
                Files.readString(stageFile), Container.class);
        for (StageDef st : stages.rows()) {
            List<BattleSnapshotService.RawUnit> raws = new ArrayList<>();
            List<int[]> skills = new ArrayList<>();
            for (StageDef.Monster m : st.monsters()) {
                RoleDef role = cfg.requireRole(m.roleId());
                String camp = "ANY".equals(role.camp()) ? "DEMON" : role.camp();
                RoleDef.Stats stat = cfg.statsAt(role, m.level());
                raws.add(new BattleSnapshotService.RawUnit(m.slot(), role.id(),
                        stat.hp(), stat.atk(), stat.pdef(), stat.mdef(), stat.spd(),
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
            System.out.println(st.id() + "," + pc.teamPower(units));
        }
    }

    /** stage.json 的扁平容器；StageDef 本身没有 rows 包装。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Container(List<StageDef> rows) {}
}
