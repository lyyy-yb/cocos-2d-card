package com.game.tools;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.game.config.BattleSpecAssembler;
import com.game.config.ConfigLoader;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.sim.BattleEngine;
import com.game.sim.BattleEvent;
import com.game.sim.BattleInput;
import com.game.sim.BattleResult;
import com.game.sim.BattleTuning;
import com.game.sim.BuffSpec;
import com.game.sim.Checksum;
import com.game.sim.DeterministicRandom;
import com.game.sim.SkillSpec;
import com.game.sim.UnitDef;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 战报 fixtures 生成器（1a-server-battle M0 交付物）。
 *
 * <p><b>为什么要有它</b>：契约冻结要求「至少 10 个真实战报 fixtures + checksum 样例」，
 * 而且这些 fixture 是<strong>双方都要消费</strong>的东西——客户端拿它接播放器，
 * 契约实验室拿它做 checksum 对拍。没有生成器，fixture 就是一堆手抄的 JSON，
 * 没人能保证它跟当前配置一致；有了生成器，fixture 是<strong>配置的可执行投影</strong>：
 * 改一张数值表就能重跑生成器，diff 出来的就是契约变化。
 *
 * <p><b>全部用真实配置</b>：技能与 buff 取自 shared-config/skill.json 与 buff.json，
 * 单位属性取自 role.json 的真实成长曲线。
 * 硬编码属性的 fixture 只能验证「两端实现一致」，验证不了
 * 「当前配置下两端算出的确实是同一个数」——后者才是对拍的意义。
 *
 * <p>输出：doc/fixtures/battle-report-v1.json（进仓库）。
 *
 * <p>用法：
 * <pre>
 *   mvn -q -pl tools exec:java \
 *       -Dexec.mainClass=com.game.tools.BattleFixtureMain \
 *       -Dexec.args="&lt;仓库根&gt; &lt;shared-config 目录&gt;"
 * </pre>
 */
public final class BattleFixtureMain {

    /** fixture 文件格式版本。客户端按这个字段判断能不能解析。 */
    public static final String FIXTURE_VERSION = "v1";

    private BattleFixtureMain() {
    }

    /** 一个 fixture 场景：说明它是什么、覆盖什么。 */
    public static final class Scenario {
        public final String id;
        public final String title;
        public final String covers;
        public final BattleInput input;

        Scenario(String id, String title, String covers, BattleInput input) {
            this.id = id;
            this.title = title;
            this.covers = covers;
            this.input = input;
        }
    }

    public static void main(String[] args) throws IOException {
        String repoRoot = args.length > 0 ? args[0] : "../..";
        String configDir = args.length > 1 ? args[1] : "../../shared-config";

        SharedConfig cfg = new ConfigLoader().load(Path.of(configDir));
        List<Scenario> scenarios = scenarios(cfg);

        ObjectMapper mapper = JsonMapper.builder().build();
        List<Map<String, Object>> reports = new ArrayList<>();
        for (Scenario s : scenarios) {
            reports.add(render(mapper, s, cfg));
        }

        Map<String, Object> root = new LinkedHashMap<>();
        root.put("fixtureVersion", FIXTURE_VERSION);
        root.put("configVersion", cfg.configVersion());
        root.put("generator", "com.game.tools.BattleFixtureMain");
        root.put("note", "由 BattleFixtureMain 从 shared-config 生成，勿手工编辑；"
                + "events 的字段顺序即 canonical 顺序，重排即校验失败。");
        root.put("reports", reports);

        Path out = Path.of(repoRoot).resolve("doc/fixtures/battle-report-v1.json");
        Files.createDirectories(out.getParent());
        Files.writeString(out, mapper.writerWithDefaultPrettyPrinter().writeValueAsString(root));
        System.out.println("已写出战报 fixtures: " + out.toAbsolutePath()
                + "（" + reports.size() + " 场，configVersion=" + cfg.configVersion() + "）");
    }

    private static Map<String, Object> render(ObjectMapper mapper, Scenario s, SharedConfig cfg) {
        BattleResult result = BattleEngine.simulate(s.input, tuning(cfg));

        Map<String, Object> root = new LinkedHashMap<>();
        root.put("battleId", s.input.battleId);
        root.put("scenario", s.title);
        root.put("covers", s.covers);
        root.put("seed", String.valueOf(result.seed));
        root.put("configVersion", result.configVersion);
        root.put("result", result.outcome.name());
        root.put("rounds", result.rounds);
        root.put("durationMs", result.durationMs);
        // 必须是字符串：Java long 超出 JS 安全整数范围，当 JSON number 会被截断。
        root.put("checksum", Checksum.hex(result.checksum));

        List<Map<String, Object>> events = new ArrayList<>(result.events.size());
        for (BattleEvent e : result.events) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("t", e.t());
            row.put("type", e.type().name());
            row.putAll(e.fields());
            events.add(row);
        }
        root.put("events", events);
        return root;
    }

    /**
     * 线上口径的战斗调参：从 const 表取，不用 defaultTuning()。
     *
     * <p>fixtures 用线上口径而不是默认值，客户端拿到的样例才是「真实战斗」。
     */
    private static BattleTuning tuning(SharedConfig cfg) {
        return new BattleSpecAssembler(cfg).battleTuning();
    }

    // ------------------------------------------------------------ 场景表

    /**
     * 全部 fixture 场景。
     *
     * <p>覆盖口径见 doc/contracts/battle-report-v2.md §7：
     * 每类机制至少一个真实配置用例，胜负、多回合、多 buff、多目标各有覆盖。
     *
     * <p>每个场景的 seed 由 deriveSeed 从「固定盐 + 场景序号」派生，<strong>不掺时间</strong>：
     * 重跑必然得到同一份文件。
     */
    public static List<Scenario> scenarios(SharedConfig cfg) {
        Map<Integer, SkillSpec> skills = new BattleSpecAssembler(cfg).assemble();
        Map<Integer, BuffSpec> buffs = new BattleSpecAssembler(cfg).assembleBuffs();
        List<Scenario> out = new ArrayList<>();

        // 1. 纯普攻 WIN：只有普攻的事件流，最小可播放样本。
        out.add(new Scenario("FX_01_WIN_BASIC",
                "普通 WIN（纯普攻）",
                "普攻寻敌 / 伤害 / 浮动 / UNIT_DEAD",
                basic(cfg, skills, buffs, "FX_01_WIN_BASIC", 1, true, 30)));

        // 2. 纯普攻 LOSE：失败分支。
        out.add(new Scenario("FX_02_LOSE_BASIC",
                "普通 LOSE（纯普攻）",
                "失败分支 / 剩余血量判定",
                basic(cfg, skills, buffs, "FX_02_LOSE_BASIC", 2, false, 30)));

        // 3. 回合上限：超过 maxRounds 后按剩余血量百分比判胜负。
        out.add(new Scenario("FX_03_ROUND_LIMIT",
                "回合上限耗尽，按剩余血量判定",
                "maxRounds / 回合边界 / tickBuffs / 冷却推进",
                basic(cfg, skills, buffs, "FX_03_ROUND_LIMIT", 3, true, 3)));

        // 4. 前排伤害 + 自身增益（20001）。
        out.add(new Scenario("FX_04_FRONT_RANK_BUFF",
                "前排伤害 + 自身防御增益",
                "ENEMY_FRONT_RANK / DAMAGE / BUFF_ADD",
                scripted(cfg, skills, buffs, "FX_04_FRONT_RANK_BUFF", 4,
                        new int[] {20001, 20101, 20102, 20103},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 5. 全体伤害 + 全体减益（玩家 20001/20101，敌方 20161）。
        out.add(new Scenario("FX_05_AOE_DEBUFF",
                "全体伤害 + 全体减益",
                "ENEMY_ALL / 多目标 / DEBUFF / 属性读取",
                scripted(cfg, skills, buffs, "FX_05_AOE_DEBUFF", 5,
                        new int[] {20001, 20101, 20102, 20103},
                        new int[] {20161, 0, 0, 0},
                        30)));

        // 6. 治疗 + 驱散（玩家 20152，敌方 20161 先挂减益）。
        out.add(new Scenario("FX_06_HEAL_DISPEL",
                "自我治疗 + 驱散",
                "HEAL / DISPEL / BUFF_REMOVE",
                scripted(cfg, skills, buffs, "FX_06_HEAL_DISPEL", 6,
                        new int[] {20152, 0, 0, 0},
                        new int[] {20161, 0, 0, 0},
                        30)));

        // 7. 群体治疗（20191）。
        out.add(new Scenario("FX_07_ALLY_AOE_HEAL",
                "全体友军治疗",
                "ALLY_ALL / HEAL 群体 / 治疗基数跟目标走",
                scripted(cfg, skills, buffs, "FX_07_ALLY_AOE_HEAL", 7,
                        new int[] {20191, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 8. 开战触发（20132 BATTLE_START 群体增益）。
        out.add(new Scenario("FX_08_BATTLE_START",
                "开战即挂群体增益",
                "BATTLE_START 触发 / ALLY_ALL 增益",
                scripted(cfg, skills, buffs, "FX_08_BATTLE_START", 8,
                        new int[] {20132, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 9. 回合开始触发（玩家 20112，敌方 20162）。
        out.add(new Scenario("FX_09_ROUND_START",
                "每回合开始挂增益 / 减益",
                "ROUND_START 触发 / 回合边界顺序",
                scripted(cfg, skills, buffs, "FX_09_ROUND_START", 9,
                        new int[] {20112, 0, 0, 0},
                        new int[] {20162, 0, 0, 0},
                        30)));

        // 10. 受击触发（20103）。
        out.add(new Scenario("FX_10_ON_HIT",
                "被打后触发（受击反应）",
                "ON_HIT 触发 / 被动链 / 触发顺序",
                scripted(cfg, skills, buffs, "FX_10_ON_HIT", 10,
                        new int[] {20103, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 11. 血量阈值触发（20113）。
        out.add(new Scenario("FX_11_HP_BELOW",
                "血量低于阈值触发",
                "HP_BELOW 触发 / 阈值判定 / 触发次数上限",
                scripted(cfg, skills, buffs, "FX_11_HP_BELOW", 11,
                        new int[] {20113, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 12. 友军阵亡触发（20133）。
        out.add(new Scenario("FX_12_ALLY_DEAD",
                "友军阵亡触发",
                "ALLY_DEAD 触发 / 阵亡派发顺序",
                scripted(cfg, skills, buffs, "FX_12_ALLY_DEAD", 12,
                        new int[] {20133, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 13. 免死（20006：致命伤时以 1 点生命存活），敌方 20111 单体高伤。
        out.add(new Scenario("FX_13_DEATH_GUARD",
                "免死技（致命伤害时存活）",
                "REVIVE / 免死拦截 / 死亡时序",
                scripted(cfg, skills, buffs, "FX_13_DEATH_GUARD", 13,
                        new int[] {20006, 0, 0, 0},
                        new int[] {20111, 0, 0, 0},
                        30)));

        // 14. 最低血目标（20003）。
        out.add(new Scenario("FX_14_LOWEST_HP_TARGET",
                "集火敌方最低血",
                "ENEMY_LOWEST_HP / 并列取下标最小",
                scripted(cfg, skills, buffs, "FX_14_LOWEST_HP_TARGET", 14,
                        new int[] {20003, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 15. 一路贯穿（20121）。
        out.add(new Scenario("FX_15_LANE_TARGET",
                "一路贯穿",
                "ENEMY_LANE / 站位寻敌",
                scripted(cfg, skills, buffs, "FX_15_LANE_TARGET", 15,
                        new int[] {20121, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 16. 条件加伤（20008：目标数 < 3 时系数 +3000）。
        out.add(new Scenario("FX_16_COND_COEF_BONUS",
                "目标不足时条件加伤",
                "cond 表达式 / condCoefBonus",
                scripted(cfg, skills, buffs, "FX_16_COND_COEF_BONUS", 16,
                        new int[] {20008, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 17. 友方最低血治疗 + 驱散（20010）。
        out.add(new Scenario("FX_17_ALLY_LOWEST_HEAL",
                "治疗并驱散最虚的友军",
                "ALLY_LOWEST_HP / HEAL / DISPEL",
                scripted(cfg, skills, buffs, "FX_17_ALLY_LOWEST_HEAL", 17,
                        new int[] {20010, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        // 18. 随机目标（20999 内置普攻技能）。
        out.add(new Scenario("FX_18_RANDOM_TARGET",
                "随机目标命中",
                "ENEMY_RANDOM / RNG 消费顺序",
                scripted(cfg, skills, buffs, "FX_18_RANDOM_TARGET", 18,
                        new int[] {20999, 0, 0, 0},
                        new int[] {0, 0, 0, 0},
                        30)));

        return out;
    }

    // ------------------------------------------------------------ 造场景

    /**
     * 纯普攻场景：双方都没有技能（技能槽给 0，配置里没有 id=0 的技能）。
     *
     * @param strong true = 玩家方更强（WIN），false = 玩家方更弱（LOSE）
     */
    private static BattleInput basic(SharedConfig cfg, Map<Integer, SkillSpec> skills,
                                     Map<Integer, BuffSpec> buffs, String battleId,
                                     int scenario, boolean strong, int maxRounds) {
        List<UnitDef> units = new ArrayList<>();
        long hpDelta = strong ? 9000L : -9000L;
        long atkDelta = strong ? 900L : -900L;
        units.add(fromRole(cfg, 1, 0, 10001, hpDelta, atkDelta, new int[] {0}));
        units.add(fromRole(cfg, 1, 1, 10003, hpDelta, atkDelta, new int[] {0}));
        units.add(fromRole(cfg, 1, 2, 10004, hpDelta, atkDelta, new int[] {0}));
        units.add(fromRole(cfg, 2, 0, 10006, 0L, 0L, new int[] {0}));
        units.add(fromRole(cfg, 2, 1, 10007, 0L, 0L, new int[] {0}));
        units.add(fromRole(cfg, 2, 2, 10008, 0L, 0L, new int[] {0}));
        return input(battleId, scenario, maxRounds, units, skills, buffs);
    }

    /**
     * 指定技能的场景：玩家方 3 个单位带 pSkills，敌方 3 个单位带 eSkills。
     *
     * <p>技能 id 传 0 表示「该槽位无技能」（配置里没有 id=0 的技能，装配期自然跳过）。
     */
    private static BattleInput scripted(SharedConfig cfg, Map<Integer, SkillSpec> skills,
                                        Map<Integer, BuffSpec> buffs, String battleId,
                                        int scenario, int[] pSkills, int[] eSkills,
                                        int maxRounds) {
        List<UnitDef> units = new ArrayList<>();
        int[] pRoles = {10001, 10003, 10004};
        int[] eRoles = {10006, 10007, 10008};
        for (int i = 0; i < 3; i++) {
            units.add(fromRole(cfg, 1, i, pRoles[i], 0L, 0L, new int[] {pSkills[i]}));
            units.add(fromRole(cfg, 2, i, eRoles[i], 0L, 0L, new int[] {eSkills[i]}));
        }
        return input(battleId, scenario, maxRounds, units, skills, buffs);
    }

    private static BattleInput input(String id, int scenario, int maxRounds,
                                     List<UnitDef> units, Map<Integer, SkillSpec> skills,
                                     Map<Integer, BuffSpec> buffs) {
        long seed = DeterministicRandom.deriveSeed(20261128L, scenario);
        return new BattleInput(id, seed, "0.19.0", maxRounds, units, skills, buffs);
    }

    /** 按 roleId 从真实配置构造单位；找不到直接报错，不静默用默认值。 */
    private static UnitDef fromRole(SharedConfig cfg, int side, int slot, int roleId,
                                    long hpDelta, long atkDelta, int[] skillIds) {
        RoleDef r = cfg.requireRole(roleId);
        RoleDef.Stats s = cfg.statsAt(r, 1);
        return UnitDef.builder()
                .side(side).slot(slot).cardId(roleId)
                .maxHp(s.hp() + hpDelta)
                .atk(s.atk() + atkDelta).pdef(s.pdef()).mdef(s.mdef()).spd(s.spd())
                .crit(1500).critDmg(5000).atkCoef(10000)
                .damageType(r.defaultDamageType())
                .skillIds(skillIds)
                .build();
    }
}
