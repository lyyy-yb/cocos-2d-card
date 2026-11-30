package com.game.config;

import java.util.List;
import java.util.Set;

/**
 * 武将定义（配置表 role.json 的一行）。
 *
 * <p>用 record：配置是只读的，构造完就不该被业务代码改。
 *
 * <p>字段口径对齐总计划 v1.5 与 {@code 02_数据模型与数值.md} §4.1：
 * <ul>
 *   <li>{@code profession} 四职业：WARRIOR 武将 / STRATEGIST 谋士 / SUPPORT 辅助 / GUARD 护卫。
 *       原来的 TANK/DPS/SUPPORT/ASSASSIN 是套用别的游戏留下的通用分类，
 *       与本项目的「武将/谋士/辅助/护卫 + 伤害类型」口径不是一回事，已废弃。</li>
 *   <li>{@code camp} 五阵营：WEI / SHU / WU / GOD / DEMON，{@code ANY} 表示由玩家选择
 *       （魂卡与君主卡）。**没有第六个"群"阵营**——群雄人物只出 GOD / DEMON / SOUL 版本。</li>
 *   <li>{@code skills} 固定 4 槽，槽位下标即装配位置，君主习技按来源槽位归类。</li>
 *   <li>{@code roleType} 分两套口径：{@link #TYPE_HERO} 是进卡池的武将卡，
 *       {@link #TYPE_LORD} 是君主模板行（每职业一行，共 4 行，见 02 §4.2）。</li>
 * </ul>
 *
 * <p>防御已按待拍板 #17 拆成 {@code pdef} 物防 / {@code mdef} 法防（02 §2.1）。
 * 本次拆分是**数值等价**的（pdef = mdef = 原 def），因此战斗结果与拆分前逐字节一致，
 * 跨语言对拍的 checksum 不变——这是「重构没顺手改坏别的东西」的证据。
 * 物法防的配平（护卫偏物防、法师偏法防）留到下一轮单独做，
 * 那时 checksum 会变，而且变化是预期内的，不会和重构 bug 混在一起。
 *
 * <p>{@code historyTag} 与 {@code alignment} 为必填，见总计划 §9 人物规范：
 * 历史三国题材下，「正史/演义/虚构」的标注与人物的定位标签是硬要求，
 * 不是可选的美术备注。
 *
 * <p>{@code nameTerm} / {@code bioTerm} 是词条 id，文案在 {@code term.json}。
 * 这里**不存任何字面量文案**——校验器会扫描所有字符串字段，命中中日韩字符即报错。
 */
public record RoleDef(
        int id,
        /**
         * 指向 {@code person.json} 的人物 id。
         *
         * <p><b>君主模板行为 0</b>（2026-10-15 拍板）：4 行 LORD 是「职业模板」，
         * 不是某个具体人物的卡，硬塞给某个人物会把模板和人物搅在一起，
         * 所以用 0 占位，校验器显式排除该值。
         */
        int personId,
        /** 卡牌版本：BASE / GOD / DEMON / SOUL。同一 personId 下不得重复。 */
        String version,
        /**
         * 君主模板行的显示名词条，<b>只有 LORD 行用</b>；武将卡必须为 {@link #NO_TERM}。
         *
         * <p>为什么它还留在 role 表上：拆表把人物名挪去了 {@code person.json}，
         * 但 4 行君主模板**不是任何人物**，它的「君主·辅助」是模板自己的名字，
         * 客户端选职业时就要显示它（02 §4.1）。删掉就变成客户端硬编码文案，
         * 那是铁律 8；硬塞给某个人物又会让人物与模板搅在一起。
         *
         * <p>所以这里立的是一条<b>互斥</b>口径，而不是「多一个真相」：
         * HERO 行的这两个字段必须为 0，名字一律走 person；
         * LORD 行必须填，且只能填自己。校验器双向都拦。
         */
        int nameTerm,
        /** 君主模板行的说明词条，同样<b>只有 LORD 行用</b>，武将卡必须为 {@link #NO_TERM}。 */
        int bioTerm,
        String roleType,
        int rarity,
        String camp,
        String profession,
        String historyTag,
        Stats base,
        List<Integer> skills,
        int pointsPerLevel,
        PointValue pointValue,
        String rarityColor,
        Art art) {

    /** 词条位留空。武将卡不自己存名字，所以这里必须填 0 而不是随便填一个。 */
    public static final int NO_TERM = 0;

    /** 允许的出处标注。 */
    public static final Set<String> ALLOWED_HISTORY_TAGS = Set.of("正史", "演义", "虚构");

    /** 允许的定位标签。后续扩充时改这里，同时更新设计文档。 */
    public static final Set<String> ALLOWED_ALIGNMENTS = Set.of(
            "武圣", "万人敌", "常胜将军", "卧龙", "雄", "硬骨", "隐忍", "飞将", "闭月", "神医", "君主");

    /** 四职业。君主模板行按职业各一行，取用时走同一套枚举。 */
    public static final Set<String> PROFESSIONS =
            Set.of("WARRIOR", "STRATEGIST", "SUPPORT", "GUARD");

    /** 五阵营 + ANY（魂卡 / 君主卡由玩家选择所属）。 */
    public static final Set<String> CAMPS =
            Set.of("WEI", "SHU", "WU", "GOD", "DEMON", "ANY");

    /** 固定 4 技能槽（总计划 §2.6 决策 13）。 */
    public static final int SKILL_SLOTS = 4;

    /** 普通武将卡：进卡池、可抽、可养成。 */
    public static final String TYPE_HERO = "HERO";

    /**
     * 君主模板行：每个职业一行，共 4 行。
     *
     * <p>君主卡**不是**卡池里的卡，它没有星级、没有自带技能，属性完全由
     * 「职业模板 + 链接卡的等级 + 潜能点 + 装备」算出。所以它的字段口径与
     * 武将卡差异很大（{@code rarity=0}、{@code camp=ANY}、{@code skills} 全 0），
     * 校验器必须按 {@link #roleType} <b>分成两套规则</b>，而不是套用同一套。
     */
    public static final String TYPE_LORD = "LORD";

    // ---- 卡牌版本（02 §4.1）

    /** 基础版：按人物本身的出处标 historyTag。 */
    public static final String V_BASE = "BASE";
    /** 神版：historyTag 必须为"虚构"。 */
    public static final String V_GOD = "GOD";
    /** 魔版：historyTag 必须为"虚构"。 */
    public static final String V_DEMON = "DEMON";
    /** 魂版：historyTag 必须为"虚构"，且 camp 必须为 ANY。 */
    public static final String V_SOUL = "SOUL";

    public static final Set<String> VERSIONS = Set.of(V_BASE, V_GOD, V_DEMON, V_SOUL);

    /**
     * 非基础版本：这些版本的人物性格不颠覆，所以历史出处一律标"虚构"
     * （总计划 §8 第 3 条）。校验器据此强制 historyTag。
     */
    public static final Set<String> FICTIONAL_VERSIONS = Set.of(V_GOD, V_DEMON, V_SOUL);

    /**
     * 怪物行：关卡里的原创小兵（黄巾兵、董卓军士卒……，00 §8 第 3 条「原创小兵标虚构」）。
     *
     * <p>它<b>不是人物</b>（没有 person、不进图鉴），<b>不进卡池</b>，只被 {@code stage.monsters} 引用。
     * 名字与君主模板一样自己带 {@code nameTerm}。名将当 Boss（虎牢关吕布）直接引用 HERO 行，不另建怪物。
     */
    public static final String TYPE_MONSTER = "MONSTER";

    /** 君主模板行与怪物行用的 personId 占位值。校验器显式排除。 */
    public static final int NO_PERSON = 0;

    /** roleType 的全部合法取值。 */
    public static final Set<String> ROLE_TYPES = Set.of(TYPE_HERO, TYPE_LORD, TYPE_MONSTER);

    public boolean isLord() {
        return TYPE_LORD.equals(roleType);
    }

    public boolean isHero() {
        return TYPE_HERO.equals(roleType);
    }

    public boolean isMonster() {
        return TYPE_MONSTER.equals(roleType);
    }

    /**
     * 君主模板唯一标识：{@code LORD_<职业>}。
     *
     * <p>玩家选职业 → 建君主卡时用它反查 role.json 拿模板行，
     * 存进 {@code player_lord.look_id}。这样「选职业」不需要在代码里硬编码 roleId。
     */
    public String lordLookId() {
        return "LORD_" + profession;
    }

    /**
     * 该职业的伤害类型（待拍板 #17）：武将与护卫打物理，谋士与辅助打法术。
     *
     * <p>这是职业级的默认口径，**技能自己的 {@code damageType} 优先**——
     * 同一张卡完全可能出现「武将卡带法术技能」，所以引擎读的是技能字段，
     * 这个方法只用于没有写技能口径时的兜底与配置自检。
     */
    public String defaultDamageType() {
        return ("WARRIOR".equals(profession) || "GUARD".equals(profession))
                ? "PHYSICAL" : "MAGIC";
    }

    public record Stats(long hp, long atk, long pdef, long mdef, long spd) {

        /** 全零属性（没有加成时用）。 */
        public static final Stats ZERO = new Stats(0, 0, 0, 0, 0);

        /**
         * 逐项相加。
         *
         * <p>装备与套装加成走这里：它们是<b>加法</b>，不进等级成长乘区——
         * 放进乘区会让高等级卡的装备收益被稀释，玩家看不出值不值。
         */
        public Stats plus(Stats other) {
            if (other == null) {
                return this;
            }
            return new Stats(hp + other.hp(), atk + other.atk(),
                    pdef + other.pdef(), mdef + other.mdef(), spd + other.spd());
        }
    }

    /**
     * 潜能点单价（仅君主模板行用）。
     *
     * <p>君主卡无星级，用潜能点代替：每升 1 级得 {@code pointsPerLevel} 点，
     * 每点按这里的单价折算到属性。洗点即在这四项之间重新分配。
     *
     * <p><b>战力上限约束</b>（02 §4.2）：同等级、同突破、同装备下，
     * 君主卡任意加点与技能组合的战力 <b>≤ 同职业满星卡</b>——潜能点是自由度，
     * 不是数值特权。M2 用模拟器批量验证。
     */
    public record PointValue(long hp, long atk, long pdef, long mdef, long spd) {
    }

    /**
     * @param placeholder true 表示当前用占位资源。客户端**不得**据此产生任何逻辑分支，
     *                    它只用于排查「这张图为什么还是色块」以及美术就绪后的核对。
     */
    public record Art(String icon, String battle, boolean placeholder) {
    }

    /**
     * 按等级计算属性，曲线见 {@link GrowthCurve}（02 §2.5）。曲线参数在 const 表，
     * 所以这里必须传进来——业务代码走 {@link SharedConfig#statsAt}。
     *
     * <p>防御已拆成 {@code pdef} 物防 / {@code mdef} 法防（02 §2.1）：
     * 打哪种防御由**技能的伤害类型**决定，不由这张卡的职业决定——
     * 同一张武将卡完全可能带一个法术技能。职业只提供默认口径，供配表自检用。
     */
    public Stats statsAt(int level, GrowthCurve curve) {
        return curve.statsAt(base, level);
    }
}
