package com.game.config;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/**
 * 加载并校验通过的整套配置，只读。
 *
 * <p>所有 Map 都是 {@link LinkedHashMap} 且构建时按 id 升序填充：
 * 遍历顺序稳定这一点在服务端做日志、跑批模拟、出战报时都会被依赖。
 *
 * <p>整个 {@link ConfigVersion} 一起带进来：版本号不只是给客户端看的字符串，
 * 服务端的版本闸门、{@code /version} 接口都要读它，所以不在这里拆成散字段。
 */
public final class SharedConfig {

    private final ConfigVersion version;
    private final Map<Integer, PersonDef> persons;
    private final Map<Integer, RoleDef> roles;
    private final Map<Integer, SkillDef> skills;
    private final Map<Integer, BuffDef> buffs;
    private final Map<Integer, TermDef> terms;
    private final Map<String, ConstDef> consts;
    private final List<CampDef> camps;
    private final Map<Integer, ChapterDef> chapters;
    private final Map<Integer, StageDef> stages;
    private final Map<Integer, DropDef> drops;
    /** 道具注册表。key 是道具 key（equip.weapon.t1 这种）。 */
    private final Map<String, ItemDef> items;
    /** 卡牌养成表（波 4，可选表；文件不在时是空表）。 */
    private final Map<Integer, CardGrowthDef> cardGrowth;
    /** 装备套装表（波 4，可选表）。 */
    private final Map<Integer, EquipSetDef> equipSets;
    /** 装备强化档位表（波 4，可选表）。 */
    private final Map<Integer, EquipEnhanceDef> equipEnhance;
    private final Map<Integer, EquipDecomposeDef> equipDecompose;
    private final Map<Integer, GachaDef> gachas;
    private final Map<Integer, TaskDef> tasks;
    private final Map<Integer, GuideDef> guides;
    /** 功能码 → 开放规则。 */
    private final Map<String, GuideDef> guideByFeature;
    /** 主线任务按 order 排好。 */
    private final List<TaskDef> mainTasks;
    /** 全部关卡按推关顺序（章节 order → 章内 order）排好，一次算完。 */
    private final List<StageDef> stageOrder;
    /** 惰性构造；不可变对象，多线程下重复构造一次也无害，所以不加锁。 */
    private volatile GrowthCurve growthCurve;
    /** 卡牌养成加成（星级/突破）。惰性构造，同上。 */
    private volatile CardBonus cardBonus;

    SharedConfig(ConfigVersion version,
                 Map<Integer, PersonDef> persons,
                 Map<Integer, RoleDef> roles,
                 Map<Integer, SkillDef> skills,
                 Map<Integer, BuffDef> buffs,
                 Map<Integer, TermDef> terms,
                 Map<String, ConstDef> consts,
                 List<CampDef> camps) {
        this(version, persons, roles, skills, buffs, terms, consts, camps,
                Map.of(), Map.of(), Map.of());
    }

    SharedConfig(ConfigVersion version,
                 Map<Integer, PersonDef> persons,
                 Map<Integer, RoleDef> roles,
                 Map<Integer, SkillDef> skills,
                 Map<Integer, BuffDef> buffs,
                 Map<Integer, TermDef> terms,
                 Map<String, ConstDef> consts,
                 List<CampDef> camps,
                 Map<Integer, ChapterDef> chapters,
                 Map<Integer, StageDef> stages,
                 Map<Integer, DropDef> drops) {
        this(version, persons, roles, skills, buffs, terms, consts, camps, chapters, stages, drops, Map.of());
    }

    SharedConfig(ConfigVersion version,
                 Map<Integer, PersonDef> persons,
                 Map<Integer, RoleDef> roles,
                 Map<Integer, SkillDef> skills,
                 Map<Integer, BuffDef> buffs,
                 Map<Integer, TermDef> terms,
                 Map<String, ConstDef> consts,
                 List<CampDef> camps,
                 Map<Integer, ChapterDef> chapters,
                 Map<Integer, StageDef> stages,
                 Map<Integer, DropDef> drops,
                 Map<Integer, GachaDef> gachas) {
        this(version, persons, roles, skills, buffs, terms, consts, camps, chapters, stages, drops, gachas, Map.of());
    }

    SharedConfig(ConfigVersion version,
                 Map<Integer, PersonDef> persons,
                 Map<Integer, RoleDef> roles,
                 Map<Integer, SkillDef> skills,
                 Map<Integer, BuffDef> buffs,
                 Map<Integer, TermDef> terms,
                 Map<String, ConstDef> consts,
                 List<CampDef> camps,
                 Map<Integer, ChapterDef> chapters,
                 Map<Integer, StageDef> stages,
                 Map<Integer, DropDef> drops,
                 Map<Integer, GachaDef> gachas,
                 Map<Integer, TaskDef> tasks) {
        this(version, persons, roles, skills, buffs, terms, consts, camps, chapters, stages, drops, gachas, tasks,
                Map.of());
    }

    SharedConfig(ConfigVersion version,
                 Map<Integer, PersonDef> persons,
                 Map<Integer, RoleDef> roles,
                 Map<Integer, SkillDef> skills,
                 Map<Integer, BuffDef> buffs,
                 Map<Integer, TermDef> terms,
                 Map<String, ConstDef> consts,
                 List<CampDef> camps,
                 Map<Integer, ChapterDef> chapters,
                 Map<Integer, StageDef> stages,
                 Map<Integer, DropDef> drops,
                 Map<Integer, GachaDef> gachas,
                 Map<Integer, TaskDef> tasks,
                 Map<Integer, GuideDef> guides) {
        this(version, persons, roles, skills, buffs, terms, consts, camps,
                chapters, stages, drops, gachas, tasks, guides, Map.of());
    }

    /**
     * 完整构造：带道具注册表。
     *
     * <p>道具注册表放在参数最后一位：它是后加的表，而前面每个构造器都已被
     * 既有代码与单测占用，插在中间会让所有调用点跟着改一遍。
     */
    SharedConfig(ConfigVersion version,
                 Map<Integer, PersonDef> persons,
                 Map<Integer, RoleDef> roles,
                 Map<Integer, SkillDef> skills,
                 Map<Integer, BuffDef> buffs,
                 Map<Integer, TermDef> terms,
                 Map<String, ConstDef> consts,
                 List<CampDef> camps,
                 Map<Integer, ChapterDef> chapters,
                 Map<Integer, StageDef> stages,
                 Map<Integer, DropDef> drops,
                 Map<Integer, GachaDef> gachas,
                 Map<Integer, TaskDef> tasks,
                 Map<Integer, GuideDef> guides,
                 Map<String, ItemDef> items) {
        this(version, persons, roles, skills, buffs, terms, consts, camps,
                chapters, stages, drops, gachas, tasks, guides, items,
                Map.of(), Map.of(), Map.of(), Map.of());
    }

    /**
     * 完整构造：带道具注册表与波 4 的三张可选表。
     *
     * <p>三张可选表放在最后：它们是后加的，插在中间会让所有调用点跟着改一遍。
     */
    SharedConfig(ConfigVersion version,
                 Map<Integer, PersonDef> persons,
                 Map<Integer, RoleDef> roles,
                 Map<Integer, SkillDef> skills,
                 Map<Integer, BuffDef> buffs,
                 Map<Integer, TermDef> terms,
                 Map<String, ConstDef> consts,
                 List<CampDef> camps,
                 Map<Integer, ChapterDef> chapters,
                 Map<Integer, StageDef> stages,
                 Map<Integer, DropDef> drops,
                 Map<Integer, GachaDef> gachas,
                 Map<Integer, TaskDef> tasks,
                 Map<Integer, GuideDef> guides,
                 Map<String, ItemDef> items,
                 Map<Integer, CardGrowthDef> cardGrowth,
                 Map<Integer, EquipSetDef> equipSets,
                 Map<Integer, EquipEnhanceDef> equipEnhance,
                 Map<Integer, EquipDecomposeDef> equipDecompose) {
        this.version = version;
        this.persons = Collections.unmodifiableMap(new LinkedHashMap<>(persons));
        this.roles = Collections.unmodifiableMap(new LinkedHashMap<>(roles));
        this.skills = Collections.unmodifiableMap(new LinkedHashMap<>(skills));
        this.buffs = Collections.unmodifiableMap(new LinkedHashMap<>(buffs));
        this.terms = Collections.unmodifiableMap(new LinkedHashMap<>(terms));
        this.consts = Collections.unmodifiableMap(new LinkedHashMap<>(consts));
        // 顺序即表内顺序：定数性要求同一份配置每次遍历顺序一致
        this.camps = Collections.unmodifiableList(new ArrayList<>(camps));
        this.chapters = Collections.unmodifiableMap(new LinkedHashMap<>(chapters));
        this.stages = Collections.unmodifiableMap(new LinkedHashMap<>(stages));
        this.drops = Collections.unmodifiableMap(new LinkedHashMap<>(drops));
        this.items = Collections.unmodifiableMap(new LinkedHashMap<>(items));
        this.cardGrowth = Collections.unmodifiableMap(new LinkedHashMap<>(cardGrowth));
        this.equipSets = Collections.unmodifiableMap(new LinkedHashMap<>(equipSets));
        this.equipEnhance = Collections.unmodifiableMap(new LinkedHashMap<>(equipEnhance));
        this.equipDecompose = Collections.unmodifiableMap(new LinkedHashMap<>(equipDecompose));
        this.gachas = Collections.unmodifiableMap(new LinkedHashMap<>(gachas));
        this.tasks = Collections.unmodifiableMap(new LinkedHashMap<>(tasks));
        List<GuideDef> sortedGuides = new ArrayList<>(guides.values());
        sortedGuides.sort(java.util.Comparator.comparingInt(GuideDef::order));
        Map<Integer, GuideDef> g = new LinkedHashMap<>();
        Map<String, GuideDef> byFeature = new LinkedHashMap<>();
        for (GuideDef d : sortedGuides) {
            g.put(d.id(), d);
            byFeature.putIfAbsent(d.feature(), d);
        }
        this.guides = Collections.unmodifiableMap(g);
        this.guideByFeature = Collections.unmodifiableMap(byFeature);
        this.mainTasks = tasks.values().stream()
                .filter(t -> TaskDef.TYPE_MAIN.equals(t.type()))
                .sorted(java.util.Comparator.comparingInt(TaskDef::order))
                .toList();
        List<StageDef> order = new ArrayList<>(stages.values());
        order.sort(java.util.Comparator
                .comparingInt((StageDef st) -> {
                    ChapterDef c = chapters.get(st.chapterId());
                    return c == null ? Integer.MAX_VALUE : c.order();
                })
                .thenComparingInt(StageDef::order)
                .thenComparingInt(StageDef::id));
        this.stageOrder = Collections.unmodifiableList(order);
    }

    /**
     * 单测用的便捷构造：没有 version.json 上下文，词条表、常量表、阵营表给空。
     *
     * <p>只在测试里用——线上必须走 {@link ConfigLoader} 读真实的 version.json，
     * 否则版本号就失去了唯一来源。
     */
    static SharedConfig forTest(String configVersion,
                                Map<Integer, RoleDef> roles,
                                Map<Integer, SkillDef> skills,
                                Map<Integer, BuffDef> buffs) {
        ConfigVersion v = new ConfigVersion(1, configVersion, 0, "0.0.0", "0.0.0",
                "", "test", Map.of());
        return new SharedConfig(v, derivePersonsForTest(roles), roles, skills, buffs,
                Map.of(), Map.of(), List.of());
    }

    /**
     * 单测构造：可以自带阵营表，其余上下文给空。
     *
     * <p>阵营加成的测试需要"用真实的 camp.json，只把别的表换成空"，
     * 所以单独提供一个入口，而不是逼所有测试都去拼一个 List.of()。
     */
    static SharedConfig forTest(String configVersion,
                                Map<Integer, RoleDef> roles,
                                Map<Integer, SkillDef> skills,
                                Map<Integer, BuffDef> buffs,
                                List<CampDef> camps) {
        ConfigVersion v = new ConfigVersion(1, configVersion, 0, "0.0.0", "0.0.0",
                "", "test", Map.of());
        return new SharedConfig(v, derivePersonsForTest(roles), roles, skills, buffs,
                Map.of(), Map.of(), camps);
    }

    /**
     * 单测构造：自带人物表（测 person 相关的校验、以及"同一人物多版本"这类规则时用）。
     *
     * <p>公开的原因很具体：只在 config-loader 内部可见的话，
     * 「同一人物不能上两个版本」这条<b>运行期</b>规则就没法被证明——
     * game-server 的测试需要造一个「关羽有 BASE 和 GOD 两张卡」的配置，
     * 而仓库里的 role.json 里一个人物只有一张卡。
     * 造不出那种配置，就只能测出「两张同 roleId 的卡被拒」，
     * 而那在按 roleId 判和按 personId 判两种实现下都会通过——
     * **一个永远通过的测试等于没有测试**。
     */
    public static SharedConfig forTest(String configVersion,
                                       Map<Integer, PersonDef> persons,
                                       Map<Integer, RoleDef> roles,
                                       Map<Integer, SkillDef> skills,
                                       Map<Integer, BuffDef> buffs,
                                       List<CampDef> camps) {
        ConfigVersion v = new ConfigVersion(1, configVersion, 0, "0.0.0", "0.0.0",
                "", "test", Map.of());
        return new SharedConfig(v, persons, roles, skills, buffs, Map.of(), Map.of(), camps);
    }

    /**
     * 从 role 列表反推一份占位人物表。
     *
     * <p>单测里绝大多数断言跟 personId 无关，而 personId 又成了 role 的必填字段——
     * 逼每个测试手工补人物行只会让人懒得测。这里的占位行保证
     * 「role 引用的 personId 必须存在」这条门禁仍然能真正生效。
     */
    private static Map<Integer, PersonDef> derivePersonsForTest(Map<Integer, RoleDef> roles) {
        Map<Integer, PersonDef> out = new LinkedHashMap<>();
        for (RoleDef r : roles.values()) {
            if (r.personId() != RoleDef.NO_PERSON) {
                out.putIfAbsent(r.personId(), new PersonDef(r.personId(),
                        10001, RoleDef.ALLOWED_ALIGNMENTS.iterator().next(), 40001,
                        new PersonDef.Art("person_" + r.personId(), true)));
            }
        }
        return out;
    }

    public ConfigVersion version() {
        return version;
    }

    public String configVersion() {
        return version.configVersion();
    }

    /** 人物表。key 是 personId。 */
    public Map<Integer, PersonDef> persons() {
        return persons;
    }

    public Optional<PersonDef> person(int id) {
        return Optional.ofNullable(persons.get(id));
    }

    /** 取人物；不存在直接抛，不返回 null。 */
    public PersonDef requirePerson(int id) {
        PersonDef p = persons.get(id);
        if (p == null) {
            throw new ConfigValidationException("person id 不存在: " + id);
        }
        return p;
    }

    /** 卡牌对应的人物。君主模板行（personId=0）没有人物，返回 null。 */
    public PersonDef personOf(RoleDef role) {
        return role.personId() == RoleDef.NO_PERSON ? null : persons.get(role.personId());
    }

    public Map<Integer, RoleDef> roles() {
        return roles;
    }

    public Map<Integer, SkillDef> skills() {
        return skills;
    }

    public Map<Integer, BuffDef> buffs() {
        return buffs;
    }

    /** 阵营加成档位全集，表内顺序。 */
    public List<CampDef> camps() {
        return camps;
    }

    /**
     * 按同阵营人数查加成档位。
     *
     * <p>一个人上阵不加成是**正常玩法**，所以查不到返回 {@link CampDef#NONE}
     * 而不是抛异常；配置本身是否健全由校验器在启动时把关。
     */
    public CampDef campBonus(String camp, int sameCampCount) {
        return CampDef.of(camp, sameCampCount, camps);
    }

    public Map<Integer, TermDef> terms() {
        return terms;
    }

    public Optional<RoleDef> role(int id) {
        return Optional.ofNullable(roles.get(id));
    }

    public RoleDef requireRole(int id) {
        RoleDef r = roles.get(id);
        if (r == null) {
            throw new ConfigValidationException("role id 不存在: " + id);
        }
        return r;
    }

    public SkillDef requireSkill(int id) {
        SkillDef s = skills.get(id);
        if (s == null) {
            throw new ConfigValidationException("skill id 不存在: " + id);
        }
        return s;
    }

    public TermDef requireTerm(int id) {
        TermDef t = terms.get(id);
        if (t == null) {
            throw new ConfigValidationException("term id 不存在: " + id);
        }
        return t;
    }

    /**
     * 取常量。
     *
     * <p>缺 key 直接抛异常，**不返回默认值**——「配置漏了一个常量」如果被默认值兜住，
     * 上线后表现为某个旋钮怎么调都不动，比启动失败难查一百倍。
     */
    public long requireConst(String key) {
        ConstDef c = consts.get(key);
        if (c == null) {
            throw new ConfigValidationException(
                    "const.json 缺少常量 " + key + "（已定义的 key 共 " + consts.size()
                            + " 个，key 拼错或漏配都会走到这里）");
        }
        return c.value();
    }

    /** 取常量并断言它是 int 类型。 */
    public int requireConstInt(String key) {
        ConstDef c = consts.get(key);
        if (c == null) {
            return Math.toIntExact(requireConst(key));
        }
        if (!"int".equals(c.type())) {
            throw new ConfigValidationException(
                    "常量 " + key + " 声明类型为 " + c.type() + "，调用方按 int 使用");
        }
        return Math.toIntExact(c.value());
    }

    /**
     * 等级成长曲线（02 §2.5），首次取用时由 const 表构造。
     *
     * <p>不在构造器里建：单测会造不带 const 表的配置，而它们大多用不到等级成长。
     * 线上配置由校验器在启动时就建一次（缺 key / 溢出都在那里炸），不会拖到第一场战斗。
     */
    public GrowthCurve growthCurve() {
        GrowthCurve c = growthCurve;
        if (c == null) {
            c = GrowthCurve.from(this);
            growthCurve = c;
        }
        return c;
    }

    /** 某张卡在某等级的属性。全项目算等级属性只走这一个入口。 */
    public RoleDef.Stats statsAt(RoleDef role, int level) {
        return role.statsAt(level, growthCurve());
    }

    /**
     * 卡牌养成加成（星级/突破）→ 属性。
     *
     * <p>系数取自 const 表（{@code growth.star_attr_pct} / {@code growth.breakthrough_attr_pct}），
     * 服务端不写死数字——内容线调整养成收益只改表。
     */
    public CardBonus cardBonus() {
        CardBonus b = cardBonus;
        if (b == null) {
            b = new CardBonus(this);
            cardBonus = b;
        }
        return b;
    }

    public Map<String, ConstDef> consts() {
        return consts;
    }

    public Map<Integer, ChapterDef> chapters() {
        return chapters;
    }

    public Map<Integer, StageDef> stages() {
        return stages;
    }

    public Map<Integer, DropDef> drops() {
        return drops;
    }

    /** 道具注册表。key 是道具 key。 */
    public Map<String, ItemDef> items() {
        return items;
    }

    /** 卡牌养成表。key 是 roleId。 */
    public Map<Integer, CardGrowthDef> cardGrowth() {
        return cardGrowth;
    }

    /**
     * 取某个武将卡的养成配置；没有则返回空。
     *
     * <p>不抛异常：表是可选的，缺表时业务层要回「未开放」而不是 500。
     */
    public Optional<CardGrowthDef> cardGrowthOf(int roleId) {
        return Optional.ofNullable(cardGrowth.get(roleId));
    }

    /** 装备套装表。key 是 setId。 */
    public Map<Integer, EquipSetDef> equipSets() {
        return equipSets;
    }

    /** 装备强化档位表。key 是强化等级。 */
    public Map<Integer, EquipEnhanceDef> equipEnhance() {
        return equipEnhance;
    }

    /** 波 5：装备分解口径表（tier → 产出）。可选表，文件不在则空。 */
    public Map<Integer, EquipDecomposeDef> equipDecompose() {
        return equipDecompose;
    }

    /** 取道具；不存在返回空。 */
    public Optional<ItemDef> item(String key) {
        return Optional.ofNullable(items.get(key));
    }

    /** 取道具；不存在直接抛，不返回 null。 */
    public ItemDef requireItem(String key) {
        ItemDef i = items.get(key);
        if (i == null) {
            throw new ConfigValidationException("item key 不存在: " + key);
        }
        return i;
    }

    /** 卡池表。key 是卡池 id。 */
    public Map<Integer, GachaDef> gachas() {
        return gachas;
    }

    /** 任务表。key 是任务 id。 */
    public Map<Integer, TaskDef> tasks() {
        return tasks;
    }

    /** 功能开放规则，按 order 升序。 */
    public Map<Integer, GuideDef> guides() {
        return guides;
    }

    /** 某功能的开放规则；没配置的功能返回 null（= 不受开放控制）。 */
    public GuideDef guideOf(String feature) {
        return guideByFeature.get(feature);
    }

    /** 主线任务链，按 order 升序。 */
    public List<TaskDef> mainTasks() {
        return mainTasks;
    }

    /** 取关卡；不存在直接抛，不返回 null。 */
    public StageDef requireStage(int id) {
        StageDef s = stages.get(id);
        if (s == null) {
            throw new ConfigValidationException("stage id 不存在: " + id);
        }
        return s;
    }

    /**
     * 全部关卡按推关顺序（章节 order → 章内 order）。
     *
     * <p>"下一关是哪关"只认这个顺序，不认 id 大小——id 是给人和外键用的，
     * 中途插一关时不该被迫改后面所有关卡的 id。
     */
    public List<StageDef> stagesInOrder() {
        return stageOrder;
    }

    /** 推关顺序里的前一关；第一关返回 null。 */
    public StageDef previousStage(int stageId) {
        for (int i = 0; i < stageOrder.size(); i++) {
            if (stageOrder.get(i).id() == stageId) {
                return i == 0 ? null : stageOrder.get(i - 1);
            }
        }
        throw new ConfigValidationException("stage id 不存在: " + stageId);
    }

    /** 掉落；id=0 表示无掉落，返回空列表。id 非 0 但不存在直接抛（校验器已保证不会发生）。 */
    public List<DropDef.Item> dropItems(int dropId) {
        if (dropId == StageDef.NONE) {
            return List.of();
        }
        DropDef d = drops.get(dropId);
        if (d == null) {
            throw new ConfigValidationException("drop id 不存在: " + dropId);
        }
        return d.items();
    }
    /**
     * 掉落整行（含权重组）；id=0 表示无掉落，返回 null。id 非 0 但不存在直接抛。
     *
     * <p>为什么单独加这个入口：{@code dropItems()} 只给固定掉落那部分，
     * 概率掉落（权重组）要拿整行才能抽——只给 items 的话，抽取逻辑会被迫
     * 自己去别处找表，schema 与抽取语义就分家了。
     */
    public DropDef drop(int dropId) {
        if (dropId == StageDef.NONE) {
            return null;
        }
        DropDef d = drops.get(dropId);
        if (d == null) {
            throw new ConfigValidationException("drop id 不存在: " + dropId);
        }
        return d;
    }

    /**
     * 某职业的君主属性模板（role.json 里 roleType=LORD 的那一行）。
     *
     * <p>君主卡的属性"按链接职业取用"（00 §2.3）：换链接到别的职业，
     * 模板跟着换。校验器保证四职业各恰好一行，这里查不到就是配置坏了，直接抛。
     */
    public RoleDef lordTemplate(String profession) {
        for (RoleDef r : roles.values()) {
            if (r.isLord() && r.profession().equals(profession)) {
                return r;
            }
        }
        throw new ConfigValidationException("role.json 缺少职业 " + profession + " 的君主模板行");
    }
}
