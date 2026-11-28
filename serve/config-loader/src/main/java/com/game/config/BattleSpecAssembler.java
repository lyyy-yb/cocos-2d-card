package com.game.config;

import com.game.sim.BuffSpec;
import com.game.sim.ConditionSpec;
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
 *
 * <h2>v2：名字归一化与两个开关</h2>
 * <ul>
 *   <li>{@code allowEnergy}：能量制战斗开关。关着时任何技能带 {@code energyCost != 0}
 *       直接失败——能量开关关着却有耗能技能，运行时那条技能永远放不出来，是配错。</li>
 *   <li>{@code v2Names}：把配置里的别名折成引擎内部唯一使用的名字
 *       （{@code ON_HIT → ON_DEAL_DAMAGE}、{@code BUFF / DEBUFF → ADD_BUFF}）。</li>
 * </ul>
 *
 * <p><b>{@code v2Names} 默认开着</b>：引擎侧是<b>别名容错</b>的——
 * {@code BattleEngine} 比对触发名时两边都过一遍 {@link SkillSpec#normalizeTrigger}，
 * {@code SkillExecutor} 的效果分发同时认 {@code ADD_BUFF} 与 {@code BUFF / DEBUFF}，
 * 所以配置里写旧名还是新名，引擎都认。装配层归一化是为了让引擎内部只剩一种名字
 * （"同一件事只有一种写法"），而不是为了迁就引擎的旧口径。
 * 万一哪天引擎退回只认旧名，把开关关掉即可，行为退回兼容口径。
 */
public class BattleSpecAssembler {

    /** 不可叠的 buff 的层数上限口径：层数一律按 1 算。 */
    private static final int MAX_STACKS_NON_STACKABLE = 1;

    /** 可叠 buff 没配 maxStacks 时的默认上限。 */
    private static final int MAX_STACKS_DEFAULT = 5;

    /**
     * v1 读数路径只认这 5 个属性槽（{@code StatResolver.slotOf}）。
     * v2 的 modifier 可以写别的属性，但老读数路径读不到——
     * 这时老口径字段退化成「无加成」，而不是让老路径抛"未知 buff attr"。
     */
    private static final List<String> LEGACY_ATTRS =
            List.of(BuffSpec.A_ATK, BuffSpec.A_DEF, BuffSpec.A_SPD, BuffSpec.A_HP, BuffSpec.A_CRIT);

    private final SharedConfig config;
    private final boolean allowEnergy;
    private final boolean v2Names;

    public BattleSpecAssembler(SharedConfig config) {
        this(config, false, true);
    }

    public BattleSpecAssembler(SharedConfig config, boolean allowEnergy) {
        this(config, allowEnergy, true);
    }

    /**
     * @param allowEnergy 是否允许耗能技能（能量制战斗）。
     * @param v2Names     是否把触发名 / 效果类型名归一化成 v2 口径。
     */
    public BattleSpecAssembler(SharedConfig config, boolean allowEnergy, boolean v2Names) {
        this.config = config;
        this.allowEnergy = allowEnergy;
        this.v2Names = v2Names;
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
        int energyCost = d.energyCost() == null ? 0 : d.energyCost();
        if (!allowEnergy && energyCost != 0) {
            throw new IllegalArgumentException(
                    "技能 " + d.id() + " 的 energyCost=" + energyCost
                            + "，但当前战斗模式 allowEnergy=false（能量开关关着）"
                            + "——这条技能永远放不出来，属于配错");
        }
        SkillSpec spec = new SkillSpec(
                d.id(),
                normalizeTrigger(t.on()),
                pctToScale(d.id(), t.on(), t.pct()),
                t.limitPerBattle() == null ? -1 : t.limitPerBattle(),
                d.cooldown(),
                d.priority(),
                d.damageType(),
                d.targetType(),
                convertEffects(d),
                energyCost);
        requireReviveShape(spec);
        return spec;
    }

    /** 触发名归一化：{@code ON_HIT} 是 {@code ON_DEAL_DAMAGE} 的别名（见 {@link SkillSpec}）。 */
    private String normalizeTrigger(String on) {
        return v2Names ? SkillSpec.normalizeTrigger(on) : on;
    }

    /** 效果类型名归一化：{@code BUFF / DEBUFF} 折成 {@code ADD_BUFF}（正负由 buffDef.type 决定）。 */
    private String normalizeEffect(String type) {
        return v2Names ? SkillSpec.normalizeEffect(type) : type;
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
     * REVIVE 只有三种合法形态：群体复活（ALLY_ALL）、免死（HP_BELOW + SELF，见
     * {@link SkillSpec#isDeathGuard}）、复活一个阵亡友方（ALLY_DEAD_ONE）。
     * 其余形态引擎没有"复活谁"的定义。
     */
    private static void requireReviveShape(SkillSpec s) {
        for (SkillSpec.EffectSpec e : s.effects) {
            if (!SkillSpec.E_REVIVE.equals(e.type)) {
                continue;
            }
            String t = e.effectiveTarget(s.targetType);
            boolean ok = SkillSpec.T_ALLY_ALL.equals(t)
                    || SkillSpec.T_ALLY_DEAD_ONE.equals(t)
                    || (SkillSpec.T_SELF.equals(t) && SkillSpec.ON_HP_BELOW.equals(s.triggerOn));
            if (!ok) {
                throw new IllegalArgumentException(
                        "技能 " + s.id + " 的 REVIVE 目标为 " + t + "（触发 " + s.triggerOn
                                + "）：只支持 ALLY_ALL 群体复活、ALLY_DEAD_ONE 复活一个阵亡友方，"
                                + "或 HP_BELOW + SELF 免死");
            }
            if (!SkillSpec.REVIVE_MODES.contains(e.reviveMode)) {
                throw new IllegalArgumentException(
                        "技能 " + s.id + " 的 REVIVE.reviveMode 非法: " + e.reviveMode
                                + "，合法取值 " + SkillSpec.REVIVE_MODES);
            }
        }
    }

    /**
     * 血量阈值：百分数 → 万分比。只有 HP_BELOW / ALLY_HP_BELOW 用血量阈值，
     * 其余触发带 pct 即为配错。
     */
    private int pctToScale(int skillId, String on, Integer pct) {
        boolean pctTrigger = SkillSpec.ON_HP_BELOW.equals(on)
                || SkillSpec.ON_ALLY_HP_BELOW.equals(on);
        if (!pctTrigger) {
            if (pct != null) {
                throw new IllegalArgumentException(
                        "技能 " + skillId + " 的 trigger 是 " + on + "，不该带 pct=" + pct
                                + "（只有 HP_BELOW / ALLY_HP_BELOW 才用血量阈值）");
            }
            return -1;
        }
        if (pct == null) {
            throw new IllegalArgumentException("技能 " + skillId + " 是 " + on + "，必须配 trigger.pct");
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
        requireEffectAttr(skillId, e);
        requireEffectEnums(skillId, e);
        requireNewEffectFields(skillId, e);
        return new SkillSpec.EffectSpec(
                normalizeEffect(e.type()),
                blankToNull(e.attr()),
                e.coef(),
                e.crit(),
                e.variance(),
                e.buffId(),
                blankToNull(e.target()),
                e.rounds(),
                e.value(),
                e.penDefPct(),
                blankToNull(e.cond()),
                e.condCoefBonus(),
                e.trueDamage() != null && e.trueDamage(),
                e.lifestealPct() == null ? 0L : e.lifestealPct(),
                e.segments() == null ? 1 : e.segments(),
                blankToNull(e.segmentSplit()),
                blankToNull(e.damageType()),
                e.healCanCrit() != null && e.healCanCrit(),
                e.dispelN() == null ? 0 : e.dispelN(),
                e.onlyDebuff() != null && e.onlyDebuff(),
                blankToNull(e.reviveMode()),
                blankToNull(e.targetA()),
                blankToNull(e.targetB()),
                e.energyDelta() == null ? 0 : e.energyDelta(),
                e.barDeltaPct() == null ? 0L : e.barDeltaPct(),
                e.reservePos() == null ? 0 : e.reservePos(),
                convertCondTree(skillId, e.condTree()));
    }

    /**
     * 效果的基数属性必须是引擎认识的那些。
     *
     * <p>不填是允许的（挂 buff / 驱散这类效果本来就没有基数）；填错了必须失败——
     * 基数认错会让伤害按另一个属性算，数值整体偏掉却没人报错。
     */
    private static void requireEffectAttr(int skillId, SkillDef.Effect e) {
        String attr = blankToNull(e.attr());
        if (attr != null && !SkillSpec.ATTRS.contains(attr)) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 effect.attr 非法: " + attr
                            + "，合法取值 " + SkillSpec.ATTRS);
        }
    }

    /** 效果级枚举：segmentSplit / reviveMode / damageType。 */
    private static void requireEffectEnums(int skillId, SkillDef.Effect e) {
        String split = blankToNull(e.segmentSplit());
        if (split != null && !SkillSpec.SEGMENT_SPLITS.contains(split)) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 effect.segmentSplit 非法: " + split
                            + "，合法取值 " + SkillSpec.SEGMENT_SPLITS);
        }
        String mode = blankToNull(e.reviveMode());
        if (mode != null && !SkillSpec.REVIVE_MODES.contains(mode)) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 effect.reviveMode 非法: " + mode
                            + "，合法取值 " + SkillSpec.REVIVE_MODES);
        }
        String dt = blankToNull(e.damageType());
        if (dt != null && !SkillSpec.DAMAGE_TYPES.contains(dt)) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 effect.damageType 非法: " + dt
                            + "，合法取值 " + SkillSpec.DAMAGE_TYPES);
        }
    }

    /**
     * v2 新增的 5 种效果各自有<b>必填字段</b>，缺一个就没法执行。
     *
     * <p>缺字段必须在这里失败：SHIELD 没有基数就不知道挡多少，ENERGY 没有增量就是空动作，
     * SWAP_POS 少一个目标就换不了位，PUSH_BAR 没有位移量就不推，ALTERNATE 没有替补位就没人可上。
     */
    private static void requireNewEffectFields(int skillId, SkillDef.Effect e) {
        String type = SkillSpec.normalizeEffect(e.type());
        switch (type) {
            case SkillSpec.E_SHIELD -> {
                if (blankToNull(e.attr()) == null) {
                    throw new IllegalArgumentException(
                            "技能 " + skillId + " 的 SHIELD 效果缺少 attr（护盾基数）");
                }
                if (e.coef() <= 0) {
                    throw new IllegalArgumentException(
                            "技能 " + skillId + " 的 SHIELD 效果 coef 必须为正数");
                }
            }
            case SkillSpec.E_ENERGY -> {
                if (e.energyDelta() == null || e.energyDelta() == 0) {
                    throw new IllegalArgumentException(
                            "技能 " + skillId + " 的 ENERGY 效果必须配 energyDelta（正增负减）");
                }
            }
            case SkillSpec.E_SWAP_POS -> {
                if (blankToNull(e.targetA()) == null || blankToNull(e.targetB()) == null) {
                    throw new IllegalArgumentException(
                            "技能 " + skillId + " 的 SWAP_POS 效果必须同时配 targetA 与 targetB");
                }
                requireTargetType(skillId, "effect.targetA", e.targetA());
                requireTargetType(skillId, "effect.targetB", e.targetB());
            }
            case SkillSpec.E_PUSH_BAR -> {
                if (e.barDeltaPct() == null || e.barDeltaPct() == 0L) {
                    throw new IllegalArgumentException(
                            "技能 " + skillId + " 的 PUSH_BAR 效果必须配 barDeltaPct（正 = 前进）");
                }
            }
            case SkillSpec.E_ALTERNATE -> {
                if (e.reservePos() == null || e.reservePos() <= 0) {
                    throw new IllegalArgumentException(
                            "技能 " + skillId + " 的 ALTERNATE 效果必须配 reservePos（替补位）");
                }
            }
            default -> {
                // 其余效果类型没有额外必填字段。
            }
        }
    }

    /**
     * 条件表达式树 → {@link ConditionSpec}。
     *
     * <p>未知 op / type 一律失败：条件求值器不认的类型会抛异常，而"配错的条件"
     * 若被静默当成不成立，表现是「这条技能偶尔不生效」，最难查。
     */
    private static ConditionSpec convertCondTree(int skillId, SkillDef.Effect.Cond c) {
        if (c == null) {
            return null;
        }
        String op = blankToNull(c.op());
        if (op != null) {
            if (!ConditionSpec.OPS.contains(op)) {
                throw new IllegalArgumentException(
                        "技能 " + skillId + " 的 effect.condTree.op 未知: " + op
                                + "，合法取值 " + ConditionSpec.OPS);
            }
            List<ConditionSpec> children = new ArrayList<>();
            if (c.children() != null) {
                for (SkillDef.Effect.Cond child : c.children()) {
                    children.add(convertCondTree(skillId, child));
                }
            }
            if (children.isEmpty()) {
                throw new IllegalArgumentException(
                        "技能 " + skillId + " 的 effect.condTree.op=" + op + " 但没有 children");
            }
            return new ConditionSpec(op, children);
        }
        String type = blankToNull(c.type());
        if (type == null) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 effect.condTree 既没有 op 也没有 type");
        }
        if (!ConditionSpec.TYPES.contains(type)) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 effect.condTree.type 未知: " + type
                            + "，合法取值 " + ConditionSpec.TYPES);
        }
        String target = blankToNull(c.target());
        if (target == null) {
            target = ConditionSpec.TGT_SELF;
        }
        if (!ConditionSpec.TARGETS.contains(target)) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 effect.condTree.target 非法: " + target
                            + "，合法取值 " + ConditionSpec.TARGETS);
        }
        String state = blankToNull(c.state());
        if (ConditionSpec.HAS_STATE.equals(type)
                && (state == null || !BuffSpec.STATES.contains(state))) {
            throw new IllegalArgumentException(
                    "技能 " + skillId + " 的 effect.condTree.state 非法: " + state
                            + "，合法取值 " + BuffSpec.STATES);
        }
        return new ConditionSpec(type, target,
                c.value() == null ? 0L : c.value(),
                c.buffId() == null ? 0 : c.buffId(),
                c.camp() == null ? 0 : c.camp(),
                state);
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
        int type = buffType(d);
        if (d.rounds() <= 0) {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 的 rounds 必须为正，实际 " + d.rounds()
                            + "（rounds=0 的 buff 挂上就等于没挂）");
        }
        List<BuffSpec.Modifier> modifiers = convertModifiers(d);
        List<String> states = convertStates(d);
        BuffSpec.Tick tick = convertTick(d);
        // 老写法（只有 attr + value）本身也是一种属性修正，不能被当成空动作。
        if (modifiers.isEmpty() && states.isEmpty() && tick == null
                && blankToNull(d.attr()) == null) {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 不产生任何效果"
                            + "（属性修正、状态标记、tick 三者至少要有一项）");
        }
        String dotSchool = blankToNull(d.dotSchool());
        if (dotSchool != null && !BuffSpec.DOT_SCHOOLS.contains(dotSchool)) {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 的 dotSchool 非法: " + dotSchool
                            + "，合法取值 " + BuffSpec.DOT_SCHOOLS);
        }
        String refreshPolicy = blankToNull(d.refreshPolicy());
        if (refreshPolicy == null) {
            refreshPolicy = BuffSpec.R_MAX;
        }
        if (!BuffSpec.REFRESH_POLICIES.contains(refreshPolicy)) {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 的 refreshPolicy 非法: " + refreshPolicy
                            + "，合法取值 " + BuffSpec.REFRESH_POLICIES);
        }
        int maxStacks = d.maxStacks() == null
                ? (d.stackable() ? MAX_STACKS_DEFAULT : MAX_STACKS_NON_STACKABLE)
                : d.maxStacks();
        if (maxStacks < 1) {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 的 maxStacks 必须 >= 1，实际 " + maxStacks);
        }
        Legacy legacy = legacyPair(d, modifiers);
        return new BuffSpec(d.id(), type, legacy.attr(),
                legacy.value(), d.rounds(), d.stackable(), d.dispelable(),
                maxStacks, refreshPolicy, modifiers, states, tick, dotSchool,
                d.guardTargetId() == null ? -1L : d.guardTargetId(),
                d.absorbPct() == null ? 0L : d.absorbPct(),
                d.blockRate() == null ? 0L : d.blockRate(),
                d.blockPct() == null ? 0L : d.blockPct(),
                d.eatPct() == null ? 0L : d.eatPct(),
                d.wakeChance() == null ? 0L : d.wakeChance());
    }

    /** buff 的正负：只有 BUFF / DEBUFF 两种，拼错必须在启动期失败。 */
    private static int buffType(BuffDef d) {
        if ("BUFF".equals(d.type())) {
            return BuffSpec.T_BUFF;
        }
        if ("DEBUFF".equals(d.type())) {
            return BuffSpec.T_DEBUFF;
        }
        throw new IllegalArgumentException(
                "buff " + d.id() + " 的 type 非法: " + d.type() + "（只能是 BUFF / DEBUFF）");
    }

    /**
     * 属性修正列表。
     *
     * <p>为空 = 老口径（{@code attr} + {@code value}），由 {@link BuffSpec#effectiveModifiers()}
     * 兜成一条 FLAT。写了 modifiers 就以它为准。
     */
    private static List<BuffSpec.Modifier> convertModifiers(BuffDef d) {
        if (d.modifiers() == null || d.modifiers().isEmpty()) {
            // 老写法：只有 attr + value；由 BuffSpec.effectiveModifiers() 兜成一条 FLAT。
            // attr 也不填不算错——纯状态 buff（眩晕 / 嘲讽）与 DOT / HOT buff 本来就没有属性修正，
            // "这条 buff 有没有效果"由 toBuffSpec 的空动作检查统一判定。
            if (blankToNull(d.attr()) != null && !BuffSpec.ATTRS.contains(d.attr())) {
                throw new IllegalArgumentException(
                        "buff " + d.id() + " 的 attr 非法: " + d.attr()
                                + "，合法取值 " + BuffSpec.ATTRS
                                + "（拼错却静默当 0，玩家只会看到「这个 buff 没效果」）");
            }
            return List.of();
        }
        List<BuffSpec.Modifier> out = new ArrayList<>();
        for (BuffDef.Modifier m : d.modifiers()) {
            if (m == null) {
                throw new IllegalArgumentException("buff " + d.id() + " 的 modifiers 里有空条目");
            }
            if (blankToNull(m.attr()) == null) {
                throw new IllegalArgumentException("buff " + d.id() + " 的 modifiers[].attr 不能为空");
            }
            if (!BuffSpec.ATTRS.contains(m.attr())) {
                throw new IllegalArgumentException(
                        "buff " + d.id() + " 的 modifiers[].attr 非法: " + m.attr()
                                + "，合法取值 " + BuffSpec.ATTRS
                                + "（大小写敏感：写 ATK 会静默不生效）");
            }
            String mode = blankToNull(m.mode());
            if (mode == null) {
                throw new IllegalArgumentException(
                        "buff " + d.id() + " 的 modifiers[].mode 不能为空，合法取值 "
                                + BuffSpec.MODIFIER_MODES);
            }
            if (!BuffSpec.MODIFIER_MODES.contains(mode)) {
                throw new IllegalArgumentException(
                        "buff " + d.id() + " 的 modifiers[].mode 非法: " + mode
                                + "，合法取值 " + BuffSpec.MODIFIER_MODES);
            }
            out.add(new BuffSpec.Modifier(m.attr(), mode, m.value()));
        }
        return out;
    }

    /** 状态标记列表（12 种白名单）。 */
    private static List<String> convertStates(BuffDef d) {
        if (d.states().isEmpty()) {
            return List.of();
        }
        List<String> out = new ArrayList<>();
        for (String s : d.states()) {
            if (blankToNull(s) == null) {
                throw new IllegalArgumentException("buff " + d.id() + " 的 state 里有空条目");
            }
            if (!BuffSpec.STATES.contains(s)) {
                throw new IllegalArgumentException(
                        "buff " + d.id() + " 的 state 非法: " + s
                                + "，合法取值 " + BuffSpec.STATES);
            }
            if (!out.contains(s)) {
                out.add(s);
            }
        }
        return out;
    }

    /** tick（DOT / HOT）：时机必须合法。 */
    private static BuffSpec.Tick convertTick(BuffDef d) {
        if (d.tick() == null) {
            return null;
        }
        String onRound = blankToNull(d.tick().onRound());
        if (onRound == null) {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 的 tick.onRound 不能为空，合法取值 " + BuffSpec.TICK_TIMES);
        }
        if (!BuffSpec.TICK_TIMES.contains(onRound)) {
            throw new IllegalArgumentException(
                    "buff " + d.id() + " 的 tick.onRound 非法: " + onRound
                            + "，合法取值 " + BuffSpec.TICK_TIMES);
        }
        return new BuffSpec.Tick(d.tick().effectId(), onRound,
                d.tick().canCrit() != null && d.tick().canCrit());
    }

    /**
     * 老口径字段（{@code attr} + {@code value}）的取值。
     *
     * <p>它是 <b>v1 读数路径</b>的兜底：{@code StatResolver.bonusOf} 只读这两个字段，
     * 兼容模式下必须与迁移前逐位相同，所以迁移后的老 buff 仍然把它填成原值。
     *
     * <p>取值规则：
     * <ul>
     *   <li>有一条 FLAT 修正且属性在 v1 的 5 个槽内 → 取那条 FLAT；</li>
     *   <li>JSON 里写了 attr/value → 取它，但必须与上面那条 FLAT 一致（两份数据打架要失败）；</li>
     *   <li>都不成立 → 取 {@code ("atk", 0)}：v1 读数路径读不到这条 buff 的任何加成，
     *       等价于「v1 不支持这种修正」，而不是让老路径抛"未知 buff attr"。</li>
     * </ul>
     *
     * @return {@code [attr, value]}，attr 为 null 表示未指定
     */
    private static Legacy legacyPair(BuffDef d, List<BuffSpec.Modifier> modifiers) {
        BuffSpec.Modifier flat = null;
        int flatCount = 0;
        for (BuffSpec.Modifier m : modifiers) {
            if (BuffSpec.M_FLAT.equals(m.mode)) {
                flat = m;
                flatCount++;
            }
        }
        String jsonAttr = blankToNull(d.attr());
        if (flatCount == 1 && LEGACY_ATTRS.contains(flat.attr)) {
            if (jsonAttr != null && (!jsonAttr.equals(flat.attr) || d.value() != flat.value)) {
                throw new IllegalArgumentException(
                        "buff " + d.id() + " 的 attr/value 与 modifiers 不一致: "
                                + "attr=" + jsonAttr + ", value=" + d.value()
                                + "，但 modifiers 写的是 " + flat.attr + "=" + flat.value
                                + "（同一件事写两遍却不一样，改表的人必须知道以哪份为准）");
            }
            return new Legacy(flat.attr, flat.value);
        }
        if (jsonAttr != null) {
            if (!BuffSpec.ATTRS.contains(jsonAttr)) {
                throw new IllegalArgumentException(
                        "buff " + d.id() + " 的 attr 非法: " + jsonAttr
                                + "，合法取值 " + BuffSpec.ATTRS);
            }
            return new Legacy(jsonAttr, d.value());
        }
        return new Legacy(BuffSpec.A_ATK, 0L);
    }

    /** 老口径字段（v1 读数路径读的那两个）。 */
    private record Legacy(String attr, long value) {
    }
}
