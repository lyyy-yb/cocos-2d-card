package com.game.config;

import com.game.sim.BuffSpec;
import com.game.sim.SkillSpec;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 技能 / buff 配置 → 模拟器输入的适配层。
 *
 * <p><b>为什么需要这一层</b>：{@code sim-core} 是零依赖模块（doc/04 §3 边界铁律），
 * 它不认识 {@code SkillDef}、不读 JSON、也没有"百分数"这种人类可读的写法。
 * 所以这里负责把配置口径翻译成模拟器口径，模拟器那边只认一种单位。
 *
 * <p><b>翻译三处口径差异</b>，都是"配置好读、引擎好算"的取舍：
 * <ul>
 *   <li>{@code trigger.pct}：配置写百分数（25 = 25%），引擎统一万分比（2500）。</li>
 *   <li>{@code effect.attr}：配置可选 {@code ATTACK} / {@code MAX_HP} /
 *       {@code CURRENT_HP}，引擎里是 {@link SkillSpec} 的常量。</li>
 *   <li>空值：配置里 {@code limitPerBattle} / {@code cond} 可能不填，
 *       这里补成 {@code -1} / {@code null}，<b>不做任何默认值兜底</b>——
 *       缺该有的值应该在启动校验时失败，而不是在这里悄悄编一个。</li>
 * </ul>
 *
 * <p><b>全项目只有这一份转换</b>：game-server 的 {@code SkillAssembler}（Spring 组件）继承它，
 * tools 的对拍与配平工具直接 new 它。此前 tools 各抄了一份，装配期校验（targetType、REVIVE 形态）
 * 在工具里就不生效——对拍样例能用一份线上会被拒绝的配置跑绿。
 */
public class BattleSpecAssembler {

    private final SharedConfig config;

    public BattleSpecAssembler(SharedConfig config) {
        this.config = config;
    }

    /**
     * 把配置里用到的技能全部转换好，键是技能 id。
     *
     * <p>顺序沿用 {@link SharedConfig#skills()} 的声明顺序（LinkedHashMap），
     * 因为 {@link com.game.sim.BattleInput} 的技能 Map 要参与跨语言 checksum 对拍。
     */
    public Map<Integer, SkillSpec> assemble() {
        Map<Integer, SkillSpec> out = new LinkedHashMap<>();
        for (Map.Entry<Integer, SkillDef> e : config.skills().entrySet()) {
            out.put(e.getKey(), toSpec(e.getValue()));
        }
        return out;
    }

    /** 单个技能转换。id 不存在直接抛异常，不返回 null。 */
    public SkillSpec toSpec(int skillId) {
        return toSpec(config.requireSkill(skillId));
    }

    public SkillSpec toSpec(SkillDef d) {
        SkillDef.Trigger t = d.trigger();
        if (t == null || t.on() == null || t.on().isBlank()) {
            throw new IllegalArgumentException("技能 " + d.id() + " 缺少 trigger.on");
        }
        if (!SkillSpec.TRIGGERS.contains(t.on())) {
            throw new IllegalArgumentException(
                    "技能 " + d.id() + " 的 trigger.on 非法: " + t.on()
                            + "，合法取值 " + SkillSpec.TRIGGERS);
        }
        requireTargetType(d.id(), "targetType", d.targetType());

        SkillSpec spec = new SkillSpec(
                d.id(),
                t.on(),
                pctToScale(d.id(), t.on(), t.pct()),
                t.limitPerBattle() == null ? -1 : t.limitPerBattle(),
                d.cooldown(),
                d.priority(),
                d.damageType(),
                d.targetType(),
                convertEffects(d));
        requireReviveShape(spec);
        return spec;
    }

    /**
     * 目标类型必须是<b>引擎能执行</b>的那几种（{@link SkillSpec#TARGET_TYPES}）。
     *
     * <p>配置校验器的白名单是"设计上允许"，这里是"引擎真的实现了"。两者不一致时，
     * 一个合法配置能顺利启动、直到某场战斗放这个技能才抛"未知 targetType"——
     * 那是线上的战斗异常，不是启动失败。所以在装配期就拦。
     */
    private static void requireTargetType(int skillId, String field, String type) {
        if (type != null && !SkillSpec.TARGET_TYPES.contains(type)) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 " + field + "=" + type + " 引擎尚未实现，"
                            + "可用取值 " + SkillSpec.TARGET_TYPES);
        }
    }

    /**
     * REVIVE 只有两种合法形态：群体复活（ALLY_ALL）与免死（HP_BELOW + SELF，见
     * {@link SkillSpec#isDeathGuard}）。其余形态引擎没有"复活谁"的定义。
     */
    private static void requireReviveShape(SkillSpec s) {
        for (SkillSpec.EffectSpec e : s.effects) {
            if (!SkillSpec.E_REVIVE.equals(e.type)) {
                continue;
            }
            String t = e.effectiveTarget(s.targetType);
            boolean ok = SkillSpec.T_ALLY_ALL.equals(t)
                    || (SkillSpec.T_SELF.equals(t) && SkillSpec.ON_HP_BELOW.equals(s.triggerOn));
            if (!ok) {
                throw new IllegalArgumentException(
                        "技能 " + s.id + " 的 REVIVE 目标为 " + t + "（触发 " + s.triggerOn
                                + "）：只支持 ALLY_ALL 群体复活，或 HP_BELOW + SELF 免死");
            }
        }
    }

    /** 血量阈值：百分数 → 万分比。非 HP_BELOW 的 pct 无意义，出现即报错。 */
    private int pctToScale(int skillId, String on, Integer pct) {
        if (!SkillSpec.ON_HP_BELOW.equals(on)) {
            if (pct != null) {
                throw new IllegalArgumentException(
                        "技能 " + skillId + " 的 trigger 是 " + on + "，不该带 pct=" + pct
                                + "（只有 HP_BELOW 才用血量阈值）");
            }
            return -1;
        }
        if (pct == null) {
            throw new IllegalArgumentException("技能 " + skillId + " 是 HP_BELOW，必须配 trigger.pct");
        }
        if (pct < 0 || pct > 100) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 trigger.pct 应为 0~100 的百分数，实际 " + pct);
        }
        return (int) (pct * SkillSpec.SCALE / 100L);
    }

    private List<SkillSpec.EffectSpec> convertEffects(SkillDef d) {
        List<SkillSpec.EffectSpec> out = new ArrayList<>();
        if (d.effects() == null || d.effects().isEmpty()) {
            throw new IllegalArgumentException("技能 " + d.id() + " 没有配置任何 effects");
        }
        for (SkillDef.Effect e : d.effects()) {
            out.add(convertEffect(d.id(), e));
        }
        return out;
    }

    private SkillSpec.EffectSpec convertEffect(int skillId, SkillDef.Effect e) {
        if (!SkillSpec.EFFECT_TYPES.contains(e.type())) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 effect.type 非法: " + e.type()
                            + "，合法取值 " + SkillSpec.EFFECT_TYPES);
        }
        if (e.cond() != null && !e.cond().isBlank()
                && !SkillSpec.CONDITIONS.contains(e.cond())) {
            // 这里不静默忽略：条件不认识却照跑，等于少算一段伤害且没人发现。
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 用了不支持的条件: " + e.cond()
                            + "，当前只支持 " + SkillSpec.CONDITIONS);
        }
        requireTargetType(skillId, "effect.target", blankToNull(e.target()));
        return new SkillSpec.EffectSpec(
                e.type(),
                e.attr(),
                e.coef(),
                e.crit(),
                e.variance(),
                e.buffId(),
                blankToNull(e.target()),
                e.rounds(),
                e.value(),
                e.penDefPct(),
                blankToNull(e.cond()),
                e.condCoefBonus());
    }

    /** 空字符串与 null 同义：配置里留空就是"没填"，不当成一个真值。 */
    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    // ------------------------------------------------------------ 战斗调参

    /**
     * 线上用的战斗调参，全部取自 {@code const.json} 的 {@code battle.*}。
     *
     * <p>{@code BattleTuning.defaultTuning()} 只给单测与跑批用；线上若用它，
     * 策划改 const 表就"怎么调都不动"——那正是铁律 2 要防的第二个数值来源。
     */
    public com.game.sim.BattleTuning battleTuning() {
        return new com.game.sim.BattleTuning(
                config.requireConst("battle.def_const"),
                config.requireConst("battle.damage_variance_pct"),
                config.requireConstInt("battle.trigger_depth_limit"),
                config.requireConstInt("battle.action_hard_cap"),
                config.requireConst("battle.min_damage"),
                config.requireConst("battle.draw_margin"),
                config.requireConst("battle.draw_winner_is_defender") == 1L);
    }

    // ------------------------------------------------------------ buff

    /**
     * buff 配置表 → {@link BuffSpec}。
     *
     * <p><b>未知 attr 直接失败</b>：buff 的 attr 决定改哪个属性，
     * 拼错了却静默当 0，玩家看到的就是"这个 buff 没效果"，
     * 没有任何地方会报错——这是最难查的一类配置事故。
     */
    public Map<Integer, BuffSpec> assembleBuffs() {
        Map<Integer, BuffSpec> out = new LinkedHashMap<>();
        for (Map.Entry<Integer, BuffDef> e : config.buffs().entrySet()) {
            out.put(e.getKey(), toBuffSpec(e.getValue()));
        }
        return out;
    }

    public BuffSpec toBuffSpec(int buffId) {
        return toBuffSpec(config.buffs().get(buffId));
    }

    public BuffSpec toBuffSpec(BuffDef d) {
        if (d == null) {
            throw new IllegalArgumentException("buff 不存在");
        }
        if (!BuffSpec.ATTRS.contains(d.attr())) {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 的 attr 非法: " + d.attr()
                            + "，合法取值 " + BuffSpec.ATTRS
                            + "（拼错却静默当 0，玩家只会看到「这个 buff 没效果」）");
        }
        int type;
        if ("BUFF".equals(d.type())) {
            type = BuffSpec.T_BUFF;
        } else if ("DEBUFF".equals(d.type())) {
            type = BuffSpec.T_DEBUFF;
        } else {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 的 type 非法: " + d.type() + "（只能是 BUFF / DEBUFF）");
        }
        if (d.rounds() <= 0) {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 的 rounds 必须为正，实际 " + d.rounds()
                            + "（rounds=0 的 buff 挂上就等于没挂）");
        }
        return new BuffSpec(d.id(), type, d.attr(), d.value(), d.rounds(),
                d.stackable(), d.dispelable());
    }
}
