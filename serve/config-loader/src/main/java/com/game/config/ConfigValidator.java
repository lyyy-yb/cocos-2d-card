package com.game.config;

import com.game.sim.BuffSpec;
import com.game.sim.ConditionSpec;
import com.game.sim.SkillSpec;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Pattern;

/**
 * 配置校验器：只管规则，不管 IO。
 *
 * <p>和 {@link ConfigLoader} 分开是有意的——校验规则要能被单测直接调用，
 * 不必先造一份临时文件。之前的写法把 validate 做成 loader 的私有方法，
 * 测它就得上反射，那是设计被测试逼歪了的信号。
 *
 * <p>五条约定：
 * <ol>
 *   <li>返回**全部**错误，不在第一个错误处中断——改一次表能看全所有问题。</li>
 *   <li>不做任何默认值兜底。配置错了就是错了。</li>
 *   <li>规则只引用「表与表之间的关系」（角色引用的技能是否存在、技能引用的 buff 是否存在），
 *       涉及业务口径的规则归数值文档，这里只做结构性硬约束。</li>
 *   <li>文案只允许出现在 term.json，数值表里出现字面量文案即报错（铁律 8）。</li>
 *   <li>术语引用必须能解析，且用对类型：描述词条不能塞进名字位。</li>
 * </ol>
 */
public final class ConfigValidator {

    /** 警告走日志：加载器只拦错误，警告不拦启动，但得让人看见。 */
    private static final System.Logger LOG = System.getLogger(ConfigValidator.class.getName());

    /** 技能类型：给玩家看的分类。ATTACK 只允许出现在引擎内置技能上。 */
    private static final Set<String> SKILL_TYPES = Set.of("ACTIVE", "PASSIVE", "ATTACK");
    private static final Set<String> BUFF_TYPES = Set.of("BUFF", "DEBUFF");

    /**
     * 伤害类型（待拍板 #17）：物理打物防，法术打法防。写在技能上。
     *
     * <p>技能级只认这两个：引擎按<b>技能级</b> damageType 决定打哪面防，
     * 这里多放一个值，"打哪面防"就成了两义。真实伤害走<b>效果级</b>的
     * {@code effects[].damageType = "TRUE"} 或 {@code trueDamage}，不影响技能级的选择。
     */
    private static final Set<String> DAMAGE_TYPES = Set.of("PHYSICAL", "MAGIC");

    /**
     * 效果级伤害类型：多一个 TRUE（真实伤害，无视防御与护盾）。
     *
     * <p>它只写在 {@code effects[]} 上，是效果级覆盖，不改技能级的"打哪面防"。
     */
    private static final Set<String> EFFECT_DAMAGE_TYPES = Set.of("PHYSICAL", "MAGIC", "TRUE");

    /**
     * 九宫格目标类型（01 §3.3），与引擎 {@code SkillSpec.TARGET_TYPES} 保持一致——
     * 这里放行而引擎没实现的取值，会变成"启动正常、开打即崩"（game-server 的
     * {@code SkillAssembler} 另有一道装配期检查兜底）。
     *
     * <p>{@code ENEMY_ROW} 不在其中：「行」在九宫格里有歧义（横向一行还是纵向一列），
     * 01 号文档已判定为旧值并要求 M1 统一成 {@code ENEMY_FRONT_RANK}，这里显式拦掉。
     */
    private static final List<String> TARGET_TYPES = SkillSpec.TARGET_TYPES;

    /**
     * 触发事件（02 §4.2，v2 扩到 15 种）。主动与被动共用一套，引擎只认这个。
     *
     * <p>{@code ON_HIT} 是 {@code ON_DEAL_DAMAGE} 的旧名（别名），仍放行但给 WARN。
     */
    private static final List<String> TRIGGER_EVENTS = SkillSpec.TRIGGERS;

    /**
     * 效果类型（v2 的 10 种 + {@code BUFF / DEBUFF} 两个旧名）。
     *
     * <p>旧名仍放行但给 WARN：新配置一律写 {@code ADD_BUFF}，正负由 buff 行的 type 决定。
     */
    private static final List<String> EFFECT_TYPES = SkillSpec.EFFECT_TYPES;

    /** 单技能效果数上限（04 §2.4）。数组本身无上限，但客户端表现放不下更多。 */
    private static final int MAX_EFFECTS_PER_SKILL = 12;

    /** 常量 key 命名：小写字母与数字，段用点分隔。 */
    private static final Pattern KEY_PATTERN = Pattern.compile("[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+");

    /**
     * 数值表里允许出现的「非 ASCII 枚举值」白名单。
     *
     * <p>只有出处标注与人物定位标签是中文——它们是受控枚举（一共 13 个值），
     * 校验器逐一核对，不是自由文案。除此之外，数值表里任何中日韩字符都视为
     * 「文案写错地方了」，直接报错。
     */
    private static final Set<String> ALLOWED_CJK_VALUES;

    static {
        Set<String> s = new LinkedHashSet<>(RoleDef.ALLOWED_HISTORY_TAGS);
        s.addAll(RoleDef.ALLOWED_ALIGNMENTS);
        ALLOWED_CJK_VALUES = Set.copyOf(s);
    }

    /**
     * 校验结果：<b>错误</b>与<b>警告</b>分开。
     *
     * <p>分开的理由：警告是"这版配置还能用，但这里该改"（比如旧名 {@code ON_HIT} /
     * {@code BUFF}），错误是"这份配置不能上线"。把两者混在一个列表里，
     * 加载器就只能把警告也当成致命问题——于是大家索性不报警告。
     */
    public static final class Result {
        private final List<String> errors;
        private final List<String> warnings;

        Result(List<String> errors, List<String> warnings) {
            this.errors = List.copyOf(errors);
            this.warnings = List.copyOf(warnings);
        }

        /** 错误列表，空列表代表校验通过。 */
        public List<String> errors() {
            return errors;
        }

        /** 警告列表，空列表代表没有待迁移的旧写法。 */
        public List<String> warnings() {
            return warnings;
        }
    }

    /**
     * 返回错误列表，空列表代表校验通过。{@code version} 可为 null（跳过行数核对）。
     *
     * <p>警告会打到日志里：加载器只认错误，警告不拦启动，但得让人看见。
     */
    public List<String> validate(SharedConfig cfg, ConfigVersion version) {
        Result result = validateAll(cfg, version);
        for (String w : result.warnings()) {
            LOG.log(System.Logger.Level.WARNING, "配置表警告：{0}", w);
        }
        return result.errors();
    }

    /** 只要警告（例如想知道"还有哪些旧写法待迁移"）。 */
    public List<String> warnings(SharedConfig cfg) {
        return validateAll(cfg, null).warnings();
    }

    /**
     * 完整校验：一次跑完，错误与警告都收齐。
     *
     * <p>{@code version} 可为 null（跳过行数核对）。
     */
    public Result validateAll(SharedConfig cfg, ConfigVersion version) {
        List<String> errors = new ArrayList<>();
        List<String> warnings = new ArrayList<>();

        if (cfg.configVersion() == null || cfg.configVersion().isBlank()) {
            errors.add("version.json: configVersion 不能为空");
        }
        validateVersionFields(errors, version);

        checkRowCount(errors, version, "role", cfg.roles().size());
        checkRowCount(errors, version, "skill", cfg.skills().size());
        checkRowCount(errors, version, "buff", cfg.buffs().size());
        checkRowCount(errors, version, "term", cfg.terms().size());
        checkRowCount(errors, version, "const", cfg.consts().size());
        checkRowCount(errors, version, "camp", cfg.camps().size());
        checkRowCount(errors, version, "person", cfg.persons().size());
        checkRowCount(errors, version, "chapter", cfg.chapters().size());
        checkRowCount(errors, version, "stage", cfg.stages().size());
        checkRowCount(errors, version, "drop", cfg.drops().size());
        checkRowCount(errors, version, "item", cfg.items().size());
        checkRowCount(errors, version, "gacha", cfg.gachas().size());
        checkRowCount(errors, version, "task", cfg.tasks().size());
        checkRowCount(errors, version, "guide", cfg.guides().size());

        validateConsts(errors, cfg);
        validateTerms(errors, cfg);
        validateBuffs(errors, warnings, cfg);
        validateSkills(errors, warnings, cfg);
        validatePersons(errors, cfg);
        validateRoles(errors, cfg);
        validateGrowthCurve(errors, cfg);
        validateCamps(errors, cfg);
        validateDrops(errors, cfg);
        validateItems(errors, cfg);
        validateCardGrowth(errors, cfg);
        validateEquipment(errors, warnings, cfg);
        validateChapters(errors, cfg);
        validateStages(errors, cfg);
        validateGachas(errors, cfg);
        validateTasks(errors, cfg);
        validateGuides(errors, cfg);

        if (cfg.roles().isEmpty()) {
            errors.add("role.json: 至少要有 1 个武将");
        }
        return new Result(errors, warnings);
    }

    /**
     * 版本字段自身的一致性。
     *
     * <p>{@code minClientVersion > clientVersion} 是典型的「改错了」：客户端资源包
     * 版本比服务端要求的最低版本还低，说明这两个值填反了，直接报错而不是照着执行。
     */
    private void validateVersionFields(List<String> errors, ConfigVersion v) {
        if (v == null) {
            return;
        }
        if (v.clientVersion() == null || v.clientVersion().isBlank()) {
            errors.add("version.json: clientVersion 不能为空");
        }
        if (v.minClientVersion() == null || v.minClientVersion().isBlank()) {
            errors.add("version.json: minClientVersion 不能为空");
        }
        if (v.sqlVersion() < 0) {
            errors.add("version.json: sqlVersion 不能为负");
        }
        if (isBlank(v.clientVersion()) || isBlank(v.minClientVersion())) {
            return;
        }
        int cmp = compareVersions(v.minClientVersion(), v.clientVersion());
        if (cmp > 0) {
            errors.add("version.json: minClientVersion=" + v.minClientVersion()
                    + " 高于 clientVersion=" + v.clientVersion()
                    + "，两者填反了：服务端不可能要求比现有资源包更高的版本");
        }
    }

    /**
     * 语义化版本比较，只支持 {@code x.y.z} 数字段。返回负/零/正表示 a 小于/等于/大于 b。
     *
     * <p>段数不同时按 0 补齐，所以 {@code 1.0} 与 {@code 1.0.0} 相等。
     * 段不是数字时抛异常而不是猜——版本号写错就该炸在启动期。
     */
    static int compareVersions(String a, String b) {
        String[] pa = a.split("\\.");
        String[] pb = b.split("\\.");
        int n = Math.max(pa.length, pb.length);
        for (int i = 0; i < n; i++) {
            int va = i < pa.length ? parseSegment(pa[i], a) : 0;
            int vb = i < pb.length ? parseSegment(pb[i], b) : 0;
            if (va != vb) {
                return Integer.compare(va, vb);
            }
        }
        return 0;
    }

    private static int parseSegment(String seg, String whole) {
        try {
            return Integer.parseInt(seg.trim());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("版本号 " + whole + " 的段 '" + seg + "' 不是数字");
        }
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private void checkRowCount(List<String> errors, ConfigVersion version,
                               String table, int actual) {
        if (version == null || version.tables() == null
                || !version.tables().containsKey(table)) {
            return;
        }
        int declared = version.tables().get(table).rows();
        if (declared != actual) {
            errors.add("version.json: 表 " + table + " 声明 " + declared
                    + " 行，实际 " + actual + " 行，导表结果不完整");
        }
    }

    /**
     * 白名单判断，必须对 null 安全。
     *
     * <p>{@code Set.of(...)} 创建的不可变集合在 {@code contains(null)} 时是<b>抛 NPE</b>，
     * 不是返回 false。配置里真的缺字段时，这会让校验器自己崩掉、
     * 报出一句看不懂的栈，而不是「historyTag 缺失」这样能直接改表的错误。
     * 校验器的职责就是在坏数据面前稳定地给出可执行的提示，它自己不能是坏数据受害者。
     */
    private static boolean oneOf(Collection<String> allowed, String value) {
        return value != null && !value.isBlank() && allowed.contains(value);
    }

    /** 数值表里是否混进了字面量文案（铁律 8）。 */
    private static boolean hasCjk(String s) {
        if (s == null) {
            return false;
        }
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if ((c >= 0x4E00 && c <= 0x9FFF)      // CJK 统一表意文字
                    || (c >= 0x3400 && c <= 0x4DBF)   // 扩展 A
                    || (c >= 0x3040 && c <= 0x30FF)) { // 假名（防日文文案混进来）
                return true;
            }
        }
        return false;
    }

    private static void checkNoLiteralText(List<String> errors, String at, String field, String value) {
        if (hasCjk(value) && !ALLOWED_CJK_VALUES.contains(value)) {
            errors.add(at + ": 字段 " + field + " 出现了字面量文案 \"" + value
                    + "\"。文案只允许写在 term.json，数值表里请改用对应的 *Term 词条 id"
                    + "（受控的中文枚举只有出处标注与人物定位标签）");
        }
    }

    /**
     * 常量表校验。
     *
     * <p>key 命名与 {@code desc} 非空都强制：常量是「写一次、看很久」的东西，
     * 没有说明的常量半年后没人敢改，只能绕着走。
     */
    private void validateConsts(List<String> errors, SharedConfig cfg) {
        for (ConstDef c : cfg.consts().values()) {
            String at = "const key=" + c.key();
            if (isBlank(c.key()) || !KEY_PATTERN.matcher(c.key()).matches()) {
                errors.add(at + ": key 必须是小写点分命名（如 battle.max_rounds）");
            }
            if (!oneOf(ConstDef.TYPES, c.type())) {
                errors.add(at + ": type 必须是 " + ConstDef.TYPES + "，实际 " + c.type());
            }
            if (c.value() < 0) {
                errors.add(at + ": value 不能为负");
            }
            if (isBlank(c.desc())) {
                errors.add(at + ": desc 不能为空。常量半年后没人敢改就是因为没写为什么是这个数");
            }
        }
    }

    /**
     * 等级成长曲线（02 §2.5）。
     *
     * <p>在这里把曲线真的建一遍，并把每张卡从 1 级算到满级：缺 key、指数不合理、
     * 满级溢出都在启动时炸，而不是在某个玩家升到 90 级那天炸。
     * const 表整张为空只出现在单测夹具里（线上有行数校验兜着），那时跳过。
     */
    private void validateGrowthCurve(List<String> errors, SharedConfig cfg) {
        if (cfg.consts().isEmpty()) {
            return;
        }
        GrowthCurve curve;
        try {
            int num = cfg.requireConstInt("growth.exp_num");
            int den = cfg.requireConstInt("growth.exp_den");
            // 指数限定在 [1, 2]：小于 1 是「前期陡后期平」，与设计相反；大于 2 后期会爆数值
            if (den <= 0 || num < den || num > 2 * den || den > 100) {
                errors.add("const growth.exp_num/exp_den: 指数必须在 1~2 之间且分母 ≤100，实际 "
                        + num + "/" + den);
                return;
            }
            for (String k : new String[] {"growth.k_hp", "growth.k_atk", "growth.k_pdef", "growth.k_mdef"}) {
                if (cfg.requireConst(k) <= 0) {
                    errors.add("const " + k + ": 必须为正，否则这项属性永远不随等级成长");
                }
            }
            curve = cfg.growthCurve();
        } catch (RuntimeException e) {
            errors.add("成长曲线（const growth.*）无法构造：" + e.getMessage());
            return;
        }
        for (RoleDef r : cfg.roles().values()) {
            if (r.base() == null) {
                continue;
            }
            try {
                RoleDef.Stats prev = r.statsAt(1, curve);
                for (int lv = 2; lv <= curve.maxLevel(); lv++) {
                    RoleDef.Stats s = r.statsAt(lv, curve);
                    if (s.hp() < prev.hp() || s.atk() < prev.atk() || s.pdef() < prev.pdef()
                            || s.mdef() < prev.mdef() || s.spd() < prev.spd()) {
                        errors.add("role id=" + r.id() + ": " + lv + " 级属性低于 " + (lv - 1) + " 级（成长曲线非单调）");
                        break;
                    }
                    prev = s;
                }
            } catch (ArithmeticException e) {
                errors.add("role id=" + r.id() + ": 满级属性溢出 long（base 或 growth.k_* 过大）");
            }
        }
    }

    private void validateTerms(List<String> errors, SharedConfig cfg) {
        if (cfg.terms().isEmpty()) {
            errors.add("term.json: 至少要有 1 条词条，文案不允许留在数值表里");
        }
        for (TermDef t : cfg.terms().values()) {
            String at = "term id=" + t.id();
            if (t.id() <= 0) {
                errors.add(at + ": id 必须为正数");
            }
            if (isBlank(t.zh())) {
                errors.add(at + ": zh 不能为空");
            }
            if (t.exZh() == null) {
                errors.add(at + ": exZh 不能为 null，没有内容就写空字符串");
            }
            if (!oneOf(TermDef.TYPES, t.type())) {
                errors.add(at + ": type 必须是 " + TermDef.TYPES + "，实际 " + t.type());
            }
            if ("PLOT".equals(t.type()) && !isBlank(t.zh())) {
                validatePlot(errors, at, t.zh());
            }
            if ("TASK_DESC".equals(t.type()) && t.zh() != null && t.zh().length() > TermDef.TASK_DESC_MAX_CHARS) {
                errors.add(at + ": 任务描述最多 " + TermDef.TASK_DESC_MAX_CHARS + " 字，实际 " + t.zh().length());
            }
        }
    }

    /**
     * 剧情对白的格式：一行一句「说话人：台词」。
     *
     * <p>客户端按全角冒号拆说话人和台词逐句播放；格式不对，玩家看到的就是一整段带冒号的乱文，
     * 所以在导表时拦，而不是等真机上看出来。
     */
    private void validatePlot(List<String> errors, String at, String zh) {
        String[] lines = zh.split("\n", -1);
        if (lines.length > TermDef.PLOT_MAX_LINES) {
            errors.add(at + ": 剧情对白最多 " + TermDef.PLOT_MAX_LINES + " 句，实际 " + lines.length);
        }
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            int colon = line.indexOf('：');
            if (colon <= 0 || colon == line.length() - 1) {
                errors.add(at + ": 第 " + (i + 1) + " 句不是「说话人：台词」格式：\"" + line + "\"");
                continue;
            }
            if (colon > TermDef.PLOT_MAX_SPEAKER) {
                errors.add(at + ": 第 " + (i + 1) + " 句说话人超过 " + TermDef.PLOT_MAX_SPEAKER + " 字");
            }
            if (line.length() - colon - 1 > TermDef.PLOT_MAX_LINE_CHARS) {
                errors.add(at + ": 第 " + (i + 1) + " 句台词超过 " + TermDef.PLOT_MAX_LINE_CHARS + " 字，一屏放不下");
            }
        }
    }

    /**
     * 功能开放表：功能码 / 页签合法且不重复、开放关卡存在，并且<b>主线任务不能要求一个还没开放的功能</b>——
     * 比如"招募 1 次"排在"通关第 3 关"之前，而招募要通关第 3 关才开放，玩家就会卡在一个做不了的任务上。
     */
    private void validateGuides(List<String> errors, SharedConfig cfg) {
        Set<String> features = new HashSet<>();
        Set<Integer> orders = new HashSet<>();
        for (GuideDef g : cfg.guides().values()) {
            String at = "guide id=" + g.id();
            if (!oneOf(GuideDef.FEATURES, g.feature())) {
                errors.add(at + ": feature 必须是 " + GuideDef.FEATURES + "，实际 " + g.feature());
            } else if (!features.add(g.feature())) {
                errors.add(at + ": feature=" + g.feature() + " 重复配置，开放条件会不确定");
            }
            if (!orders.add(g.order())) {
                errors.add(at + ": order=" + g.order() + " 重复，引导弹出顺序会不确定");
            }
            if (!oneOf(GuideDef.TABS, g.tab())) {
                errors.add(at + ": tab 必须是 " + GuideDef.TABS + "，实际 " + g.tab());
            }
            if (g.stageId() != StageDef.NONE && !cfg.stages().containsKey(g.stageId())) {
                errors.add(at + ": stageId=" + g.stageId() + " 不是存在的关卡（0 = 一开始就开放）");
            }
            checkTermRef(errors, at, "nameTerm", g.nameTerm(), "FEATURE_NAME", cfg);
            checkTermRef(errors, at, "descTerm", g.descTerm(), "GUIDE_DESC", cfg);
            TermDef desc = cfg.terms().get(g.descTerm());
            if (desc != null && desc.zh() != null && desc.zh().length() > GuideDef.DESC_MAX_CHARS) {
                errors.add(at + ": 引导说明最多 " + GuideDef.DESC_MAX_CHARS + " 字，实际 " + desc.zh().length());
            }
        }

        // 主线任务 × 功能开放：走到这个任务时，它要用的功能必须已经开放
        List<StageDef> order = cfg.stagesInOrder();
        int reached = -1;
        for (TaskDef t : cfg.mainTasks()) {
            String need = featureNeededBy(t);
            if (need != null) {
                GuideDef g = cfg.guideOf(need);
                int unlockAt = g == null || g.stageId() == StageDef.NONE ? -1 : indexOf(order, g.stageId());
                if (unlockAt > reached) {
                    errors.add("task id=" + t.id() + ": 需要功能 " + need + "，但它通关关卡 " + g.stageId()
                            + " 才开放，而主线走到这里时最远只要求通关到第 " + (reached + 1) + " 关");
                }
            }
            if (TaskDef.CLEAR_STAGE.equals(t.cond())) {
                reached = Math.max(reached, indexOf(order, t.target()));
            }
        }
    }

    /** 任务完成条件依赖的功能；不依赖返回 null。君主等级 1 级（初始）不需要升级功能。 */
    private static String featureNeededBy(TaskDef t) {
        return switch (t.cond()) {
            case TaskDef.LORD_LEVEL -> t.goal() > 1 ? GuideDef.UPGRADE : null;
            case TaskDef.GACHA_DRAWS -> GuideDef.GACHA;
            case TaskDef.IDLE_CLAIM -> GuideDef.IDLE;
            case TaskDef.SWEEP -> GuideDef.SWEEP;
            default -> null;
        };
    }

    private static int indexOf(List<StageDef> order, int stageId) {
        for (int i = 0; i < order.size(); i++) {
            if (order.get(i).id() == stageId) {
                return i;
            }
        }
        return Integer.MAX_VALUE;
    }

    /**
     * 任务表：主线 order 不重复、条件枚举合法、关卡 / 掉落 / 词条引用存在。
     *
     * <p>{@code CLEAR_STAGE} 的 goal 必须是 1：通关是"有 / 没有"，填 3 不会变成"通关 3 次"，只会永远完不成。
     */
    private void validateTasks(List<String> errors, SharedConfig cfg) {
        Set<Integer> mainOrders = new TreeSet<>();
        for (TaskDef t : cfg.tasks().values()) {
            String at = "task id=" + t.id();
            if (!oneOf(TaskDef.TYPES, t.type())) {
                errors.add(at + ": type 必须是 " + TaskDef.TYPES + "，实际 " + t.type());
            }
            if (TaskDef.TYPE_MAIN.equals(t.type()) && !mainOrders.add(t.order())) {
                errors.add(at + ": 主线 order=" + t.order() + " 重复，主线链的先后顺序会不确定");
            }
            checkTermRef(errors, at, "descTerm", t.descTerm(), "TASK_DESC", cfg);
            checkNoLiteralText(errors, at, "cond", t.cond());
            if (!oneOf(TaskDef.CONDS, t.cond())) {
                errors.add(at + ": cond 必须是 " + TaskDef.CONDS + "，实际 " + t.cond());
            } else if (TaskDef.CLEAR_STAGE.equals(t.cond())) {
                if (!cfg.stages().containsKey(t.target())) {
                    errors.add(at + ": CLEAR_STAGE 的 target=" + t.target() + " 不是存在的关卡");
                }
                if (t.goal() != 1) {
                    errors.add(at + ": CLEAR_STAGE 的 goal 必须是 1，实际 " + t.goal());
                }
            } else {
                if (t.target() != 0) {
                    errors.add(at + ": " + t.cond() + " 不用 target，必须填 0，实际 " + t.target());
                }
                if (t.goal() <= 0) {
                    errors.add(at + ": goal 必须为正数，实际 " + t.goal());
                }
            }
            if (!cfg.drops().containsKey(t.dropId())) {
                errors.add(at + ": dropId=" + t.dropId() + " 在 drop.json 里不存在");
            }
        }
    }

    /** 词条引用必须存在，且类型要对得上——描述词条塞进名字位会让图鉴和技能面板错位。 */
    private void checkTermRef(List<String> errors, String at, String field,
                              int termId, String expectType, SharedConfig cfg) {
        if (termId <= 0) {
            errors.add(at + ": " + field + " 必须是正数的词条 id，实际 " + termId);
            return;
        }
        TermDef t = cfg.terms().get(termId);
        if (t == null) {
            errors.add(at + ": " + field + " 引用了不存在的词条 id=" + termId);
            return;
        }
        if (!expectType.equals(t.type())) {
            errors.add(at + ": " + field + " 应引用 " + expectType + " 类型词条，"
                    + "但 id=" + termId + " 的 type 是 " + t.type()
                    + "（\"" + t.text() + "\"）");
        }
    }

    private void validateBuffs(List<String> errors, List<String> warnings, SharedConfig cfg) {
        for (BuffDef b : cfg.buffs().values()) {
            String at = "buff id=" + b.id();
            if (b.id() <= 0) {
                errors.add(at + ": id 必须为正数");
            }
            checkTermRef(errors, at, "nameTerm", b.nameTerm(), "BUFF_NAME", cfg);
            checkTermRef(errors, at, "descTerm", b.descTerm(), "BUFF_DESC", cfg);
            checkNoLiteralText(errors, at, "type", b.type());
            checkNoLiteralText(errors, at, "attr", b.attr());
            checkNoLiteralText(errors, at, "target", b.target());
            if (!oneOf(BUFF_TYPES, b.type())) {
                errors.add(at + ": type 必须是 BUFF 或 DEBUFF，实际 " + b.type());
            }
            if (b.rounds() <= 0) {
                errors.add(at + ": rounds 必须为正数，增益/减益不能持续 0 回合");
            }
            validateBuffModifiers(errors, at, b);
            validateBuffStates(errors, at, b);
            validateBuffPolicy(errors, at, b);
            validateBuffTick(errors, at, b);
            if (!buffHasEffect(b)) {
                errors.add(at + ": 这个 buff 不产生任何效果（既没有非零属性修正，也没有状态标记，也没有 tick）");
            }
        }
    }

    /**
     * 属性修正表校验。
     *
     * <p>attr <b>大小写敏感</b>：写 {@code ATK} 而引擎认的是 {@code atk}，
     * 拼错的后果是"这个 buff 没效果"而不是报错——最难查的一类配置事故。
     */
    private void validateBuffModifiers(List<String> errors, String at, BuffDef b) {
        if (b.modifiers() == null || b.modifiers().isEmpty()) {
            // 老写法：只有 attr + value。attr 不填不算错——纯状态 buff 与 DOT / HOT buff
            // 本来就没有属性修正，"这条 buff 有没有效果"由 buffHasEffect 统一判定。
            if (!isBlank(b.attr()) && !BuffSpec.ATTRS.contains(b.attr())) {
                errors.add(at + ": attr 非法 " + b.attr() + "，合法取值 " + BuffSpec.ATTRS
                        + "（大小写敏感，写 ATK 会静默不生效）");
            }
            return;
        }
        for (int i = 0; i < b.modifiers().size(); i++) {
            BuffDef.Modifier m = b.modifiers().get(i);
            String mat = at + " modifiers[" + i + "]";
            if (m == null) {
                errors.add(mat + ": 空条目");
                continue;
            }
            if (isBlank(m.attr())) {
                errors.add(mat + ": attr 不能为空");
            } else if (!BuffSpec.ATTRS.contains(m.attr())) {
                errors.add(mat + ": attr 非法 " + m.attr() + "，合法取值 " + BuffSpec.ATTRS
                        + "（大小写敏感，写 ATK 会静默不生效）");
            }
            if (isBlank(m.mode())) {
                errors.add(mat + ": mode 不能为空，合法取值 " + BuffSpec.MODIFIER_MODES);
            } else if (!BuffSpec.MODIFIER_MODES.contains(m.mode())) {
                errors.add(mat + ": mode 非法 " + m.mode() + "，合法取值 " + BuffSpec.MODIFIER_MODES);
            }
        }
    }

    /** 状态标记校验（12 种白名单）。 */
    private void validateBuffStates(List<String> errors, String at, BuffDef b) {
        if (b.states().isEmpty()) {
            return;
        }
        for (int i = 0; i < b.states().size(); i++) {
            String s = b.states().get(i);
            if (isBlank(s)) {
                errors.add(at + " state[" + i + "]: 不能为空");
            } else if (!BuffSpec.STATES.contains(s)) {
                errors.add(at + " state[" + i + "]: 未知状态标记 " + s
                        + "，合法取值 " + BuffSpec.STATES);
            }
        }
    }

    /** 叠加策略与叠加上限。 */
    private void validateBuffPolicy(List<String> errors, String at, BuffDef b) {
        if (!isBlank(b.refreshPolicy()) && !BuffSpec.REFRESH_POLICIES.contains(b.refreshPolicy())) {
            errors.add(at + ": refreshPolicy 非法 " + b.refreshPolicy()
                    + "，合法取值 " + BuffSpec.REFRESH_POLICIES);
        }
        if (b.maxStacks() != null && b.maxStacks() < 1) {
            errors.add(at + ": maxStacks 必须 >= 1，实际 " + b.maxStacks());
        }
        if (b.maxStacks() != null && b.maxStacks() > 1 && !b.stackable()) {
            errors.add(at + ": stackable=false 却配了 maxStacks=" + b.maxStacks()
                    + "，不可叠的 buff 层数一律按 1 算，这条配置只会让人以为它能叠");
        }
        if (!isBlank(b.dotSchool()) && !BuffSpec.DOT_SCHOOLS.contains(b.dotSchool())) {
            errors.add(at + ": dotSchool 非法 " + b.dotSchool()
                    + "，合法取值 " + BuffSpec.DOT_SCHOOLS);
        }
    }

    /** tick（DOT / HOT）校验。 */
    private void validateBuffTick(List<String> errors, String at, BuffDef b) {
        if (b.tick() == null) {
            return;
        }
        if (isBlank(b.tick().onRound())) {
            errors.add(at + " tick.onRound: 不能为空，合法取值 " + BuffSpec.TICK_TIMES);
        } else if (!BuffSpec.TICK_TIMES.contains(b.tick().onRound())) {
            errors.add(at + " tick.onRound: 非法 " + b.tick().onRound()
                    + "，合法取值 " + BuffSpec.TICK_TIMES);
        }
        if (b.tick().effectId() <= 0) {
            errors.add(at + " tick.effectId: 必须为正数，实际 " + b.tick().effectId());
        }
    }

    /** 这条 buff 是否至少有一处实际效果。 */
    private static boolean buffHasEffect(BuffDef b) {
        if (b.modifiers() != null) {
            for (BuffDef.Modifier m : b.modifiers()) {
                if (m != null && m.value() != 0L) {
                    return true;
                }
            }
        }
        if (!b.states().isEmpty()) {
            return true;
        }
        if (b.tick() != null) {
            return true;
        }
        return b.value() != 0L;
    }

    private void validateSkills(List<String> errors, List<String> warnings, SharedConfig cfg) {
        for (SkillDef s : cfg.skills().values()) {
            String at = "skill id=" + s.id();
            if (s.id() <= 0) {
                errors.add(at + ": id 必须为正数");
            }
            checkTermRef(errors, at, "nameTerm", s.nameTerm(), "SKILL_NAME", cfg);
            checkTermRef(errors, at, "descTerm", s.descTerm(), "SKILL_DESC", cfg);
            checkNoLiteralText(errors, at, "slotType", s.slotType());
            checkNoLiteralText(errors, at, "damageType", s.damageType());
            checkNoLiteralText(errors, at, "targetType", s.targetType());
            if (!oneOf(SKILL_TYPES, s.slotType())) {
                errors.add(at + ": slotType 必须是 " + SKILL_TYPES + "，实际 " + s.slotType());
            }
            if (s.cooldown() < 0) {
                errors.add(at + ": cooldown 不能为负");
            }
            validateTrigger(errors, warnings, at, s);
            validateTarget(errors, at, s);

            if (s.cooldown() > 0 && s.builtIn()) {
                errors.add(at + ": 引擎内置技能不应有冷却回合");
            }
            if (s.energyCost() != null && s.energyCost() < 0) {
                errors.add(at + ": energyCost 不能为负，实际 " + s.energyCost());
            }

            if (s.effects() == null || s.effects().isEmpty()) {
                errors.add(at + ": effects 不能为空");
                continue;
            }
            if (s.effects().size() > MAX_EFFECTS_PER_SKILL) {
                errors.add(at + ": effects 有 " + s.effects().size() + " 条，超过上限 "
                        + MAX_EFFECTS_PER_SKILL + "，客户端表现放不下");
            }
            validateEffects(errors, warnings, at, s, cfg);
        }
    }

    /**
     * 触发条件校验。引擎不看 slotType，只看 trigger——所以这里查的是「这个技能
     * 靠什么被触发」这件事本身自洽不自洽。
     */
    private void validateTrigger(List<String> errors, List<String> warnings,
                                   String at, SkillDef s) {
        SkillDef.Trigger t = s.trigger();
        if (t == null || isBlank(t.on())) {
            errors.add(at + ": trigger.on 不能为空，主动被动都要写明触发时机");
            return;
        }
        if (!TRIGGER_EVENTS.contains(t.on())) {
            errors.add(at + ": trigger.on 未知事件 " + t.on() + "，可选 " + TRIGGER_EVENTS);
            return;
        }
        if (SkillSpec.ON_HIT.equals(t.on())) {
            warnings.add(at + ": trigger.on=ON_HIT 是旧名，引擎内部只认 "
                    + SkillSpec.ON_DEAL_DAMAGE + "（装配期已归一化），新配置请直接写 "
                    + SkillSpec.ON_DEAL_DAMAGE);
        }

        boolean activeSlot = "ACTIVE".equals(s.slotType());
        if (activeSlot && !"TURN_READY".equals(t.on())) {
            errors.add(at + ": 主动技（slotType=ACTIVE）的 trigger 必须是 TURN_READY，实际 "
                    + t.on() + "；非行动时机的技能属于被动槽");
        }
        if ("PASSIVE".equals(s.slotType()) && "TURN_READY".equals(t.on())) {
            errors.add(at + ": 被动技（slotType=PASSIVE）不能以 TURN_READY 触发，"
                    + "否则它会占掉主动出手时机");
        }
        if ("ATTACK".equals(s.slotType()) && !s.builtIn()) {
            errors.add(at + ": slotType=ATTACK 只用于引擎内置技能（builtIn=true），"
                    + "卡牌技能只能是 ACTIVE 或 PASSIVE");
        }

        if ("HP_BELOW".equals(t.on())) {
            if (t.pct() == null || t.pct() <= 0 || t.pct() > 10000) {
                errors.add(at + ": HP_BELOW 必须带 pct（万分比，1~10000），实际 " + t.pct());
            }
            if (t.limitPerBattle() == null || t.limitPerBattle() < 1) {
                errors.add(at + ": HP_BELOW 必须带 limitPerBattle >= 1，"
                        + "否则每回合都会触发，濒死爆发会变成常驻增益");
            }
        }
        if (SkillSpec.ON_ALLY_HP_BELOW.equals(t.on())
                && (t.pct() == null || t.pct() <= 0 || t.pct() > 10000)) {
            errors.add(at + ": ALLY_HP_BELOW 必须带 pct（血量阈值），实际 " + t.pct()
                    + "；没有阈值就没法判断「友方血量低于多少」");
        }
        if (t.pct() != null
                && !SkillSpec.ON_HP_BELOW.equals(t.on())
                && !SkillSpec.ON_ALLY_HP_BELOW.equals(t.on())) {
            errors.add(at + ": trigger=" + t.on() + " 不该带 pct=" + t.pct()
                    + "（只有 HP_BELOW / ALLY_HP_BELOW 用血量阈值）");
        }
    }

    private void validateTarget(List<String> errors, String at, SkillDef s) {
        if (isBlank(s.targetType())) {
            errors.add(at + ": targetType 不能为空");
            return;
        }
        if ("ENEMY_ROW".equals(s.targetType())) {
            errors.add(at + ": targetType=ENEMY_ROW 是歧义旧值（横向一行还是纵向一列？）"
                    + "，M1 已统一为 ENEMY_FRONT_RANK / ENEMY_BACK_RANK / ENEMY_LANE");
            return;
        }
        if (!TARGET_TYPES.contains(s.targetType())) {
            errors.add(at + ": targetType 未知取值 " + s.targetType() + "，可选 " + TARGET_TYPES);
        }
    }

    private void validateEffects(List<String> errors, List<String> warnings,
                                   String at, SkillDef s, SharedConfig cfg) {
        boolean hasDamage = false;
        for (SkillDef.Effect e : s.effects()) {
            if (!oneOf(EFFECT_TYPES, e.type())) {
                errors.add(at + ": 未知效果类型 " + e.type()
                        + "，合法取值 " + EFFECT_TYPES);
                continue;
            }
            if (SkillSpec.E_BUFF.equals(e.type()) || SkillSpec.E_DEBUFF.equals(e.type())) {
                warnings.add(at + ": effects[].type=" + e.type() + " 是旧名，"
                        + "新配置请写 " + SkillSpec.E_ADD_BUFF
                        + "（正负由 buff 行的 type 决定）");
            }
            checkNoLiteralText(errors, at, "effects[].type", e.type());
            checkNoLiteralText(errors, at, "effects[].attr", e.attr());
            checkNoLiteralText(errors, at, "effects[].target", e.target());
            checkNoLiteralText(errors, at, "effects[].cond", e.cond());
            if ("DAMAGE".equals(e.type())) {
                hasDamage = true;
                if (e.coef() <= 0) {
                    errors.add(at + ": DAMAGE 的 coef 必须为正数");
                }
                if (!oneOf(DAMAGE_TYPES, s.damageType())) {
                    errors.add(at + ": 带 DAMAGE 效果的技能必须写明 damageType（"
                            + DAMAGE_TYPES + "），实际 " + s.damageType()
                            + "；不知道打物防还是法防就没法结算");
                }
            }
            if ("HEAL".equals(e.type()) && e.coef() <= 0) {
                errors.add(at + ": HEAL 的 coef 必须为正数");
            }
            if (SkillSpec.normalizeEffect(e.type()).equals(SkillSpec.E_SHIELD)) {
                if (e.buffId() <= 0) {
                    warnings.add(at + ": SHIELD 效果必须配 buffId>0（护盾随该 buff 的轮数到期清零）"
                            + "；不配的话真跑到这条技能会在战斗中抛 IllegalArgumentException");
                } else if (!cfg.buffs().containsKey(e.buffId())) {
                    errors.add(at + ": SHIELD 引用了不存在的 buffId=" + e.buffId());
                }
            }
            if (isBuffEffect(e.type()) && !cfg.buffs().containsKey(e.buffId())) {
                errors.add(at + ": 引用了不存在的 buffId=" + e.buffId());
            }
            validateEffectEnums(errors, at, e);
            validateCondTree(errors, at, e.condTree());
            validateNewEffectFields(errors, at, e);
        }
        if (!hasDamage && !oneOf(DAMAGE_TYPES, s.damageType())) {
            errors.add(at + ": damageType 必须是 " + DAMAGE_TYPES + "，实际 " + s.damageType());
        }
    }

    /** 挂 buff 的三种写法（ADD_BUFF 与两个旧名）都要核对 buffId。 */
    private static boolean isBuffEffect(String type) {
        return SkillSpec.E_ADD_BUFF.equals(type)
                || SkillSpec.E_BUFF.equals(type)
                || SkillSpec.E_DEBUFF.equals(type);
    }

    /** 效果级枚举：基数属性 / 效果级伤害类型 / 多段分配 / 复活方式。 */
    private void validateEffectEnums(List<String> errors, String at, SkillDef.Effect e) {
        if (!isBlank(e.attr()) && !SkillSpec.ATTRS.contains(e.attr())) {
            errors.add(at + ": effects[].attr 非法 " + e.attr() + "，合法取值 " + SkillSpec.ATTRS);
        }
        if (!isBlank(e.damageType()) && !EFFECT_DAMAGE_TYPES.contains(e.damageType())) {
            errors.add(at + ": effects[].damageType 非法 " + e.damageType()
                    + "，合法取值 " + EFFECT_DAMAGE_TYPES);
        }
        if (!isBlank(e.segmentSplit()) && !SkillSpec.SEGMENT_SPLITS.contains(e.segmentSplit())) {
            errors.add(at + ": effects[].segmentSplit 非法 " + e.segmentSplit()
                    + "，合法取值 " + SkillSpec.SEGMENT_SPLITS);
        }
        if (!isBlank(e.reviveMode()) && !SkillSpec.REVIVE_MODES.contains(e.reviveMode())) {
            errors.add(at + ": effects[].reviveMode 非法 " + e.reviveMode()
                    + "，合法取值 " + SkillSpec.REVIVE_MODES);
        }
        if (e.segments() != null && e.segments() < 1) {
            errors.add(at + ": effects[].segments 必须 >= 1，实际 " + e.segments());
        }
    }

    /**
     * 条件表达式树校验。
     *
     * <p>条件树是 v2 取代 v1 字符串条件的新写法：叶子节点的 type 决定它读哪个参数，
     * 组合节点的 op 决定子节点怎么合。两者拼错都会让这条效果"永远不生效"，
     * 而现象是「这个技能好像没效果」——所以必须在导表期拦住。
     */
    private void validateCondTree(List<String> errors, String at, SkillDef.Effect.Cond c) {
        if (c == null) {
            return;
        }
        if (!isBlank(c.op())) {
            if (!ConditionSpec.OPS.contains(c.op())) {
                errors.add(at + ": effects[].condTree.op 非法 " + c.op()
                        + "，合法取值 " + ConditionSpec.OPS);
            }
            if (c.children() == null || c.children().isEmpty()) {
                errors.add(at + ": effects[].condTree.op=" + c.op() + " 但没有 children");
            } else {
                for (SkillDef.Effect.Cond child : c.children()) {
                    validateCondTree(errors, at, child);
                }
            }
            return;
        }
        if (isBlank(c.type())) {
            errors.add(at + ": effects[].condTree 既没有 op 也没有 type");
            return;
        }
        if (!ConditionSpec.TYPES.contains(c.type())) {
            errors.add(at + ": effects[].condTree.type 非法 " + c.type()
                    + "，合法取值 " + ConditionSpec.TYPES);
        }
        if (!isBlank(c.target()) && !ConditionSpec.TARGETS.contains(c.target())) {
            errors.add(at + ": effects[].condTree.target 非法 " + c.target()
                    + "，合法取值 " + ConditionSpec.TARGETS);
        }
        if (ConditionSpec.HAS_STATE.equals(c.type())
                && (isBlank(c.state()) || !BuffSpec.STATES.contains(c.state()))) {
            errors.add(at + ": effects[].condTree.state 非法 " + c.state()
                    + "，合法取值 " + BuffSpec.STATES);
        }
    }

    /** v2 新增的 5 种效果各有必填字段，缺一个就没法执行。 */
    private void validateNewEffectFields(List<String> errors, String at, SkillDef.Effect e) {
        String type = SkillSpec.normalizeEffect(e.type());
        switch (type) {
            case SkillSpec.E_SHIELD -> {
                if (isBlank(e.attr())) {
                    errors.add(at + ": SHIELD 效果缺少 attr（护盾基数）");
                }
                if (e.coef() <= 0) {
                    errors.add(at + ": SHIELD 效果的 coef 必须为正数");
                }
            }
            case SkillSpec.E_ENERGY -> {
                if (e.energyDelta() == null || e.energyDelta() == 0) {
                    errors.add(at + ": ENERGY 效果必须配 energyDelta（正增负减）");
                }
            }
            case SkillSpec.E_SWAP_POS -> {
                if (isBlank(e.targetA()) || isBlank(e.targetB())) {
                    errors.add(at + ": SWAP_POS 效果必须同时配 targetA 与 targetB");
                }
            }
            case SkillSpec.E_PUSH_BAR -> {
                if (e.barDeltaPct() == null || e.barDeltaPct() == 0L) {
                    errors.add(at + ": PUSH_BAR 效果必须配 barDeltaPct（正 = 前进）");
                }
            }
            case SkillSpec.E_ALTERNATE -> {
                if (e.reservePos() == null || e.reservePos() <= 0) {
                    errors.add(at + ": ALTERNATE 效果必须配 reservePos（替补位）");
                }
            }
            default -> {
                // 其余效果类型没有额外必填字段。
            }
        }
    }

    /**
     * 物法防配平口径（2026-10-14 拍板）：<b>防自己擅长的</b>。
     *
     * <p>WARRIOR / GUARD 物厚法薄，STRATEGIST / SUPPORT 反之。
     * 与 {@link RoleDef#defaultDamageType()} 同一套职业口径——
     * 职业打什么伤害，就该厚什么防御，否则这条设计等于没生效。
     *
     * <p><b>为什么值得加这条门禁</b>：pdef = mdef 在数值上是合法的，
 * 校验器放过去，但配置里的技能早就分好了 PHYSICAL / MAGIC，
 * 防御不区分就等于物理与法术两条减伤线塌成一条，配平白做。
 * 而且这种"数值合法但设计没生效"的问题，靠肉眼看配置表永远看不出来。
 */
private void validateDefenseSpread(List<String> errors, String at, String who, RoleDef r) {
        if (r.base() == null || r.base().pdef() <= 0 || r.base().mdef() <= 0) {
            return;   // 正数校验在别处已经报了，不重复
        }
        boolean physicalFirst = "WARRIOR".equals(r.profession())
                || "GUARD".equals(r.profession());
        long diff = r.base().pdef() - r.base().mdef();
        if (diff == 0L) {
            errors.add(at + " (" + who + "): " + r.profession()
                    + " 的 base.pdef 与 base.mdef 相等（都是 " + r.base().pdef()
                    + "）——物法防已配平，职业打什么伤害就该厚什么防御"
                    + "（" + (physicalFirst ? "WARRIOR/GUARD 应物厚法薄" : "STRATEGIST/SUPPORT 应法厚物薄")
                    + "），相等等于物理与法术两条减伤线塌成一条");
            return;
        }
        if (physicalFirst && diff < 0L) {
            errors.add(at + " (" + who + "): " + r.profession()
                    + " 打物理伤害却法防更高（pdef=" + r.base().pdef()
                    + " mdef=" + r.base().mdef() + "）");
        }
        if (!physicalFirst && diff > 0L) {
            errors.add(at + " (" + who + "): " + r.profession()
                    + " 打法术伤害却物防更高（pdef=" + r.base().pdef()
                    + " mdef=" + r.base().mdef() + "）");
        }
    }

    /**
 * 卡牌版本口径（02 §4.1）。
 *
 * <p>三条门禁，少一条都会让「一人多卡」这件事失去正确依据：
 * <ol>
 *   <li>{@code personId} 必须能在 person.json 里找到（君主模板行除外，用 0 占位）；</li>
 *   <li>{@code version} 必须在 BASE/GOD/DEMON/SOUL 之内；</li>
 *   <li><b>同一 personId 下 version 不得重复</b>——这是最关键的一条：
 *       重复就意味着同一人物同一版本被塞了两行，两行数值可以不一样，
 *       而抽卡进的是其中哪一行就成了不确定的事。</li>
 * </ol>
 */
private void validateRoleVersion(List<String> errors, String at, String who,
                                     RoleDef r, SharedConfig cfg,
                                     Map<String, RoleDef> versionSeen) {
        if (!oneOf(RoleDef.VERSIONS, r.version())) {
            errors.add(at + " (" + who + "): version 必须是 " + RoleDef.VERSIONS
                    + "，实际 " + r.version());
            return;
        }
        if (r.personId() == RoleDef.NO_PERSON) {
            if (r.isHero()) {
                errors.add(at + " (" + who + "): personId=" + RoleDef.NO_PERSON
                        + " 只允许君主模板行（LORD）与怪物行（MONSTER）使用，实际 roleType=" + r.roleType()
                        + "（武将卡必须指向 person.json 里的一个真实人物）");
            }
            return;
        }
        if (cfg.persons().get(r.personId()) == null) {
            errors.add(at + " (" + who + "): personId=" + r.personId()
                    + " 在 person.json 里不存在（人物级字段已拆到 person 表，"
                    + "这里填一个没有的人物 id 等于人物信息永远查不到）");
            return;
        }
        String key = r.personId() + "/" + r.version();
        RoleDef dup = versionSeen.putIfAbsent(key, r);
        if (dup != null) {
            errors.add("role.json: 人物 " + r.personId() + " 的 " + r.version()
                    + " 版本出现了两次（id=" + dup.id() + " 与 id=" + r.id() + "）——"
                    + "两行数值可以不同，而抽卡进的是哪一行就成了不确定的事");
        }
    }

    /**
     * 人物表校验（02 §4.1）。
     *
     * <p>人物表只有人物级字段，门禁就三条，但都是硬要求：
     * 定位标签在白名单内、姓名/传记词条存在<b>且类型对得上</b>。
     * 缺任何一条，图鉴与传记那一页就是空的——而那种问题在客户端
     * 只表现为「这一页没内容」，极难定位，所以必须在构建期拦。
     *
     * <p>词条类型检查不能省：{@code checkTermRef} 是复用的，不是重写一遍
     * "词条存在性"——只查存在性的话，NAME 词条被塞进 bioTerm 位照样放行，
     * 而那正是 {@link SharedConfigTest} 的负向用例要打的目标。
     */
    private void validatePersons(List<String> errors, SharedConfig cfg) {
        checkRowCount(errors, cfg.version(), "person", cfg.persons().size());
        for (PersonDef p : cfg.persons().values()) {
            String at = "person id=" + p.id();
            checkNoLiteralText(errors, at, "alignment", p.alignment());
            if (!oneOf(PersonDef.ALLOWED_ALIGNMENTS, p.alignment())) {
                errors.add(at + ": alignment 必须是 " + PersonDef.ALLOWED_ALIGNMENTS
                        + "，实际 " + p.alignment());
            }
            checkTermRef(errors, at, "nameTerm", p.nameTerm(), "NAME", cfg);
            checkTermRef(errors, at, "bioTerm", p.bioTerm(), "BIO", cfg);
            if (p.art() == null || isBlank(p.art().portrait())) {
                errors.add(at + ": art.portrait 不能为空");
            }
        }
    }

    private void validateRoles(List<String> errors, SharedConfig cfg) {
        // 同人物同版本去重用的累积表。放局部变量而不是字段：
        // 字段会在同一实例的多次 validate 之间残留，第二次跑出来的错误
        // 会带上第一次的幽灵记录，负向测试就再也说不清是谁的问题了。
        Map<String, RoleDef> versionSeen = new LinkedHashMap<>();
        for (RoleDef r : cfg.roles().values()) {
            String at = "role id=" + r.id();
            String who = label(cfg, r);

            // roleType 是分流两套规则的总开关，必须先判它合法，否则后面会拿错规则报错
            if (!oneOf(RoleDef.ROLE_TYPES, r.roleType())) {
                errors.add(at + ": roleType 必须是 " + RoleDef.ROLE_TYPES
                        + "，实际 " + r.roleType()
                        + "（HERO=进卡池的武将卡，LORD=君主模板行，每职业一行共 4 行，"
                        + "MONSTER=关卡原创小兵）");
                continue;
            }

            // 两类都有的公共项
            if (r.id() <= 0) {
                errors.add(at + ": id 必须为正数");
            }
            validateRoleVersion(errors, at, who, r, cfg, versionSeen);
            checkNoLiteralText(errors, at, "camp", r.camp());
            checkNoLiteralText(errors, at, "profession", r.profession());
            checkNoLiteralText(errors, at, "rarityColor", r.rarityColor());
            checkNoLiteralText(errors, at, "art.icon", r.art() == null ? null : r.art().icon());
            checkNoLiteralText(errors, at, "art.battle", r.art() == null ? null : r.art().battle());
            if (!oneOf(RoleDef.PROFESSIONS, r.profession())) {
                errors.add(at + " (" + who + "): profession 必须是 " + RoleDef.PROFESSIONS
                        + "（WARRIOR 武将 / STRATEGIST 谋士 / SUPPORT 辅助 / GUARD 护卫），"
                        + "实际 " + r.profession());
            }
            // 人物规范硬要求（总计划 §9）：必填，且不得与历史定位冲突。
            if (!oneOf(RoleDef.ALLOWED_HISTORY_TAGS, r.historyTag())) {
                errors.add(at + " (" + who + "): historyTag 必须是 "
                        + RoleDef.ALLOWED_HISTORY_TAGS + "，实际 " + r.historyTag()
                        + "（历史三国题材的出处标注为必填）");
            }
            // 神 / 魔 / 魂版本的出处必须标"虚构"（总计划 §8 第 3 条）：
            // 这些版本的人物性格不颠覆，标成正史/演义会误导玩家。
            if (RoleDef.FICTIONAL_VERSIONS.contains(r.version())
                    && !"虚构".equals(r.historyTag())) {
                errors.add(at + " (" + who + "): " + r.version() + " 版本的 historyTag 必须是「虚构」，实际 "
                        + r.historyTag() + "（神/魔/魂版本人物性格不颠覆，标成正史或演义会误导）");
            }
            if (!oneOf(RoleDef.CAMPS, r.camp())) {
                errors.add(at + " (" + who + "): camp 必须是 " + RoleDef.CAMPS
                        + "，实际 " + r.camp()
                        + "（只有魏蜀吴神魔五阵营；群雄人物请用 GOD / DEMON，"
                        + "魂卡与君主卡用 ANY 表示由玩家选择，没有「群」这个阵营）");
            }
            if (r.base() == null || r.base().hp() <= 0 || r.base().atk() <= 0) {
                errors.add(at + " (" + who + "): base.hp 与 base.atk 必须为正数");
            }
            if (r.base() != null && r.base().spd() <= 0) {
                errors.add(at + " (" + who + "): base.spd 必须为正数，速度非正的单位永远不会行动");
            }
            // 物防/法防拆分（02 §2.1）：两者都必须存在且为正。
            // 不检查"是不是只有一个 def"——Jackson 解析时没有 def 字段就直接报错了，
            // 那种情况在 ConfigLoader 阶段就炸，不会走到这里。
            if (r.base() != null && (r.base().pdef() <= 0 || r.base().mdef() <= 0)) {
                errors.add(at + " (" + who + "): base.pdef 与 base.mdef 必须都为正数，实际 pdef="
                        + r.base().pdef() + " mdef=" + r.base().mdef()
                        + "（防御已拆成物防/法防，缺一个就等于某类伤害完全不受减免）");
            }
            validateDefenseSpread(errors, at, who, r);
            if (r.art() == null || isBlank(r.art().icon())) {
                errors.add(at + " (" + who + "): art.icon 不能为空");
            }

            if (r.isLord()) {
                validateLordRow(errors, at, who, r, cfg);
            } else if (r.isMonster()) {
                validateMonsterRow(errors, at, who, r, cfg);
            } else {
                validateHeroRow(errors, at, who, r, cfg);
            }
        }
        validateLordTemplates(errors, cfg);
    }

    /** 武将卡（HERO）：稀有度 4~6，4 技能槽必须真的填上技能。 */
    private void validateHeroRow(List<String> errors, String at, String who,
                                 RoleDef r, SharedConfig cfg) {
        if (r.rarity() < 4 || r.rarity() > 6) {
            errors.add(at + " (" + who + "): rarity 必须在 4~6 之间，实际 " + r.rarity());
        }
        if (r.pointsPerLevel() != 0 || r.pointValue() != null) {
            errors.add(at + " (" + who + "): pointsPerLevel / pointValue 只属于君主模板行，"
                    + "武将卡用星级成长，不该出现（实际 pointsPerLevel=" + r.pointsPerLevel() + "）");
        }
        // 武将卡的名字必须只有一个来源（person.json）。这里留着 nameTerm/bioTerm
        // 只为君主模板行服务，武将卡填了就会形成第二份真相——填的那份没人读，
        // 而修图鉴文案的人一定会改错地方。
        if (r.nameTerm() != RoleDef.NO_TERM || r.bioTerm() != RoleDef.NO_TERM) {
            errors.add(at + " (" + who + "): 武将卡的 nameTerm / bioTerm 必须为 "
                    + RoleDef.NO_TERM + "（人物名与传记已拆到 person.json，"
                    + "实际 nameTerm=" + r.nameTerm() + " bioTerm=" + r.bioTerm()
                    + "）——两处都能写名字，就一定会有一处是过期的");
        }
        validateSkillSlots(errors, at, who, r, cfg);
    }

    /**
     * 君主模板行（LORD）。
     *
     * <p>这几条约束都是「让君主卡的语义不可能被配错」，少一条都会演变成线上事故：
     * <ul>
     *   <li>{@code rarity} 必须 0——君主卡<b>没有星级</b>，用潜能点代替。
     *       配成非 0 会让「君主战力 ≤ 同职业满星卡」这条上限失去基准。</li>
     *   <li>{@code camp} 必须 ANY——阵营由玩家在 {@code player_lord.camp} 里选，
     *       写死阵营等于替玩家做决定。</li>
     *   <li>{@code skills} 必须 4 个 0——君主卡自身不带技能，4 槽全部来自技能库。
     *       这里填真技能会造成「君主自带一个学不掉的技能」，且突破上限失效。</li>
     * </ul>
     */
    private void validateLordRow(List<String> errors, String at, String who,
                                RoleDef r, SharedConfig cfg) {
        if (r.rarity() != 0) {
            errors.add(at + " (" + who + "): 君主模板行 rarity 必须为 0（君主卡无星级，"
                    + "用潜能点代替），实际 " + r.rarity());
        }
        if (!"ANY".equals(r.camp())) {
            errors.add(at + " (" + who + "): 君主模板行 camp 必须是 ANY"
                    + "（阵营由玩家在 player_lord.camp 里选），实际 " + r.camp());
        }
        List<Integer> slots = r.skills();
        if (slots == null || slots.size() != RoleDef.SKILL_SLOTS) {
            errors.add(at + " (" + who + "): skills 必须正好 " + RoleDef.SKILL_SLOTS
                    + " 个（固定 4 槽），实际 " + (slots == null ? "null" : slots.size() + " 个"));
        } else {
            for (int i = 0; i < slots.size(); i++) {
                if (slots.get(i) != 0) {
                    errors.add(at + " (" + who + "): 君主模板行 skills[" + i + "] 必须为 0，"
                            + "实际 " + slots.get(i) + "——君主卡自身不带技能，"
                            + "4 槽全部来自技能库（君主习技）");
                }
            }
        }
        if (r.pointsPerLevel() <= 0) {
            errors.add(at + " (" + who + "): pointsPerLevel 必须为正数（君主每级潜能点），实际 "
                    + r.pointsPerLevel());
        }
        RoleDef.PointValue pv = r.pointValue();
        if (pv == null) {
            errors.add(at + " (" + who + "): pointValue（潜能点单价）不能为空");
        } else {
            if (pv.hp() <= 0 || pv.atk() <= 0 || pv.pdef() <= 0 || pv.mdef() <= 0 || pv.spd() <= 0) {
                errors.add(at + " (" + who + "): pointValue 五项单价都必须为正数，实际 hp="
                        + pv.hp() + " atk=" + pv.atk() + " pdef=" + pv.pdef()
                        + " mdef=" + pv.mdef() + " spd=" + pv.spd()
                        + "（某一项为 0 就等于这项加点被锁死，玩家会以为加点坏了）");
            }
        }
        // 君主模板不是人物，它的显示名只能自己带（详见 RoleDef#nameTerm 的说明）。
        // 不查的话这 8 个词条就成了没人引用的孤立词条，而君主卡在选职业那一步
        // 是**必须**有名字的。
        checkTermRef(errors, at, "nameTerm", r.nameTerm(), "NAME", cfg);
        checkTermRef(errors, at, "bioTerm", r.bioTerm(), "BIO", cfg);
    }

    /**
     * 怪物行（MONSTER）：关卡原创小兵。
     *
     * <ul>
     *   <li>不是人物：{@code personId=0}、版本只能 BASE、出处只能「虚构」（00 §8 第 3 条）；</li>
     *   <li>名字自己带（NAME 词条），没有传记；</li>
     *   <li>阵营必须是具体阵营——怪物没有玩家替它选，ANY 无法统计阵营人头；</li>
     *   <li>技能 4 槽允许留空（0）：小兵可以只会普攻，非 0 的必须是真实存在的非内置技能。</li>
     * </ul>
     */
    private void validateMonsterRow(List<String> errors, String at, String who,
                                    RoleDef r, SharedConfig cfg) {
        if (r.rarity() != 0) {
            errors.add(at + " (" + who + "): 怪物行 rarity 必须为 0（不进卡池），实际 " + r.rarity());
        }
        if (r.personId() != RoleDef.NO_PERSON || !RoleDef.V_BASE.equals(r.version())) {
            errors.add(at + " (" + who + "): 怪物行 personId 必须为 0、version 必须为 BASE");
        }
        if (!"虚构".equals(r.historyTag())) {
            errors.add(at + " (" + who + "): 怪物行是原创小兵，historyTag 必须是「虚构」，实际 "
                    + r.historyTag());
        }
        if (!CampDef.BONUS_CAMPS.contains(r.camp())) {
            errors.add(at + " (" + who + "): 怪物行 camp 必须是具体阵营 " + CampDef.BONUS_CAMPS
                    + "，实际 " + r.camp());
        }
        if (r.pointsPerLevel() != 0 || r.pointValue() != null) {
            errors.add(at + " (" + who + "): pointsPerLevel / pointValue 只属于君主模板行");
        }
        checkTermRef(errors, at, "nameTerm", r.nameTerm(), "NAME", cfg);
        if (r.bioTerm() != RoleDef.NO_TERM) {
            errors.add(at + " (" + who + "): 怪物行没有传记，bioTerm 必须为 " + RoleDef.NO_TERM);
        }
        List<Integer> slots = r.skills();
        if (slots == null || slots.size() != RoleDef.SKILL_SLOTS) {
            errors.add(at + " (" + who + "): skills 必须正好 " + RoleDef.SKILL_SLOTS + " 个（空槽写 0）");
            return;
        }
        for (int i = 0; i < slots.size(); i++) {
            int id = slots.get(i);
            if (id == 0) {
                continue;
            }
            SkillDef s = cfg.skills().get(id);
            if (s == null) {
                errors.add(at + " (" + who + "): skills[" + i + "]=" + id + " 不存在");
            } else if ("ATTACK".equals(s.slotType())) {
                errors.add(at + " (" + who + "): skills[" + i + "]=" + id + " 是内置普攻，不能占技能槽");
            }
        }
    }

    /**
     * 君主模板必须四职业各一行。
     *
     * <p>为什么单独加这条：少了任何一行，玩家的君主就没有对应职业模板，
     * 建卡时会直接查不到配置；而这种问题在客户端表现为「武将君主按钮点了没反应」，
     * 排查成本极高。缺行/多行在这里直接拦在构建期。
     */
    private void validateLordTemplates(List<String> errors, SharedConfig cfg) {
        Map<String, RoleDef> byProfession = new TreeMap<>();
        for (RoleDef r : cfg.roles().values()) {
            if (!r.isLord()) {
                continue;
            }
            RoleDef dup = byProfession.put(r.profession(), r);
            if (dup != null) {
                errors.add("role.json: 职业 " + r.profession() + " 有两条君主模板行（id="
                        + dup.id() + " 与 " + r.id() + "），君主模板每职业只能一行");
            }
        }
        for (String p : RoleDef.PROFESSIONS) {
            if (!byProfession.containsKey(p)) {
                errors.add("role.json: 缺少职业 " + p + " 的君主模板行"
                        + "（roleType=LORD，每职业一行共 4 行）——少了它，"
                        + "玩家选该职业时君主卡无处可取");
            }
        }
    }

    /**
     * 固定 4 技能槽校验。
     *
     * <p>规则：正好 4 个、都能解析、一张卡内不重复，且<b>槽 1/2 必须是主动、槽 3/4 必须是被动</b>。
     *
     * <p>已知取舍（2026-10-14 决定，暂不处理）：总计划决策 13 提到「允许 1 主动 3 被动等特殊组合」，
     * 但没有给出「哪个槽可以例外」的判据，所以当前校验器对所有卡一视同仁。
     * 首批 10 张卡全是常规 2 主动 + 2 被动，**没有任何一张卡依赖这个宽松规则**，
     * 因此它现在是取舍而不是漏洞。将来真要做特殊组合时，正确的做法是让卡牌配置显式声明
     * 主动槽数量（例如 {@code activeSlotCount}），再在这里按它放行，
     * 而不是把这条校验删掉。
     */
    private void validateSkillSlots(List<String> errors, String at, String who,
                                    RoleDef r, SharedConfig cfg) {
        List<Integer> slots = r.skills();
        if (slots == null || slots.size() != RoleDef.SKILL_SLOTS) {
            errors.add(at + " (" + who + "): skills 必须正好 " + RoleDef.SKILL_SLOTS
                    + " 个（固定 4 槽），实际 " + (slots == null ? "null" : slots.size() + " 个"));
            return;
        }

        Set<Integer> seen = new HashSet<>();
        for (int i = 0; i < slots.size(); i++) {
            int slotIndex = i + 1;
            int skillId = slots.get(i);
            SkillDef s = cfg.skills().get(skillId);
            if (skillId <= 0 || s == null) {
                errors.add(at + " (" + who + "): 技能槽 " + slotIndex
                        + " 引用了不存在的 skillId=" + skillId);
                continue;
            }
            if (!seen.add(skillId)) {
                errors.add(at + " (" + who + "): 技能槽 " + slotIndex
                        + " 重复引用 skillId=" + skillId + "，同一张卡不能带两个一样的技能");
            }
            if (s.builtIn()) {
                errors.add(at + " (" + who + "): 技能槽 " + slotIndex
                        + " 引用了引擎内置技能 " + label(cfg, s) + "（id=" + skillId
                        + "），内置技能不占用任何技能槽");
            }

            boolean slotShouldBeActive = slotIndex <= 2;
            String want = slotShouldBeActive ? "ACTIVE" : "PASSIVE";
            if (!want.equals(s.slotType())) {
                errors.add(at + " (" + who + "): 技能槽 " + slotIndex + " 放的是 "
                        + label(cfg, s) + "（slotType=" + s.slotType() + "），"
                        + "槽 " + (slotShouldBeActive ? "1/2 必须放主动技" : "3/4 必须放被动技"));
            }
        }
    }

    /**
 * 阵营加成档位校验。
 *
 * <p>三条约束，每条都对应一种线上事故：
 * <ul>
 *   <li><b>档位不能重叠</b>：{@code [2,2]} 与 {@code [2,3]} 都能命中 2 人，
 *       这时"2 人到底算哪档"就没有唯一答案。查档逻辑只能靠"取 minCount 最大的那条"
 *       兜底，而那是个掩盖配置错误的补丁。</li>
 *   <li><b>档位不能有空洞</b>：{@code [2,2]} 之后直接 {@code [4,9]}，
 *       3 人上阵就莫名其妙没有加成，且不会有任何报错。</li>
 *   <li><b>加成必须递增</b>：凑更多同阵营的人却拿到更低的加成，
 *       直接与玩法目标（凑阵营 → 战力上涨）相反。</li>
 * </ul>
 */
    private void validateCamps(List<String> errors, SharedConfig cfg) {
        List<CampDef> rows = cfg.camps();
        if (rows.isEmpty()) {
            errors.add("camp.json: 不能为空——没有阵营加成表，凑阵营就没有任何收益");
            return;
        }

        for (CampDef d : rows) {
            String at = "camp " + d.camp() + " [" + d.minCount() + "," + d.maxCount() + "]";
            if (!oneOf(CampDef.BONUS_CAMPS, d.camp())) {
                errors.add(at + ": camp 必须是 " + CampDef.BONUS_CAMPS
                        + "，实际 " + d.camp() + "（ANY 表示由玩家选择，不能作为加成归属）");
            }
            if (d.minCount() < 1) {
                errors.add(at + ": minCount 必须为正，实际 " + d.minCount());
            }
            if (d.maxCount() < d.minCount()) {
                errors.add(at + ": maxCount(" + d.maxCount() + ") 不能小于 minCount("
                        + d.minCount() + ")，这一档永远命中不了");
            }
            if (d.atkPct() <= 0 || d.hpPct() <= 0) {
                errors.add(at + ": atkPct 与 hpPct 必须为正（万分比），实际 atkPct="
                        + d.atkPct() + " hpPct=" + d.hpPct() + "——分档的意义就是越多人越高");
            }
            if (d.atkPct() >= CampDef.SCALE || d.hpPct() >= CampDef.SCALE) {
                errors.add(at + ": 加成不应达到或超过 100%，实际 atkPct=" + d.atkPct()
                        + " hpPct=" + d.hpPct() + "（减法模型，不做指数叠加）");
            }
        }

        // 逐阵营检查重叠 / 空洞 / 递增
        for (String camp : CampDef.BONUS_CAMPS) {
            List<CampDef> tiers = new ArrayList<>();
            for (CampDef d : rows) {
                if (camp.equals(d.camp())) {
                    tiers.add(d);
                }
            }
            if (tiers.isEmpty()) {
                errors.add("camp.json: 阵营 " + camp + " 一档都没有——该阵营的卡凑人数永远不会加成");
                continue;
            }
            tiers.sort(Comparator.comparingInt(CampDef::minCount));

            long prevAtk = -1;
            long prevHp = -1;
            for (int i = 0; i < tiers.size(); i++) {
                CampDef d = tiers.get(i);
                if (d.atkPct() <= prevAtk || d.hpPct() <= prevHp) {
                    errors.add("camp " + camp + ": 档位 [" + d.minCount() + "," + d.maxCount()
                            + "] 的加成没有随人数递增（上一档 atkPct=" + prevAtk
                            + " hpPct=" + prevHp + "，本档 atkPct=" + d.atkPct()
                            + " hpPct=" + d.hpPct() + "）——凑更多人却更弱，与玩法目标相反");
                }
                prevAtk = d.atkPct();
                prevHp = d.hpPct();

                if (i > 0) {
                    CampDef prev = tiers.get(i - 1);
                    if (d.minCount() <= prev.maxCount()) {
                        errors.add("camp " + camp + ": 档位 [" + prev.minCount() + ","
                                + prev.maxCount() + "] 与 [" + d.minCount() + "," + d.maxCount()
                                + "] 重叠——" + d.minCount() + " 人上阵时算哪一档将没有唯一答案");
                    } else if (d.minCount() > prev.maxCount() + 1) {
                        errors.add("camp " + camp + ": " + (prev.maxCount() + 1)
                                + " 人落到空档（上一档到 " + prev.maxCount() + "，下一档从 "
                                + d.minCount() + " 开始），这个人数会莫名没有加成且不报错");
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------ 关卡 / 章节 / 掉落

    /**
     * 道具注册表校验。
     *
     * <p>表自身也要站得住：key 拼错、档位写成 0、部位写成不存在的那一种、
     * nameTerm 指到一条不存在的词条——这四种错都会被玩家看见（道具名空白、图标不对），
     * 所以在导表期就点名，而不是等背包里出现一个没有名字的道具。
     *
     * <p>本表允许为空：还没启用道具的项目不应该被这张表卡住启动。
     */
    private void validateItems(List<String> errors, SharedConfig cfg) {
        for (ItemDef it : cfg.items().values()) {
            String at = "item key=" + it.key();
            if (isBlank(it.key())) {
                errors.add(at + ": key 不能为空");
                continue;
            }
            if (!KEY_PATTERN.matcher(it.key()).matches()) {
                errors.add(at + ": key 必须形如 a.b.c（小写字母与数字，段用点分隔）");
            }
            if (!oneOf(ItemDef.SLOTS, it.slot())) {
                errors.add(at + ": slot 必须是 " + new TreeSet<>(ItemDef.SLOTS)
                        + "，实际 " + it.slot());
            }
            if (it.tier() <= 0) {
                errors.add(at + ": tier 必须为正，实际 " + it.tier());
            }
            if (it.nameTerm() <= 0) {
                errors.add(at + ": nameTerm 必须是正数的词条 id，实际 " + it.nameTerm());
            } else if (cfg.terms().get(it.nameTerm()) == null) {
                errors.add(at + ": nameTerm=" + it.nameTerm()
                        + " 在 term.json 里不存在——玩家看到的道具名会解析不出来");
            }
        }
    }

    // ------------------------------------------------------------ 波 4：卡牌养成 / 装备

    /**
     * 卡牌养成表校验（契约 {@code doc/contracts/schema-card-growth.md} 的 V1~V8）。
     *
     * <p><b>表是可选的</b>：没有这张表不报错（功能未开放）；有了就必须站得住——
     * 碎片 key 没注册、词条不存在、成本档数对不上，都会让玩家看到「扣了碎片没升星」。
     */
    private void validateCardGrowth(List<String> errors, SharedConfig cfg) {
        int maxStar = constIntOr(cfg, "card.max_star", -1);
        int maxBreakthrough = constIntOr(cfg, "card.max_breakthrough", -1);
        Set<String> shardKeys = new HashSet<>();
        for (CardGrowthDef g : cfg.cardGrowth().values()) {
            String at = "card-growth roleId=" + g.roleId();
            RoleDef role = cfg.roles().get(g.roleId());
            if (role == null) {
                errors.add(at + ": roleId 在 role.json 里不存在");
            } else if (!role.isHero()) {
                errors.add(at + ": 只能给武将卡出养成配置（君主模板行与怪物行不出）");
            }
            if (isBlank(g.shardKey())) {
                errors.add(at + ": shardKey 不能为空");
            } else if (cfg.items().get(g.shardKey()) == null) {
                errors.add(at + ": shardKey=" + g.shardKey()
                        + " 没在 item 注册表登记——碎片发不出去也扣不掉");
            } else if (!shardKeys.add(g.shardKey())) {
                errors.add(at + ": shardKey=" + g.shardKey()
                        + " 重复——两个武将共用一套碎片会互相顶替");
            }
            if (g.shardNameTerm() <= 0 || cfg.terms().get(g.shardNameTerm()) == null) {
                errors.add(at + ": shardNameTerm=" + g.shardNameTerm()
                        + " 在 term.json 里不存在——碎片名会显示不出来");
            }
            if (g.composeCost() == null || g.composeCost().shards() <= 0) {
                errors.add(at + ": composeCost.shards 必须为正（碎片合成整卡要消耗碎片）");
            }
            if (g.decompose() == null || g.decompose().shards() < 0 || g.decompose().silver() < 0) {
                errors.add(at + ": decompose 的碎片与银两不能为负");
            }
            List<CardGrowthDef.Cost> stars = g.starCost();
            if (stars == null || stars.isEmpty()) {
                errors.add(at + ": starCost 不能为空");
            } else {
                if (maxStar > 0 && stars.size() != maxStar) {
                    errors.add(at + ": starCost 有 " + stars.size()
                            + " 项，应等于 card.max_star=" + maxStar
                            + "（少一格升不上去，多一格永远用不到）");
                }
                for (int i = 0; i < stars.size(); i++) {
                    CardGrowthDef.Cost c = stars.get(i);
                    if (c.shards() < 0 || c.silver() < 0) {
                        errors.add(at + ": starCost[" + i + "] 的碎片与银两不能为负");
                    }
                }
            }
            List<CardGrowthDef.BreakthroughCost> bts = g.breakthroughCost();
            if (bts == null || bts.isEmpty()) {
                errors.add(at + ": breakthroughCost 不能为空");
            } else {
                if (maxBreakthrough > 0 && bts.size() != maxBreakthrough) {
                    errors.add(at + ": breakthroughCost 有 " + bts.size()
                            + " 项，应等于 card.max_breakthrough=" + maxBreakthrough);
                }
                for (int i = 0; i < bts.size(); i++) {
                    CardGrowthDef.BreakthroughCost c = bts.get(i);
                    if (isBlank(c.itemKey()) || cfg.items().get(c.itemKey()) == null) {
                        errors.add(at + ": breakthroughCost[" + i + "].itemKey=" + c.itemKey()
                                + " 没在 item 注册表登记——突破石扣不掉");
                    }
                    if (c.count() <= 0 || c.silver() < 0) {
                        errors.add(at + ": breakthroughCost[" + i
                                + "] 的 count 必须为正、银两不能为负");
                    }
                }
            }
        }
    }

    /**
     * 装备相关校验（契约 {@code doc/contracts/schema-equipment.md} 的 W1~W7）。
     *
     * <p>W1（部位合法）由 {@link #validateItems} 统一管，这里不重复。
     * W7（部位有没有属性）走<b>警告</b>而不是错误：内容线还没补属性时，
     * 服务端必须照常启动（卡牌升级、抽卡、战斗都要用），
     * 只把「这件装备穿上等于没穿」这件事喊出来。
     */
    private void validateEquipment(List<String> errors, List<String> warnings, SharedConfig cfg) {
        int maxEnhance = 0;
        for (EquipEnhanceDef e : cfg.equipEnhance().values()) {
            maxEnhance = Math.max(maxEnhance, e.level());
        }
        for (EquipSetDef s : cfg.equipSets().values()) {
            String at = "equip-set setId=" + s.setId();
            if (s.nameTerm() <= 0 || cfg.terms().get(s.nameTerm()) == null) {
                errors.add(at + ": nameTerm=" + s.nameTerm()
                        + " 在 term.json 里不存在——套装名会显示不出来");
            }
            if (s.bonus2() == null || s.bonus4() == null) {
                errors.add(at + ": bonus2 / bonus4 不能为空（两档都要，档位不足时按低档给）");
            }
        }
        int expectLevel = 1;
        long prevPct = -1;
        for (EquipEnhanceDef e : cfg.equipEnhance().values()) {
            String at = "equip-enhance level=" + e.level();
            if (e.level() != expectLevel) {
                errors.add(at + ": 强化等级必须从 1 连续（上一个应是 "
                        + (expectLevel - 1) + "）");
            }
            expectLevel = e.level() + 1;
            if (e.attrPct() <= prevPct) {
                errors.add(at + ": attrPct 必须递增（上一档 " + prevPct
                        + "）——强化越贵收益越低，玩家会直接不强化");
            }
            prevPct = e.attrPct();
            if (isBlank(e.stoneItemKey()) || cfg.items().get(e.stoneItemKey()) == null) {
                errors.add(at + ": stoneItemKey=" + e.stoneItemKey()
                        + " 没在 item 注册表登记——强化石扣不掉");
            }
            if (e.stoneCount() <= 0 || e.silver() < 0) {
                errors.add(at + ": stoneCount 必须为正、银两不能为负");
            }
        }
        Map<Integer, Set<String>> setSlots = new TreeMap<>();
        Map<String, Boolean> slotHasAttr = new TreeMap<>();
        for (ItemDef it : cfg.items().values()) {
            if (!it.isEquip()) {
                continue;
            }
            String at = "item key=" + it.key();
            if (it.setId() != 0) {
                if (cfg.equipSets().get(it.setId()) == null) {
                    errors.add(at + ": setId=" + it.setId()
                            + " 在 equip-set 表里不存在——套装加成永远不触发");
                } else {
                    setSlots.computeIfAbsent(it.setId(), k -> new LinkedHashSet<>())
                            .add(it.slot());
                }
            }
            if (it.enhanceMax() > 0 && maxEnhance > 0 && it.enhanceMax() > maxEnhance) {
                errors.add(at + ": enhanceMax=" + it.enhanceMax()
                        + " 超过 equip-enhance 表的最大等级 " + maxEnhance);
            }
            slotHasAttr.merge(it.slot(), it.totalAttr() > 0, (a, b) -> a || b);
        }
        for (Map.Entry<Integer, Set<String>> e : setSlots.entrySet()) {
            if (e.getValue().size() < 2) {
                errors.add("equip-set setId=" + e.getKey() + ": 只覆盖了 "
                        + e.getValue().size() + " 个部位（" + e.getValue()
                        + "）——2 件档永远凑不齐");
            }
        }
        Set<String> emptySlots = new TreeSet<>();
        for (Map.Entry<String, Boolean> e : slotHasAttr.entrySet()) {
            if (!Boolean.TRUE.equals(e.getValue())) {
                emptySlots.add(e.getKey());
            }
        }
        if (!emptySlots.isEmpty()) {
            warnings.add("item 表里这些部位还没有任何属性（穿上等于没穿）："
                    + emptySlots + "——装备属性与套装要内容线补齐");
        }
    }

    /** const 表里取一个 int；没有这个 key 就返回 fallback。 */
    private static int constIntOr(SharedConfig cfg, String key, int fallback) {
        ConstDef c = cfg.consts().get(key);
        return c == null ? fallback : Math.toIntExact(c.value());
    }

    private void validateDrops(List<String> errors, SharedConfig cfg) {
        for (DropDef d : cfg.drops().values()) {
            String at = "drop id=" + d.id();
            if (d.id() <= 0) {
                errors.add(at + ": id 必须为正数（0 保留给「无掉落」）");
            }
            // C2：items 与 groups 不能同时为空。
            // 原来是「items 不能为空」；现在放宽成「两样都没有才不行」——
            // 纯概率掉落（items 空 + groups 非空）是合法配置。
            if (d.items().isEmpty() && d.groups().isEmpty()) {
                errors.add(at + ": items 与 groups 不能同时为空——没有东西的掉落请直接在引用处写 0");
                continue;
            }
            Set<String> seen = new java.util.HashSet<>();
            for (DropDef.Item it : d.items()) {
                if (it == null) {
                    // C12：null 条目会让后面每一行都在 NPE，报错要指到具体行。
                    errors.add(at + ": items 里有 null 条目——多半是表格里多了一列空值，请删掉这一行");
                    continue;
                }
                // 货币：wallet 表的列，既有行为不变。
                // 道具：必须在道具注册表（item 表）里登记过，且它的 nameTerm 能解析。
                // 这条不能静默放过——放过的话，结算会照常往 player_item 里记一笔，
                // 玩家领到一个根本不存在、也永远用不掉的道具，而且没有一处报错能指向它。
                if (!oneOf(ItemKeys.CURRENCIES, it.key())) {
                    ItemDef item = cfg.items().get(it.key());
                    if (item == null) {
                        errors.add(at + ": key=" + it.key() + " 既不是货币（"
                                + new TreeSet<>(ItemKeys.CURRENCIES) + "），也没有在道具注册表"
                                + "（item 表）里注册——玩家会领到一个不存在的道具");
                    } else if (cfg.terms().get(item.nameTerm()) == null) {
                        errors.add(at + ": key=" + it.key() + " 的 nameTerm="
                                + item.nameTerm() + " 在 term.json 里不存在（item 表）");
                    }
                }
                if (it.count() <= 0) {
                    errors.add(at + ": key=" + it.key() + " 的 count 必须为正，实际 " + it.count());
                }
                if (it.key() != null && !seen.add(it.key())) {
                    errors.add(at + ": key=" + it.key() + " 重复出现，请合并成一条");
                }
            }
            validateDropGroups(errors, at, d, cfg);
        }
    }

    /**
     * 卡池校验。抽卡概率是合规公示项（00 §5.1），这里的每一条都对应一种"公示与实际不符"：
     * 权重不足 10000（公示百分比加起来不是 100%）、池里混进君主模板或小兵、
     * 保底稀有度在池里根本不存在（保底永远触发不了，或触发时无卡可出）。
     */
    /**
     * 权重组的校验（schema 见 doc/contracts/wave3b-drop-weight-schema.md）。
     *
     * <p>为什么单独一段：概率是<b>公示项</b>，公示与实际不符是这个项目最忌讳的事故。
     * 每一条规则都对应一种「公示与实际会不一致」的写法：
     * odds 之和超过 10000（最后一项概率虚高）、之和为 0（这组永远不中，玩家永远拿不到，
     * 而且没有任何报错能指向它）、min 大于 max（区间反了）、
     * min>0 而 max=0（静默变成固定数：公示写的是区间，实际发的是定数）。
     *
     * <p>提单里的两条<b>提示级</b>规则本期不实现（C6b「必中组」、C13「同组同 key 重复」）：
     * 校验器只有「致命错误」一条通道，没有警告通道，而 config-loader 没有日志依赖——
     * 硬塞进错误列表会把合法配置挡在门外。
     */
    private void validateDropGroups(List<String> errors, String at, DropDef d, SharedConfig cfg) {
        Set<String> groupNames = new java.util.HashSet<>();
        for (DropDef.Group g : d.groups()) {
            if (g == null) {
                errors.add(at + ": groups 里有 null 组——请删掉这一行");
                continue;
            }
            String gAt = at + ": group "
                    + (g.name() == null || g.name().isBlank() ? "(未命名)" : g.name());
            if (g.name() == null || g.name().isBlank()) {
                errors.add(gAt + " 的 name 不能为空——空名字没法定位报错");
            } else if (!groupNames.add(g.name())) {
                errors.add(gAt + " 的 name 重复——同一个 drop 内组名必须唯一");
            }
            if (g.entries().isEmpty()) {
                errors.add(gAt + " 的 entries 不能为空——空组等于写错");
                continue;
            }
            int sumOdds = 0;
            int idx = 0;
            for (DropDef.Item e : g.entries()) {
                idx++;
                if (e == null) {
                    errors.add(gAt + " 的 entry[" + idx + "] 是 null——请删掉这一行");
                    continue;
                }
                String eAt = gAt + " 的 entry[" + idx + "]";
                if (e.odds() < 1 || e.odds() > 10000) {
                    errors.add(eAt + " 的 odds=" + e.odds()
                            + "：entry 存在就必须配 odds（万分比，1~10000）");
                } else {
                    sumOdds += e.odds();
                }
                if (e.count() < 0) {
                    errors.add(eAt + " 的 count 不能为负，实际 " + e.count() + "（负数会变成扣资产）");
                }
                if (e.min() < 0 || e.max() < 0) {
                    errors.add(eAt + " 的 min/max 不能为负（实际 min=" + e.min()
                            + " max=" + e.max() + "）");
                } else if (e.max() > 0 && e.min() > e.max()) {
                    errors.add(eAt + " 的 min=" + e.min() + " 大于 max=" + e.max() + "——区间反了");
                }
                if (e.min() > 0 && e.max() == 0) {
                    errors.add(eAt + " 的 min=" + e.min() + " 但 max=0：要么补上 max（区间），"
                            + "要么把 min 也写 0 用 count 表达固定数量");
                }
                if (e.min() == 0 && e.max() == 0 && e.count() <= 0) {
                    errors.add(eAt + " 没有数量：既没有区间（min/max 都是 0）也没有正的 count");
                }
                // key 的口径与 items 段完全一致：货币，或道具注册表里已登记且 nameTerm 可解析。
                if (!oneOf(ItemKeys.CURRENCIES, e.key())) {
                    ItemDef item = cfg.items().get(e.key());
                    if (item == null) {
                        errors.add(eAt + " 的 key=" + e.key() + " 既不是货币（"
                                + new TreeSet<>(ItemKeys.CURRENCIES) + "），也没有在道具注册表"
                                + "（item 表）里注册——玩家会领到一个不存在的道具");
                    } else if (cfg.terms().get(item.nameTerm()) == null) {
                        errors.add(eAt + " 的 key=" + e.key() + " 的 nameTerm="
                                + item.nameTerm() + " 在 term.json 里不存在（item 表）");
                    }
                }
            }
            if (sumOdds > 10000) {
                errors.add(gAt + " 的 odds 之和是 " + sumOdds
                        + "，超过 10000（万分比上限）——请调低各 entry 的 odds");
            } else if (sumOdds == 0) {
                errors.add(gAt + " 的 odds 之和是 0——这一组永远不可能命中"
                        + "（玩家永远拿不到，而且没有任何报错能指向它）");
            }
        }
    }
    private void validateGachas(List<String> errors, SharedConfig cfg) {
        for (GachaDef g : cfg.gachas().values()) {
            String at = "gacha id=" + g.id();
            checkTermRef(errors, at, "nameTerm", g.nameTerm(), "GACHA_NAME", cfg);
            if (!oneOf(ItemKeys.CURRENCIES, g.costKey())) {
                errors.add(at + ": costKey=" + g.costKey() + " 不是货币");
            }
            if (g.costSingle() <= 0 || g.costTen() <= 0 || g.costTen() > g.costSingle() * 10) {
                errors.add(at + ": 价格必须为正，且十连不得贵于 10 次单抽（单抽 " + g.costSingle()
                        + "，十连 " + g.costTen() + "）");
            }
            if (g.pityCount() <= 0) {
                errors.add(at + ": pityCount 必须为正");
            }
            if (g.items() == null || g.items().isEmpty()) {
                errors.add(at + ": items 不能为空");
                continue;
            }
            long total = 0;
            boolean hasPity = false;
            boolean hasTen = false;
            Set<Integer> seen = new HashSet<>();
            for (GachaDef.Item it : g.items()) {
                RoleDef r = cfg.roles().get(it.roleId());
                if (r == null || !r.isHero()) {
                    errors.add(at + ": roleId=" + it.roleId() + " 不是武将卡（君主模板与小兵不进卡池）");
                    continue;
                }
                if (it.weight() <= 0) {
                    errors.add(at + ": roleId=" + it.roleId() + " 的 weight 必须为正（不想出就别放进池）");
                }
                if (!seen.add(it.roleId())) {
                    errors.add(at + ": roleId=" + it.roleId() + " 重复出现，公示时会显示两行");
                }
                total += it.weight();
                hasPity |= r.rarity() >= g.pityRarity();
                hasTen |= r.rarity() >= g.tenRarity();
            }
            if (total != GachaDef.TOTAL_WEIGHT) {
                errors.add(at + ": 权重合计必须恰好 " + GachaDef.TOTAL_WEIGHT + "（万分比），实际 " + total
                        + "——否则公示的百分比加起来不是 100%");
            }
            if (!hasPity) {
                errors.add(at + ": 池中没有 ≥" + g.pityRarity() + " 星的卡，硬保底触发时无卡可出");
            }
            if (!hasTen) {
                errors.add(at + ": 池中没有 ≥" + g.tenRarity() + " 星的卡，十连保底触发时无卡可出");
            }
        }
    }

    private void validateChapters(List<String> errors, SharedConfig cfg) {
        Set<Integer> orders = new java.util.HashSet<>();
        for (ChapterDef c : cfg.chapters().values()) {
            String at = "chapter id=" + c.id();
            if (c.id() <= 0) {
                errors.add(at + ": id 必须为正数");
            }
            if (c.order() <= 0 || !orders.add(c.order())) {
                errors.add(at + ": order 必须为正且不重复，实际 " + c.order()
                        + "（两章同 order 时「下一关是哪关」没有唯一答案）");
            }
            checkTermRef(errors, at, "nameTerm", c.nameTerm(), "CHAPTER_NAME", cfg);
        }
    }

    private void validateStages(List<String> errors, SharedConfig cfg) {
        long roundCap = cfg.consts().containsKey("battle.max_rounds")
                ? cfg.requireConst("battle.max_rounds") : Long.MAX_VALUE;
        long maxUnits = cfg.consts().containsKey("formation.max_warriors")
                ? cfg.requireConst("formation.max_warriors") + 1 : 6;
        Set<String> chapterOrders = new java.util.HashSet<>();
        // 墙（wall=true）必须是章末关、且每章至多一道：先算出每章最大的 order 与墙数，再回头核对。
        // 为什么要在校验期拦：墙的位置错了，验收照样能跑完，只是验的不是那一关——
        // 这种错靠「跑绿了」兜不住，必须在启动期就炸出来。
        Map<Integer, Integer> lastOrderOfChapter = new LinkedHashMap<>();
        for (StageDef st : cfg.stages().values()) {
            lastOrderOfChapter.merge(st.chapterId(), st.order(), Math::max);
        }
        for (StageDef st : cfg.stages().values()) {
            String at = "stage id=" + st.id();
            if (st.id() <= 0) {
                errors.add(at + ": id 必须为正数");
            }
            if (!cfg.chapters().containsKey(st.chapterId())) {
                errors.add(at + ": chapterId=" + st.chapterId() + " 不存在");
            }
            if (st.order() <= 0 || !chapterOrders.add(st.chapterId() + ":" + st.order())) {
                errors.add(at + ": 章内 order 必须为正且不重复，实际 " + st.order());
            }
            if (st.wall()) {
                int last = lastOrderOfChapter.getOrDefault(st.chapterId(), 0);
                if (st.order() != last) {
                    errors.add(at + ": wall=true 的关卡必须是本章最后一关（本章最大 order=" + last
                            + "，实际 " + st.order() + "）");
                }
            }
            checkTermRef(errors, at, "nameTerm", st.nameTerm(), "STAGE_NAME", cfg);
            if (st.plotBefore() != StageDef.NONE) {
                checkTermRef(errors, at, "plotBefore", st.plotBefore(), "PLOT", cfg);
            }
            if (st.plotAfter() != StageDef.NONE) {
                checkTermRef(errors, at, "plotAfter", st.plotAfter(), "PLOT", cfg);
            }
            if (st.stamina() < 0) {
                errors.add(at + ": stamina 不能为负");
            }
            if (st.maxRounds() <= 0 || st.maxRounds() > roundCap) {
                errors.add(at + ": maxRounds 必须在 1~" + roundCap + "（const.battle.max_rounds），实际 "
                        + st.maxRounds());
            }
            for (int dropId : new int[] {st.firstDropId(), st.dropId(), st.idleDropId()}) {
                if (dropId != StageDef.NONE && !cfg.drops().containsKey(dropId)) {
                    errors.add(at + ": 引用了不存在的 drop id=" + dropId);
                }
            }
            validateMonsters(errors, at, st, maxUnits, cfg);
        }
    }

    private void validateMonsters(List<String> errors, String at, StageDef st, long maxUnits,
                                  SharedConfig cfg) {
        if (st.monsters() == null || st.monsters().isEmpty()) {
            errors.add(at + ": monsters 不能为空——没有敌人的关卡开不了打");
            return;
        }
        if (st.monsters().size() > maxUnits) {
            errors.add(at + ": 怪物 " + st.monsters().size() + " 个，超过一方上限 " + maxUnits);
        }
        Set<Integer> slots = new java.util.HashSet<>();
        for (StageDef.Monster m : st.monsters()) {
            String who = at + " monster slot=" + m.slot();
            if (m.slot() < 0 || m.slot() > 8 || !slots.add(m.slot())) {
                errors.add(who + ": slot 必须在 0~8 且不重复（战报 unitId = 阵营 + slot）");
            }
            if (m.level() <= 0) {
                errors.add(who + ": level 必须为正，实际 " + m.level());
            }
            RoleDef r = cfg.roles().get(m.roleId());
            if (r == null) {
                errors.add(who + ": roleId=" + m.roleId() + " 不存在");
                continue;
            }
            if (r.isLord()) {
                errors.add(who + ": roleId=" + m.roleId() + " 是君主模板，不能当怪物");
            }
            if (!CampDef.BONUS_CAMPS.contains(r.camp())) {
                // 魂卡（ANY）的阵营由玩家选，怪物没有玩家，阵营加成就无从统计
                errors.add(who + ": roleId=" + m.roleId() + " 阵营为 " + r.camp()
                        + "，怪物必须是具体阵营");
            }
        }
    }

    /** 孤立词条：term.json 里有、但没有任何表引用。
     *
     * <p>不做成校验错误——删表、改 id 时短暂出现孤立词条是正常过程；
     * 但它一定是「导表遗留」，所以暴露出来，由测试断言当前为 0。
     */
    public Set<Integer> orphanTerms(SharedConfig cfg) {
        Set<Integer> used = new TreeSet<>();
        // 人物级词条（姓名 / 传记）现在挂在 person.json 上，必须按 person 遍历；
        // 还按 role 遍历的话，拆分后全部人物词条都会被误判成孤立。
        for (PersonDef p : cfg.persons().values()) {
            used.add(p.nameTerm());
            used.add(p.bioTerm());
        }
        // 君主模板行不是人物，它自己带 nameTerm/bioTerm（RoleDef 上的这两个字段
        // 只对 LORD 行有效）。漏了这一段，4 行君主模板的 8 个词条会被误判成孤立，
        // 而它们恰恰是君主卡在选职业那一步要显示的字。
        for (RoleDef r : cfg.roles().values()) {
            if (r.isLord()) {
                used.add(r.nameTerm());
                used.add(r.bioTerm());
            } else if (r.isMonster()) {
                used.add(r.nameTerm());
            }
        }
        for (SkillDef s : cfg.skills().values()) {
            used.add(s.nameTerm());
            used.add(s.descTerm());
        }
        for (BuffDef b : cfg.buffs().values()) {
            used.add(b.nameTerm());
            used.add(b.descTerm());
        }
        for (ChapterDef c : cfg.chapters().values()) {
            used.add(c.nameTerm());
        }
        for (GachaDef g : cfg.gachas().values()) {
            used.add(g.nameTerm());
        }
        for (TaskDef t : cfg.tasks().values()) {
            used.add(t.descTerm());
        }
        for (GuideDef g : cfg.guides().values()) {
            used.add(g.nameTerm());
            used.add(g.descTerm());
        }
        for (StageDef st : cfg.stages().values()) {
            used.add(st.nameTerm());
            used.add(st.plotBefore());
            used.add(st.plotAfter());
        }
        // 波 4 的两张表也带词条：碎片名与套装名。漏了它们，
        // 内容线出表后这些词条会被误判成「孤立词条」而被门禁拦下。
        for (CardGrowthDef g : cfg.cardGrowth().values()) {
            used.add(g.shardNameTerm());
        }
        for (EquipSetDef s : cfg.equipSets().values()) {
            used.add(s.nameTerm());
        }
        Set<Integer> orphan = new TreeSet<>(cfg.terms().keySet());
        orphan.removeAll(used);
        return orphan;
    }

    /**
     * 出错信息里要能让人一眼看出是哪张卡/哪个技能，所以这里把词条文本取出来。
     *
     * <p>卡牌的姓名走人物表：{@code role} → {@code person} → 词条。
     * 君主模板行没有人物（{@code personId=0}），它自带 nameTerm，直接取用。
     */
    private static String label(SharedConfig cfg, RoleDef r) {
        int termId;
        if (r.isLord() || r.isMonster()) {
            termId = r.nameTerm();
        } else {
            PersonDef p = cfg.personOf(r);
            if (p == null) {
                return "role#" + r.id();
            }
            termId = p.nameTerm();
        }
        TermDef t = cfg.terms().get(termId);
        return t == null ? "role#" + r.id() : t.text();
    }

    private static String label(SharedConfig cfg, SkillDef s) {
        TermDef t = cfg.terms().get(s.nameTerm());
        return t == null ? "skill#" + s.id() : t.text();
    }
}
