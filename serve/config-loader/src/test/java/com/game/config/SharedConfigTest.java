package com.game.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.nio.file.Paths;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 配置门禁测试。
 *
 * <p>会真的去读仓库里的 shared-config。目的是让「手改配置写错字段」在 CI 就炸，
 * 而不是等到服务器启动才发现。
 */
class SharedConfigTest {

    private static Path configDir() {
        String prop = System.getProperty("shared.config.dir");
        return Paths.get(prop != null ? prop : "../../shared-config").toAbsolutePath().normalize();
    }

    private static SharedConfig load() {
        return new ConfigLoader().load(configDir());
    }

    @Test
    @DisplayName("仓库里的 shared-config 能通过全部校验")
    void realConfigPassesValidation() {
        SharedConfig cfg = load();

        assertFalse(cfg.configVersion().isBlank(), "configVersion 不能为空");
        // role.json 里现在是 70 张武将卡（MVP 10 + 波 3 扩容 30 + 波 6 第二批 30）+ 4 行君主模板。
        // 两者不能混为一谈：君主模板不进卡池，但它同样是"角色定义"，所以断言要分开数。
        long heroes = cfg.roles().values().stream().filter(RoleDef::isHero).count();
        long lords = cfg.roles().values().stream().filter(RoleDef::isLord).count();
        assertEquals(70, heroes, "武将卡数量应为 70（MVP 10 + 波 3 的 30 + 波 6 的 30）");
        assertEquals(4, lords, "君主模板必须四职业各一行，共 4 行");
        assertFalse(cfg.skills().isEmpty());
        assertFalse(cfg.buffs().isEmpty());
        assertFalse(cfg.terms().isEmpty(), "词条表不能为空，文案必须走 term.json");
    }

    @Test
    @DisplayName("三版本号齐备，且 minClientVersion 不高于 clientVersion")
    void versionFieldsAreSane() {
        ConfigVersion v = load().version();

        assertFalse(v.clientVersion().isBlank(), "clientVersion 不能为空");
        assertFalse(v.minClientVersion().isBlank(), "minClientVersion 不能为空");
        assertTrue(v.sqlVersion() >= 0, "sqlVersion 不能为负");
        assertTrue(ConfigValidator.compareVersions(v.minClientVersion(), v.clientVersion()) <= 0,
                "minClientVersion 不应高于 clientVersion");
    }

    @Test
    @DisplayName("当前版本与基线版本对齐（configVersion 变更必须伴随 sql/client 变更）")
    void currentVersionAlignsWithBaseline() {
        ConfigVersion current = load().version();
        ConfigVersion baseline = new ConfigLoader().loadVersionOnly(configDir());

        List<String> errors = VersionAlignmentChecker.check(current, baseline);
        assertTrue(errors.isEmpty(), "版本对齐校验失败：" + errors);
    }

    @Test
    @DisplayName("版本号只能前进，不能回退")
    void versionCannotGoBackwards() {
        ConfigVersion current = load().version();
        ConfigVersion future = new ConfigVersion(3, "0.2.0", current.sqlVersion() + 1, "0.1.0", "0.1.0", "", "",
                Map.of("role", new ConfigVersion.TableEntry("role.json", 10)));

        List<String> errors = VersionAlignmentChecker.check(current, future);
        assertFalse(errors.isEmpty(), "把当前版本判成「回退」，说明比较方向反了");
    }

    @Test
    @DisplayName("基线 = 当前版本时，单独升 configVersion 必须被拦下")
    void configVersionAloneMustNotPass() {
        // 基线停在上一版是正常的（发布步骤才推进），所以它只能拦住"跨版本"的问题。
        // 真正的风险场景是：本次发布改了表，configVersion 升了，但 sql/client 一个没动。
        // 用"基线与当前一致、只升了 configVersion"来构造这个场景。
        ConfigVersion current = load().version();
        ConfigVersion baseline = new ConfigVersion(3, current.configVersion(),
                current.sqlVersion(), current.clientVersion(), current.minClientVersion(),
                "", "", current.tables());
        ConfigVersion bumped = new ConfigVersion(3, "9.9.9",
                current.sqlVersion(), current.clientVersion(), current.minClientVersion(),
                "", "", current.tables());

        List<String> errors = VersionAlignmentChecker.check(bumped, baseline);
        assertFalse(errors.isEmpty(),
                "只升 configVersion 就放行，说明这条校验没起作用——它正是要防「改了表没人管」");
        assertTrue(errors.stream().anyMatch(m -> m.contains("版本对齐失败")),
                "报错要说清是哪条规则被违反，实际: " + errors);
    }

    @Test
    @DisplayName("新增配置表但不动 clientVersion 必须被拦下")
    void newTableRequiresClientVersionBump() {
        ConfigVersion current = load().version();
        Map<String, ConfigVersion.TableEntry> tables = new LinkedHashMap<>(current.tables());
        tables.put("shop", new ConfigVersion.TableEntry("shop.json", 12));
        ConfigVersion baseline = new ConfigVersion(3, current.configVersion(),
                current.sqlVersion(), current.clientVersion(), current.minClientVersion(),
                "", "", current.tables());
        ConfigVersion withNewTable = new ConfigVersion(3, current.configVersion(),
                current.sqlVersion(), current.clientVersion(), current.minClientVersion(),
                "", "", tables);

        List<String> errors = VersionAlignmentChecker.check(withNewTable, baseline);
        assertTrue(errors.stream().anyMatch(m -> m.contains("clientVersion")),
                "新增配置表却不要求升 clientVersion，客户端会加载不到新表，实际: " + errors);
    }

    @Test
    @DisplayName("每张卡有出处标注，每个人物有定位标签与图鉴传记（人物规范硬要求）")
    void everyRoleHasHistoryTagAndPersonHasAlignment() {
        SharedConfig cfg = load();

        for (RoleDef r : cfg.roles().values()) {
            assertTrue(RoleDef.ALLOWED_HISTORY_TAGS.contains(r.historyTag()),
                    label(cfg, r) + " 缺合法 historyTag: " + r.historyTag());
            if (!r.isHero()) {
                // 君主模板行与怪物行都不是具体人物，personId=0 是占位（2026-10-15 口径）
                assertEquals(RoleDef.NO_PERSON, r.personId(),
                        label(cfg, r) + " 君主模板 / 怪物行的 personId 应为 0");
                continue;
            }
            PersonDef p = cfg.personOf(r);
            assertNotNull(p, label(cfg, r) + " 的 personId=" + r.personId() + " 在 person.json 里找不到");
            assertTrue(PersonDef.ALLOWED_ALIGNMENTS.contains(p.alignment()),
                    label(cfg, r) + " 缺合法 alignment: " + p.alignment());
            assertFalse(cfg.requireTerm(p.bioTerm()).text().isBlank(),
                    label(cfg, r) + " 缺 bioTerm，图鉴要出处");
        }
    }

    @Test
    @DisplayName("词条表里没有孤立条目（导表遗留）")
    void noOrphanTerms() {
        SharedConfig cfg = load();

        Set<Integer> orphan = new ConfigValidator().orphanTerms(cfg);
        // 波 1.5：200 条扩展词条已并入主 term.json（客户端只同步主表）。
        // 但波 1 的七张内容表仍由服务端 Wave1Config 直接读 JSON，SharedConfig 尚未加载它们
        // （schema-change-wave1-content.md 的 E4 待评审项）。这里按权威表的实际引用补齐 used 集合，
        // 让「没有孤儿词条」这条门禁的语义保持不变——只改测试，不改生产加载器。
        orphan.removeAll(waveContentTermRefs());
        assertTrue(orphan.isEmpty(),
                "term.json 有 " + orphan.size() + " 条没有任何表引用的孤立词条: " + orphan
                        + "（删表或改 id 后忘了清词条）");
    }

    /**
     * 波 1/2/3 内容表里实际被引用的词条 id。
     *
     * <p>不再硬编码文件名（波 3 加 commercial/activity 时又漏了一次）：
     * 扫 shared-config 下<b>全部</b> json，跳过词条表自身、版本表与草案表。
     * ConfigLoader 真正加载这些表后可删除本方法。
     */
    private static Set<Integer> waveContentTermRefs() {
        Pattern ref = Pattern.compile("\"(?:nameTerm|descTerm|bodyTerm|termId|titleTerm|iconTerm)\"\\s*:\\s*(\\d+)");
        Set<Integer> used = new TreeSet<>();
        java.io.File dir = configDir().toFile();
        java.io.File[] files = dir == null ? null : dir.listFiles((d, n) -> n.endsWith(".json"));
        if (files == null) {
            return used;
        }
        for (java.io.File f : files) {
            String name = f.getName();
            if (name.equals("term.json") || name.startsWith("version") || name.contains("proposal")) {
                continue;
            }
            try {
                Matcher m = ref.matcher(Files.readString(f.toPath()));
                while (m.find()) {
                    used.add(Integer.parseInt(m.group(1)));
                }
            } catch (java.io.IOException e) {
                throw new AssertionError("读内容表失败：" + name, e);
            }
        }
        return used;
    }

    @Test
    @DisplayName("阵营只有魏蜀吴神魔五阵营，职业只有武将谋士辅助护卫")
    void campsAndProfessionsAreFiveAndFour() {
        SharedConfig cfg = load();

        for (RoleDef r : cfg.roles().values()) {
            assertTrue(RoleDef.CAMPS.contains(r.camp()),
                    label(cfg, r) + " 阵营越界: " + r.camp() + "（群雄请用 GOD/DEMON，魂卡与君主卡用 ANY）");
            assertTrue(RoleDef.PROFESSIONS.contains(r.profession()),
                    label(cfg, r) + " 职业越界: " + r.profession());
        }
        for (String p : RoleDef.PROFESSIONS) {
            assertTrue(cfg.roles().values().stream().anyMatch(r -> p.equals(r.profession())),
                    "首批武将里没有 " + p + " 职业");
        }
    }

    @Test
    @DisplayName("武将卡 4 槽：1/2 主动、3/4 被动；君主模板 4 槽全 0")
    void everyRoleHasFourSkillSlots() {
        SharedConfig cfg = load();

        for (RoleDef r : cfg.roles().values()) {
            assertEquals(RoleDef.SKILL_SLOTS, r.skills().size(), label(cfg, r) + " 技能槽数应为 4");

            if (r.isLord()) {
                // 君主卡自身不带技能，4 槽全部来自技能库（君主习技）。
                // 这里断言全 0 而不是跳过：真填了技能就是"君主自带一个学不掉的技能"。
                for (int i = 0; i < r.skills().size(); i++) {
                    assertEquals(0, r.skills().get(i),
                            label(cfg, r) + " 君主模板 4 槽必须全 0（技能来自技能库），"
                                    + "但槽 " + (i + 1) + " 填了 " + r.skills().get(i));
                }
                continue;
            }
            if (r.isMonster()) {
                // 小兵允许空槽（只会普攻），非 0 的必须存在
                for (int id : r.skills()) {
                    assertTrue(id == 0 || cfg.skills().containsKey(id),
                            label(cfg, r) + " 引用了不存在的 skillId " + id);
                }
                continue;
            }

            for (int i = 0; i < r.skills().size(); i++) {
                SkillDef s = cfg.skills().get(r.skills().get(i));
                assertTrue(s != null, label(cfg, r) + " 技能槽引用了不存在的 skillId");
                String want = i < 2 ? "ACTIVE" : "PASSIVE";
                assertEquals(want, s.slotType(),
                        label(cfg, r) + " 槽 " + (i + 1) + " 放了 slotType=" + s.slotType()
                                + "，槽 1/2 必须主动、槽 3/4 必须被动");
                assertFalse(s.builtIn(), label(cfg, r) + " 不该把引擎内置技能装进槽位");
            }
        }
    }

    @Test
    @DisplayName("被动技写明触发时机，主动技只能是 TURN_READY")
    void triggersAreCoherent() {
        SharedConfig cfg = load();

        for (SkillDef s : cfg.skills().values()) {
            assertFalse(s.trigger() == null || s.trigger().on() == null,
                    "skill " + s.id() + " 缺 trigger.on");
            if ("ACTIVE".equals(s.slotType())) {
                assertEquals("TURN_READY", s.trigger().on(),
                        "skill " + s.id() + " 主动技的触发时机只能是 TURN_READY");
            }
            if ("HP_BELOW".equals(s.trigger().on())) {
                assertTrue(s.trigger().pct() != null && s.trigger().pct() > 0,
                        "skill " + s.id() + " HP_BELOW 必须带 pct");
                assertTrue(s.trigger().limitPerBattle() != null
                                && s.trigger().limitPerBattle() >= 1,
                        "skill " + s.id() + " HP_BELOW 必须带 limitPerBattle，否则每回合都会触发");
            }
        }
    }

    @Test
    @DisplayName("武将引用的技能、技能引用的 buff 全部可解析")
    void referencesResolve() {
        SharedConfig cfg = load();

        for (SkillDef s : cfg.skills().values()) {
            for (SkillDef.Effect e : s.effects()) {
                if ("BUFF".equals(e.type()) || "DEBUFF".equals(e.type())) {
                    assertTrue(cfg.buffs().containsKey(e.buffId()),
                            "skill " + s.id() + " 的 buffId 无法解析: " + e.buffId());
                }
            }
        }
    }

    @Test
    @DisplayName("数值表里不许出现字面量文案（铁律 8）")
    void literalTextIsRejected() {
        RoleDef leaky = role(90001, "泄漏甲", "SHU", "WARRIOR",
                List.of(20001, 20101, 20102, 20103));
        // 直接给 camp 塞一句人话，模拟「在数值表里写文案」这个错误
        RoleDef broken = new RoleDef(leaky.id(), leaky.personId(), leaky.version(),
                RoleDef.NO_TERM, RoleDef.NO_TERM,
                leaky.roleType(), leaky.rarity(),
                "蜀国阵营", leaky.profession(), leaky.historyTag(),
                leaky.base(), leaky.skills(),
                leaky.pointsPerLevel(), leaky.pointValue(), leaky.rarityColor(), leaky.art());

        List<String> errors = validateOnly(broken);

        assertTrue(errors.stream().anyMatch(m -> m.contains("字面量文案")),
                "数值表里的字面量文案没被拦下，实际: " + errors);
    }

    @Test
    @DisplayName("词条类型用错必须被拦下（描述词条不能塞进名字位）")
    void wrongTermTypeIsRejected() {
        // 拿关羽的 NAME 词条 10001 去当 bioTerm（应为 BIO）。
        // bioTerm 现在在 person.json 上（2026-10-15 拆表），所以这条测人物表。
        PersonDef mixed = new PersonDef(501, 10001, "武圣", 10001,
                new PersonDef.Art("person_501", true));

        List<String> errors = validateOnly(role(10001, "词条串位", "SHU", "WARRIOR",
                List.of(20001, 20101, 20102, 20103)), mixed);

        assertTrue(errors.stream().anyMatch(m -> m.contains("应引用 BIO")),
                "词条类型用错却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("人物引用不存在的词条必须被拦下")
    void missingTermIsRejected() {
        // 拆表后姓名/传记挂在 person.json 上，所以这条门禁在人物表上测。
        // 999999 是词条表里没有的 id，图鉴那一页会直接空白且不报错。
        PersonDef ghost = new PersonDef(501, 10001, "武圣", 999999,
                new PersonDef.Art("person_501", true));
        RoleDef card = role(90003, "幽灵乙", "SHU", "WARRIOR",
                List.of(20001, 20101, 20102, 20103));

        List<String> errors = validateOnly(card, ghost);

        assertTrue(errors.stream().anyMatch(m -> m.contains("不存在的词条")),
                "人物引用了不存在的词条却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("卡牌指向不存在的 personId 必须被拦下")
    void missingPersonIsRejected() {
        RoleDef ghost = role(90003, "幽灵乙", "SHU", "WARRIOR",
                List.of(20001, 20101, 20102, 20103));
        RoleDef broken = new RoleDef(ghost.id(), 999999, ghost.version(),
                RoleDef.NO_TERM, RoleDef.NO_TERM,
                ghost.roleType(), ghost.rarity(), ghost.camp(),
                ghost.profession(), ghost.historyTag(),
                ghost.base(), ghost.skills(),
                ghost.pointsPerLevel(), ghost.pointValue(), ghost.rarityColor(), ghost.art());

        List<String> errors = validateOnly(broken);

        assertTrue(errors.stream().anyMatch(m -> m.contains("person.json 里不存在")),
                "personId 指向不存在的人物却校验通过，实际: " + errors);
    }

    // ---------------------------------------------- 人物版本口径（02 §4.1 拆表）

    /** 换掉 personId / version / historyTag 的武将卡，其余沿用 role() 默认值。 */
    private static RoleDef heroOfVersion(int id, int personId, String version, String historyTag) {
        RoleDef b = role(id, "换版本", "SHU", "WARRIOR",
                List.of(20001, 20101, 20102, 20103));
        return new RoleDef(b.id(), personId, version,
                RoleDef.NO_TERM, RoleDef.NO_TERM,
                b.roleType(), b.rarity(), b.camp(), b.profession(), historyTag,
                b.base(), b.skills(),
                b.pointsPerLevel(), b.pointValue(), b.rarityColor(), b.art());
    }

    /** 换掉 nameTerm / bioTerm 的君主模板行。 */
    private static RoleDef lordWithTerms(int nameTerm, int bioTerm) {
        RoleDef b = lordRow("WARRIOR");
        return new RoleDef(b.id(), b.personId(), b.version(), nameTerm, bioTerm,
                b.roleType(), b.rarity(), b.camp(), b.profession(), b.historyTag(),
                b.base(), b.skills(), b.pointsPerLevel(), b.pointValue(),
                b.rarityColor(), b.art());
    }

    @Test
    @DisplayName("同一 personId 下同一个 version 出现两次必须被拦下")
    void duplicateVersionIsRejected() {
        // 这两条都指向关羽（personId=501），都自称 BASE。
        // 重复的后果不是"表难看"：两行数值可以不同，而抽卡进的是哪一行成了不确定的事。
        RoleDef base = heroOfVersion(90041, 501, RoleDef.V_BASE, "正史");
        RoleDef alsoBase = heroOfVersion(90042, 501, RoleDef.V_BASE, "正史");
        RoleDef god = heroOfVersion(90043, 501, RoleDef.V_GOD, "虚构");

        List<String> errors = validateWithRoles(Map.of(
                base.id(), base, alsoBase.id(), alsoBase, god.id(), god));

        assertTrue(errors.stream().anyMatch(m -> m.contains("版本出现了两次")),
                "同一人物同一版本出现两行却校验通过，实际: " + errors);
        // 同一 personId 下不同 version 是合法的（一人多卡），不能被误伤
        assertFalse(errors.stream().anyMatch(m -> m.contains("id=90043")),
                "GOD 版本被当成了重复——一人多版本是拆表的前提，不能误伤，实际: " + errors);
    }

    @Test
    @DisplayName("GOD / DEMON / SOUL 版本把出处标成正史必须被拦下")
    void fictionalVersionMustBeTaggedFictional() {
        RoleDef godAsHistory = heroOfVersion(90044, 501, RoleDef.V_GOD, "正史");

        List<String> errors = validateWithRoles(Map.of(godAsHistory.id(), godAsHistory));

        assertTrue(errors.stream().anyMatch(m -> m.contains("historyTag 必须是「虚构」")),
                "神版本标成正史却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("未知 version 必须被拦下（多版本卡上线前就把取值锁死）")
    void unknownVersionIsRejected() {
        RoleDef weird = heroOfVersion(90045, 501, "SUPREME", "虚构");

        List<String> errors = validateWithRoles(Map.of(weird.id(), weird));

        assertTrue(errors.stream().anyMatch(m -> m.contains("version 必须是")),
                "未知 version 却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("武将卡不能占 personId=0（那是君主模板行的位置）")
    void heroWithNoPersonIsRejected() {
        RoleDef orphan = heroOfVersion(90046, RoleDef.NO_PERSON, RoleDef.V_BASE, "正史");

        List<String> errors = validateWithRoles(Map.of(orphan.id(), orphan));

        assertTrue(errors.stream().anyMatch(m -> m.contains("只允许君主模板行")),
                "武将卡 personId=0 却校验通过——武将卡没有人物，图鉴与传记会永远查不到，实际: " + errors);
    }

    @Test
    @DisplayName("武将卡自带 nameTerm/bioTerm 必须被拦下（名字只能有一个来源）")
    void heroWithOwnNameTermIsRejected() {
        RoleDef b = role(90047, "自带名字", "SHU", "WARRIOR",
                List.of(20001, 20101, 20102, 20103));
        RoleDef broken = new RoleDef(b.id(), b.personId(), b.version(),
                10001, 40001,
                b.roleType(), b.rarity(), b.camp(), b.profession(), b.historyTag(),
                b.base(), b.skills(),
                b.pointsPerLevel(), b.pointValue(), b.rarityColor(), b.art());

        List<String> errors = validateOnly(broken);

        assertTrue(errors.stream().anyMatch(m -> m.contains("nameTerm / bioTerm 必须为")),
                "武将卡又填了一份人物名却校验通过——两处都能写名字，"
                        + "改图鉴文案的人一定会改错地方，实际: " + errors);
    }

    @Test
    @DisplayName("君主模板行缺 nameTerm 必须被拦下（选职业那一步要有名字可显示）")
    void lordWithoutNameTermIsRejected() {
        List<String> errors = validateWithRoles(Map.of(
                lordRow("WARRIOR").id(), lordWithTerms(RoleDef.NO_TERM, 40011)));

        assertTrue(errors.stream().anyMatch(m -> m.contains("nameTerm 必须是正数的词条 id")),
                "君主模板没有名字却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("君主模板行的 nameTerm 塞了 BIO 词条必须被拦下")
    void lordWithWrongTermTypeIsRejected() {
        List<String> errors = validateWithRoles(Map.of(
                lordRow("WARRIOR").id(), lordWithTerms(40011, 40011)));

        assertTrue(errors.stream().anyMatch(m -> m.contains("nameTerm 应引用 NAME")),
                "君主模板的名字位放了 BIO 词条却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("当前配置的 10 张武将卡全部是 BASE 版本，且人物数与卡数对得上")
    void shippedVersionsAreAllBase() {
        SharedConfig cfg = load();

        Set<Integer> heroPersonIds = new TreeSet<>();
        for (RoleDef r : cfg.roles().values()) {
            if (!r.isHero()) {
                continue;
            }
            assertEquals(RoleDef.V_BASE, r.version(),
                    label(cfg, r) + " 首批卡应当全是 BASE 版本，实际 " + r.version());
            assertTrue(heroPersonIds.add(r.personId()),
                    "personId=" + r.personId() + " 被两张武将卡同时用了");
        }
        // 现在 10 人 10 卡。将来出多版本时这条会失败——那时它是提醒，不是阻碍：
        // 把断言改成"每张卡都能解析到一个真实人物"即可。
        assertEquals(cfg.persons().size(), heroPersonIds.size(),
                "人物数(" + cfg.persons().size() + ") 与武将卡数(" + heroPersonIds.size()
                        + ") 对不上：要么有人物没有卡，要么同一人物占了多张卡位");
    }

    @Test
    @DisplayName("「群」阵营必须被拦下：只有五阵营 + ANY")
    void groupCampIsRejected() {
        RoleDef rogue = role(90004, "群雄甲", "群", "WARRIOR",
                List.of(20001, 20101, 20102, 20103));

        List<String> errors = validateOnly(rogue);

        assertTrue(errors.stream().anyMatch(m -> m.contains("camp")),
                "写了「群」阵营却校验通过，说明门禁没跟上总计划 v1.5，实际: " + errors);
    }

    @Test
    @DisplayName("职业用旧分类（TANK/DPS）必须被拦下")
    void legacyProfessionIsRejected() {
        RoleDef legacy = role(90005, "旧分类乙", "SHU", "TANK",
                List.of(20001, 20101, 20102, 20103));

        List<String> errors = validateOnly(legacy);

        assertTrue(errors.stream().anyMatch(m -> m.contains("profession")),
                "职业仍能用 TANK/DPS 通过，说明口径没收干净，实际: " + errors);
    }

    @Test
    @DisplayName("技能槽不是 4 个必须被拦下")
    void wrongSkillSlotCountIsRejected() {
        RoleDef three = role(90006, "三槽丙", "SHU", "WARRIOR", List.of(20001, 20101, 20102));

        List<String> errors = validateOnly(three);

        assertTrue(errors.stream().anyMatch(m -> m.contains("正好 4 个")),
                "三槽卡却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("被动技放进主动槽必须被拦下")
    void passiveInActiveSlotIsRejected() {
        RoleDef swapped = role(90007, "错槽丁", "WEI", "GUARD",
                List.of(20006, 20152, 20153, 20007));

        List<String> errors = validateOnly(swapped);

        assertTrue(errors.stream().anyMatch(m -> m.contains("槽 1")),
                "被动技放主动槽却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("引擎内置技能（普攻）不能被卡牌占用槽位")
    void builtInSkillCannotOccupySlot() {
        RoleDef cheat = role(90008, "偷普攻戊", "SHU", "WARRIOR",
                List.of(20999, 20101, 20102, 20103));

        List<String> errors = validateOnly(cheat);

        assertTrue(errors.stream().anyMatch(m -> m.contains("内置")),
                "把普攻装进技能槽却校验通过，实际: " + errors);
    }

    // ---------------------------------------------------------- 君主模板门禁

    /** 拿真实的君主模板行，只把要测的那一项改坏。 */
    private static RoleDef lordRow(String profession) {
        return load().roles().values().stream()
                .filter(r -> r.isLord() && profession.equals(r.profession()))
                .findFirst()
                .orElseThrow(() -> new AssertionError("配置里找不到 " + profession + " 的君主模板行"));
    }

    private static RoleDef withLord(RoleDef src, int rarity, String camp,
                                    List<Integer> skills, int pointsPerLevel,
                                    RoleDef.PointValue pv) {
        return new RoleDef(src.id(), src.personId(), src.version(),
                src.nameTerm(), src.bioTerm(),
                src.roleType(), rarity, camp,
                src.profession(), src.historyTag(),
                src.base(), skills, pointsPerLevel, pv,
                src.rarityColor(), src.art());
    }

    private static List<String> validateWithRoles(Map<Integer, RoleDef> roles) {
        SharedConfig real = load();
        Map<Integer, RoleDef> merged = new LinkedHashMap<>(real.roles());
        merged.putAll(roles);
        return validateWithPersons(real.persons(), merged);
    }

    @Test
    @DisplayName("君主模板填了星级必须被拦下（无星级是潜能点的前提）")
    void lordWithRarityIsRejected() {
        RoleDef src = lordRow("WARRIOR");
        RoleDef broken = withLord(src, 5, "ANY", src.skills(), src.pointsPerLevel(), src.pointValue());

        List<String> errors = validateWithRoles(Map.of(src.id(), broken));

        assertTrue(errors.stream().anyMatch(m -> m.contains("rarity")),
                "君主模板带了 rarity 却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("君主模板 camp 不是 ANY 必须被拦下（阵营归玩家选）")
    void lordWithFixedCampIsRejected() {
        RoleDef src = lordRow("GUARD");
        RoleDef broken = withLord(src, 0, "SHU", src.skills(), src.pointsPerLevel(), src.pointValue());

        List<String> errors = validateWithRoles(Map.of(src.id(), broken));

        assertTrue(errors.stream().anyMatch(m -> m.contains("camp 必须是 ANY")),
                "君主模板写死阵营却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("君主模板自带技能必须被拦下（技能只能来自技能库）")
    void lordWithOwnSkillIsRejected() {
        RoleDef src = lordRow("STRATEGIST");
        RoleDef broken = withLord(src, 0, "ANY",
                List.of(20011, 0, 0, 0), src.pointsPerLevel(), src.pointValue());

        List<String> errors = validateWithRoles(Map.of(src.id(), broken));

        assertTrue(errors.stream().anyMatch(m -> m.contains("必须为 0")),
                "君主模板自带技能却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("君主模板缺一个职业必须被拦下（少了它玩家选该职业就没君主）")
    void missingLordProfessionIsRejected() {
        SharedConfig real = load();
        Map<Integer, RoleDef> merged = new LinkedHashMap<>(real.roles());
        // 真的把辅助的君主模板行删掉（模拟"导表时漏了一行"）
        merged.entrySet().removeIf(e -> e.getValue().isLord()
                && "SUPPORT".equals(e.getValue().profession()));

        List<String> errors = validateWithPersons(real.persons(), merged);

        assertTrue(errors.stream().anyMatch(m -> m.contains("缺少职业 SUPPORT 的君主模板行")),
                "少一个职业的君主模板却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("roleType 写错必须被拦下（两套规则靠它分流，认错就全错）")
    void unknownRoleTypeIsRejected() {
        RoleDef src = lordRow("WARRIOR");
        RoleDef broken = new RoleDef(src.id(), src.personId(), src.version(),
                src.nameTerm(), src.bioTerm(), "KING",
                src.rarity(), src.camp(), src.profession(), src.historyTag(),
                src.base(), src.skills(), src.pointsPerLevel(), src.pointValue(),
                src.rarityColor(), src.art());

        List<String> errors = validateWithRoles(Map.of(src.id(), broken));

        assertTrue(errors.stream().anyMatch(m -> m.contains("roleType")),
                "roleType 非法却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("武将卡不该带潜能点字段（那是君主专属口径）")
    void heroWithPointValueIsRejected() {
        RoleDef ok = role(90021, "测试武将", "SHU", "WARRIOR",
                List.of(20001, 20101, 20102, 20103));
        RoleDef broken = new RoleDef(ok.id(), ok.personId(), ok.version(),
                RoleDef.NO_TERM, RoleDef.NO_TERM,
                ok.roleType(), ok.rarity(), ok.camp(), ok.profession(), ok.historyTag(),
                ok.base(), ok.skills(), 5,
                new RoleDef.PointValue(120, 12, 10, 10, 1), ok.rarityColor(), ok.art());

        List<String> errors = validateOnly(broken);

        assertTrue(errors.stream().anyMatch(m -> m.contains("pointsPerLevel")),
                "武将卡带潜能点却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("物防/法防缺一个或非正数必须被拦（防御已拆成两个，缺一个等于某类伤害不减免）")
    void brokenDefenseIsRejected() {
        RoleDef ok = role(90031, "测试武将", "SHU", "WARRIOR",
                List.of(20001, 20101, 20102, 20103));

        RoleDef zeroMdef = new RoleDef(ok.id(), ok.personId(), ok.version(),
                RoleDef.NO_TERM, RoleDef.NO_TERM,
                ok.roleType(), ok.rarity(), ok.camp(), ok.profession(), ok.historyTag(),
                new RoleDef.Stats(ok.base().hp(), ok.base().atk(), ok.base().pdef(), 0L,
                        ok.base().spd()),
                ok.skills(), 0, null, ok.rarityColor(), ok.art());

        List<String> errors = validateOnly(zeroMdef);

        assertTrue(errors.stream().anyMatch(m -> m.contains("mdef")),
                "base.mdef 为 0 却校验通过，实际: " + errors);
    }

    // ---------------------------------------------------------- 阵营加成

    private static List<CampDef> camps() {
        return load().camps();
    }

    private static List<String> validateCamps(List<CampDef> rows) {
        SharedConfig real = load();
        return new ConfigValidator().validate(
                SharedConfig.forTest("t", real.roles(), real.skills(), real.buffs(), rows), null);
    }

    @Test
    @DisplayName("阵营加成按人数分档查得到，且人数越多加成越高")
    void campBonusScalesWithCount() {
        List<CampDef> rows = camps();
        assertFalse(rows.isEmpty(), "camp.json 不能为空");

        CampDef two = CampDef.of("SHU", 2, rows);
        CampDef three = CampDef.of("SHU", 3, rows);
        CampDef five = CampDef.of("SHU", 5, rows);

        assertTrue(two.atkPct() > 0 && three.atkPct() > 0 && five.atkPct() > 0,
                "2/3/5 人上阵都应有加成");
        assertTrue(three.atkPct() > two.atkPct() && five.atkPct() > three.atkPct(),
                "凑更多同阵营必须拿到更高加成，否则与玩法目标相反");
    }

    @Test
    @DisplayName("一个人上阵不加成，且不报错（这是正常玩法不是配置错误）")
    void singleUnitGetsNoBonus() {
        assertSame(CampDef.NONE, CampDef.of("SHU", 1, camps()));
        assertSame(CampDef.NONE, CampDef.of("ANY", 3, camps()),
                "ANY 是「由玩家选择」，不能作为加成归属");
        assertSame(CampDef.NONE, CampDef.of("不存在的阵营", 3, camps()));
    }

    @Test
    @DisplayName("神/魔从 1 人起算，魏蜀吴从 2 人起算")
    void godAndDemonStartAtOne() {
        assertSame(CampDef.NONE, CampDef.of("SHU", 1, camps()));
        assertTrue(CampDef.of("GOD", 1, camps()).atkPct() > 0,
                "神阵营 1 人就该有加成（const 注释里写了神/魔可从 1 人起算）");
        assertTrue(CampDef.of("DEMON", 1, camps()).atkPct() > 0);
    }

    @Test
    @DisplayName("档位重叠必须被拦（否则「2 人算哪档」没有唯一答案）")
    void overlappingTiersAreRejected() {
        List<CampDef> rows = new ArrayList<>(camps());
        // SHU 现有 [2,2] 与 [3,3]，再加一条 [2,3] 就和它们都重叠了
        rows.add(new CampDef("SHU", 2, 3, 900, 1900));

        List<String> errors = validateCamps(rows);

        assertTrue(errors.stream().anyMatch(m -> m.contains("重叠")),
                "档位重叠却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("档位有空洞必须被拦（空档人数会莫名没有加成且不报错）")
    void gapInTiersIsRejected() {
        List<CampDef> rows = new ArrayList<>(camps());
        // 把 WEI 的 [3,3] 删掉，于是 3 人落到空档
        rows.removeIf(d -> "WEI".equals(d.camp()) && d.minCount() == 3);

        List<String> errors = validateCamps(rows);

        assertTrue(errors.stream().anyMatch(m -> m.contains("空档")),
                "档位空洞却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("档位加成不递增必须被拦")
    void nonIncreasingTiersAreRejected() {
        List<CampDef> rows = new ArrayList<>(camps());
        int idx = -1;
        for (int i = 0; i < rows.size(); i++) {
            if ("WU".equals(rows.get(i).camp()) && rows.get(i).minCount() == 3) {
                idx = i;
                break;
            }
        }
        assertTrue(idx > 0, "配置里应存在 WU 的 3 人档");
        CampDef bad = rows.get(idx);
        // 人更多却给更低的加成
        rows.set(idx, new CampDef(bad.camp(), bad.minCount(), bad.maxCount(),
                bad.atkPct() - 1000, bad.hpPct()));

        List<String> errors = validateCamps(rows);

        assertTrue(errors.stream().anyMatch(m -> m.contains("递增")),
                "加成不递增却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("加成达到或超过 100% 必须被拦（不做指数叠加）")
    void absurdBonusIsRejected() {
        List<CampDef> rows = new ArrayList<>(camps());
        CampDef bad = rows.get(0);
        rows.set(0, new CampDef(bad.camp(), bad.minCount(), bad.maxCount(), 12000L, 100L));

        List<String> errors = validateCamps(rows);

        assertTrue(errors.stream().anyMatch(m -> m.contains("100%")),
                "加成达到 100% 却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("某个阵营一档都没有必须被拦")
    void missingCampIsRejected() {
        List<CampDef> rows = new ArrayList<>(camps());
        rows.removeIf(d -> "DEMON".equals(d.camp()));

        List<String> errors = validateCamps(rows);

        assertTrue(errors.stream().anyMatch(m -> m.contains("DEMON")),
                "少了 DEMON 的档位却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("maxCount 小于 minCount 必须被拦（这一档永远命中不了）")
    void invertedRangeIsRejected() {
        List<CampDef> rows = new ArrayList<>(camps());
        CampDef bad = rows.get(0);
        rows.set(0, new CampDef(bad.camp(), 5, 2, bad.atkPct(), bad.hpPct()));

        List<String> errors = validateCamps(rows);

        assertTrue(errors.stream().anyMatch(m -> m.contains("永远命中不了")),
                "区间反了却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("minClientVersion 高于 clientVersion（填反了）必须被拦下")
    void invertedClientVersionIsRejected() {
        ConfigVersion inverted = new ConfigVersion(3, "0.3.0", 0, "0.1.0", "0.2.0", "", "",
                Map.of("role", new ConfigVersion.TableEntry("role.json", 10)));

        List<String> errors = new ConfigValidator().validate(SharedConfig.forTest(
                "0.3.0", Map.of(), Map.of(), Map.of()), inverted);

        assertTrue(errors.stream().anyMatch(m -> m.contains("填反了")),
                "minClientVersion > clientVersion 却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("版本号段不是数字时必须炸，而不是悄悄当 0 处理")
    void nonNumericVersionSegmentThrows() {
        assertThrows(IllegalArgumentException.class,
                () -> ConfigValidator.compareVersions("0.3.x", "0.3.0"));
    }

    @Test
    @DisplayName("常量表齐备，且每条都有说明")
    void constTableIsUsable() {
        SharedConfig cfg = load();

        assertFalse(cfg.consts().isEmpty(), "常量表不能为空，代码里不该有业务魔法数字");
        for (ConstDef c : cfg.consts().values()) {
            assertFalse(c.desc() == null || c.desc().isBlank(),
                    "常量 " + c.key() + " 没有写说明");
            assertTrue(ConstDef.TYPES.contains(c.type()),
                    "常量 " + c.key() + " 类型非法: " + c.type());
        }
        // 战斗核心旋钮必须来自配置表，这是铁律第 2 条最容易被绕过的地方
        assertTrue(cfg.requireConst("battle.max_rounds") > 0, "battle.max_rounds 必须是正数");
        assertTrue(cfg.requireConst("battle.def_const") > 0, "battle.def_const 必须是正数");
    }

    @Test
    @DisplayName("常量缺失必须抛异常，不能被默认值兜住")
    void missingConstThrows() {
        SharedConfig cfg = load();

        ConfigValidationException e = assertThrows(ConfigValidationException.class,
                () -> cfg.requireConst("battle.not_exists"));
        assertTrue(e.getMessage().contains("battle.not_exists"),
                "报错要说清缺的是哪个 key，实际: " + e.getMessage());
    }

    @Test
    @DisplayName("常量 desc 为空、key 命名不规范、value 为负都必须被拦下")
    void badConstsAreRejected() {
        List<String> errors = validateConstOnly(
                new ConstDef("battle.mystery", 1L, "int", ""),
                new ConstDef("BadKey", 1L, "int", "命名不合规"),
                new ConstDef("battle.negative", -1L, "int", "负数"),
                new ConstDef("battle.wrong_type", 1L, "double", "类型非法"));

        assertTrue(errors.stream().anyMatch(m -> m.contains("desc 不能为空")),
                "没有说明的常量没有被拦下，实际: " + errors);
        assertTrue(errors.stream().anyMatch(m -> m.contains("key 必须是小写点分命名")),
                "key 命名不合规没有被拦下，实际: " + errors);
        assertTrue(errors.stream().anyMatch(m -> m.contains("value 不能为负")),
                "负数常量没有被拦下，实际: " + errors);
        assertTrue(errors.stream().anyMatch(m -> m.contains("type 必须是")),
                "非法类型没有被拦下，实际: " + errors);
    }

    /** 只把常量表换成"坏数据"，其余用空表——用来单独验证常量校验规则。 */
    private static List<String> validateConstOnly(ConstDef... defs) {
        Map<String, ConstDef> consts = new LinkedHashMap<>();
        for (ConstDef d : defs) {
            consts.put(d.key(), d);
        }
        ConfigVersion v = new ConfigVersion(1, "test", 0, "0.0.0", "0.0.0", "", "", Map.of());
        return new ConfigValidator().validate(
                new SharedConfig(v, Map.of(), Map.of(), Map.of(), Map.of(), Map.of(), consts, List.of()), null);
    }

    @Test
    @DisplayName("缺 historyTag 的武将必须被拦下（证明门禁真的在拦）")
    void missingHistoryTagIsRejected() {
        RoleDef ok = role(90009, "测试武将", "SHU", "WARRIOR",
                List.of(20001, 20101, 20102, 20103));
        RoleDef broken = new RoleDef(ok.id(), ok.personId(), ok.version(),
                RoleDef.NO_TERM, RoleDef.NO_TERM,
                ok.roleType(), ok.rarity(), ok.camp(), ok.profession(), null,
                ok.base(), ok.skills(),
                ok.pointsPerLevel(), ok.pointValue(), ok.rarityColor(), ok.art());

        List<String> errors = validateOnly(broken);

        assertFalse(errors.isEmpty(), "缺 historyTag 却校验通过了，说明门禁失效");
        assertTrue(errors.stream().anyMatch(m -> m.contains("historyTag")),
                "错误信息应明确指出 historyTag 缺失，实际: " + errors);
    }

    @Test
    @DisplayName("一次校验报出全部问题，不是碰到第一个就停")
    void reportsAllErrorsAtOnce() {
        RoleDef noTag = new RoleDef(90010, 10001, "HERO", RoleDef.NO_TERM, RoleDef.NO_TERM,
                "HERO", 9, "", "NOPE",
                null, new RoleDef.Stats(0, 0, 0, 0, 0),
                List.of(), 0, null, "#FFFFFF",
                null);
        RoleDef noTag2 = new RoleDef(90011, 10003, "HERO", RoleDef.NO_TERM, RoleDef.NO_TERM,
                "HERO", 2, "SHU", "WARRIOR",
                "胡说", new RoleDef.Stats(100, 100, 1, 1, 0),
                List.of(88888, 0, 88888, 88888), 0, null, "#FFFFFF",
                new RoleDef.Art("", "", true));

        Map<Integer, RoleDef> roles = new LinkedHashMap<>();
        roles.put(noTag.id(), noTag);
        roles.put(noTag2.id(), noTag2);

        List<String> errors = new ConfigValidator()
                .validate(SharedConfig.forTest("t", roles, Map.of(), Map.of()), null);

        assertTrue(errors.size() >= 10,
                "两个问题武将应报出多条错误，实际只有 " + errors.size() + " 条: " + errors);
    }

    /** 用仓库里真实的技能表与词条表，只把角色本身换成"坏数据"，这样报错不会被缺引用淹没。 */
    private static List<String> validateOnly(RoleDef role) {
        SharedConfig real = load();
        Map<Integer, RoleDef> roles = new LinkedHashMap<>();
        roles.put(role.id(), role);
        return validateWithPersons(real.persons(), roles);
    }

    /**
     * 同上，但连人物表一起换掉。
     *
     * <p>拆表之后人物级词条引用（姓名/传记）挂在 person.json 上，
     * 只换 role 测不到「人物引用了不存在的词条」这类错误——
     * 那条门禁在人物表上，必须让人物表也是坏数据才测得到。
     */
    private static List<String> validateOnly(RoleDef role, PersonDef person) {
        SharedConfig real = load();
        Map<Integer, RoleDef> roles = new LinkedHashMap<>();
        roles.put(role.id(), role);
        Map<Integer, PersonDef> persons = new LinkedHashMap<>();
        persons.put(person.id(), person);
        return validateWithPersons(persons, roles);
    }

    /**
     * 用真实的技能/词条/常量/阵营表跑一次完整校验，只替换角色表与人物表。
     *
     * <p>version 传 null 跳过行数核对：负向测试换进去的是临时行，
     * 行数当然对不上 version.json 的声明，那是另一条门禁，不该被这里读到。
     */
    private static List<String> validateWithPersons(Map<Integer, PersonDef> persons,
                                                    Map<Integer, RoleDef> roles) {
        SharedConfig real = load();
        return new ConfigValidator().validate(
                new SharedConfig(real.version(), persons, roles, real.skills(), real.buffs(),
                        real.terms(), real.consts(), real.camps()),
                null);
    }

    private static RoleDef role(int id, String ignoredName, String camp, String profession,
                                List<Integer> skills) {
        // personId / version 是 2026-10-15 拆表后新增的必填字段。
        // 单测里取 501 / BASE：person 表由 SharedConfig.forTest 从 role 反推，
        // 所以这条构造出来的卡一定能通过「personId 必须存在」这道门禁。
        // pdef/mdef 按职业给出合规值（总量 1600 守恒）：
        // 否则这条辅助方法造出来的卡会被物法防门禁拦下，
        // 于是每个负向测试都在测「门禁报错」而不是「自己要测的那一项」。
        long pdef = "WARRIOR".equals(profession) || "GUARD".equals(profession) ? 920 : 680;
        return new RoleDef(id, 501, RoleDef.V_BASE, RoleDef.NO_TERM, RoleDef.NO_TERM,
                "HERO", 5, camp, profession,
                "正史",
                new RoleDef.Stats(10000, 2000, pdef, 1600 - pdef, 100),
                skills, 0, null, "#FFFFFF",
                new RoleDef.Art("t", "t", true));
    }

    /** 造一张物法防与职业口径冲突的卡（打物理却法防更高）。 */
    private static RoleDef wrongDefenseRole(int id, String camp, String profession) {
        return withBase(id, camp, profession, new RoleDef.Stats(10000, 2000, 600, 1000, 100));
    }

    /** 造一张物法防相等（未配平）的卡。 */
    private static RoleDef equalDefenseRole(int id, String camp, String profession) {
        return withBase(id, camp, profession, new RoleDef.Stats(10000, 2000, 800, 800, 100));
    }

    /** 换掉 base 造一张新卡，其余字段沿用 role() 的默认值。 */
    private static RoleDef withBase(int id, String camp, String profession, RoleDef.Stats base) {
        RoleDef b = role(id, "改属性", camp, profession,
                List.of(20001, 20101, 20102, 20103));
        return new RoleDef(b.id(), b.personId(), b.version(),
                RoleDef.NO_TERM, RoleDef.NO_TERM,
                b.roleType(), b.rarity(), b.camp(), b.profession(), b.historyTag(),
                base, b.skills(),
                b.pointsPerLevel(), b.pointValue(), b.rarityColor(), b.art());
    }

    @Test
    @DisplayName("物防法防没配平（相等）必须被拦下")
    void equalDefenseIsRejected() {
        RoleDef flat = equalDefenseRole(90007, "SHU", "GUARD");

        List<String> errors = validateOnly(flat);

        assertTrue(errors.stream().anyMatch(m -> m.contains("相等")),
                "pdef=mdef 的卡却校验通过——物法配平等于没做，"
                        + "物理与法术两条减伤线会塌成一条，实际: " + errors);
    }

    @Test
    @DisplayName("防御方向与职业伤害类型相反必须被拦下")
    void reversedDefenseIsRejected() {
        RoleDef reversed = wrongDefenseRole(90008, "SHU", "GUARD");

        List<String> errors = validateOnly(reversed);

        assertTrue(errors.stream().anyMatch(m -> m.contains("却法防更高")),
                "护卫打物理却法防更高却校验通过，实际: " + errors);
    }

    @Test
    @DisplayName("谋士/辅助反过来配平（法厚物薄）是被允许的")
    void strategistReversedIsAllowed() {
        RoleDef strategist = wrongDefenseRole(90009, "SHU", "STRATEGIST");

        List<String> errors = validateOnly(strategist);

        assertTrue(errors.stream().noneMatch(m -> m.contains("防御")),
                "谋士法防更高是完全合法的，不该被拦下，实际: " + errors);
    }

    // ------------------------------------------------------------ 关卡 / 章节 / 掉落 / 怪物

    /** 真实配置，只把关卡三表与（可选）角色表换掉，跑一次全量校验。 */
    private static List<String> validateStageTables(Map<Integer, RoleDef> roles,
                                                    Map<Integer, ChapterDef> chapters,
                                                    Map<Integer, StageDef> stages,
                                                    Map<Integer, DropDef> drops) {
        SharedConfig real = load();
        SharedConfig c = new SharedConfig(real.version(), real.persons(),
                roles == null ? real.roles() : roles, real.skills(), real.buffs(), real.terms(),
                real.consts(), real.camps(), chapters, stages, drops);
        return new ConfigValidator().validate(c, real.version());
    }

    private static StageDef stage(int id, int dropId, List<StageDef.Monster> monsters) {
        return new StageDef(id, 1, 1, 13001, 0, 0, 6, 30, 0, dropId, 0, false, monsters);
    }

    @Test
    @DisplayName("关卡：引用不存在的掉落 / 怪物 slot 重复 / 君主模板当怪物，全部被拦")
    void stageRulesAreEnforced() {
        SharedConfig real = load();
        Map<Integer, StageDef> stages = new LinkedHashMap<>();
        stages.put(901, stage(901, 4242, List.of(new StageDef.Monster(0, 80001, 1))));
        stages.put(902, new StageDef(902, 1, 2, 13002, 0, 0, 6, 30, 0, 0, 0, false,
                List.of(new StageDef.Monster(3, 80001, 1), new StageDef.Monster(3, 80002, 1))));
        stages.put(903, new StageDef(903, 1, 3, 13003, 0, 0, 6, 30, 0, 0, 0, false,
                List.of(new StageDef.Monster(0, 90001, 1))));

        List<String> errors = validateStageTables(null, real.chapters(), stages, real.drops());
        assertTrue(errors.stream().anyMatch(m -> m.contains("stage id=901") && m.contains("drop id=4242")),
                errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("stage id=902") && m.contains("slot")),
                errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("stage id=903") && m.contains("君主模板")),
                errors.toString());
    }

    @Test
    @DisplayName("掉落：道具表落地前只允许货币 key；章节 order 不得重复")
    void dropAndChapterRules() {
        SharedConfig real = load();
        Map<Integer, DropDef> drops = new LinkedHashMap<>(real.drops());
        drops.put(9001, new DropDef(9001, List.of(new DropDef.Item("magic_sword", 1))));
        Map<Integer, ChapterDef> chapters = new LinkedHashMap<>(real.chapters());
        chapters.put(2, new ChapterDef(2, 1, 12001));

        List<String> errors = validateStageTables(null, chapters, real.stages(), drops);
        assertTrue(errors.stream().anyMatch(m -> m.contains("drop id=9001") && m.contains("magic_sword")),
                errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("chapter id=2") && m.contains("order")),
                errors.toString());
    }

    @Test
    @DisplayName("怪物行：出处必须虚构、阵营必须具体，不能挂人物")
    void monsterRowRules() {
        SharedConfig real = load();
        RoleDef mob = real.requireRole(80001);
        RoleDef bad = new RoleDef(mob.id(), 501, mob.version(), mob.nameTerm(), mob.bioTerm(),
                mob.roleType(), mob.rarity(), "ANY", mob.profession(), "演义", mob.base(),
                mob.skills(), mob.pointsPerLevel(), mob.pointValue(),
                mob.rarityColor(), mob.art());
        Map<Integer, RoleDef> roles = new LinkedHashMap<>(real.roles());
        roles.put(bad.id(), bad);

        List<String> errors = validateStageTables(roles, real.chapters(), real.stages(), real.drops());
        assertTrue(errors.stream().anyMatch(m -> m.contains("role id=80001") && m.contains("虚构")),
                errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("role id=80001") && m.contains("具体阵营")),
                errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("role id=80001") && m.contains("personId")),
                errors.toString());
    }

    @Test
    @DisplayName("任务：主线 order 重复、条件未知、通关条件 goal≠1、关卡/掉落/词条不存在，全部被拦")
    void taskRulesAreEnforced() {
        SharedConfig real = load();
        assertEquals(15, real.mainTasks().size());
        assertEquals(TaskDef.CLEAR_STAGE, real.mainTasks().get(0).cond(), "主线第一个任务是通关第 1 关");
        int order1 = real.mainTasks().get(0).order();
        Map<Integer, TaskDef> tasks = new LinkedHashMap<>(real.tasks());
        tasks.put(9001, new TaskDef(9001, "MAIN", order1, 16001, "CLEAR_STAGE", 999, 3, 1));
        tasks.put(9002, new TaskDef(9002, "MAIN", 99, 13001, "KILL_BOSS", 0, 1, 9101));
        tasks.put(9003, new TaskDef(9003, "MAIN", 98, 16001, "POWER", 101, 0, 9101));
        Map<Integer, TermDef> terms = new LinkedHashMap<>(real.terms());
        terms.put(16901, new TermDef(16901, "这是一条长到任务条根本放不下的任务描述文字", "", "TASK_DESC"));
        SharedConfig c = new SharedConfig(real.version(), real.persons(), real.roles(), real.skills(),
                real.buffs(), terms, real.consts(), real.camps(), real.chapters(), real.stages(),
                real.drops(), real.gachas(), tasks);
        List<String> errors = new ConfigValidator().validate(c, null);
        assertTrue(errors.stream().anyMatch(m -> m.contains("task id=9001") && m.contains("重复")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("task id=9001") && m.contains("999")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("task id=9001") && m.contains("goal 必须是 1")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("task id=9001") && m.contains("dropId=1")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("task id=9002") && m.contains("KILL_BOSS")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("task id=9002") && m.contains("TASK_DESC")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("task id=9003") && m.contains("target")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("task id=9003") && m.contains("goal 必须为正数")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("term id=16901") && m.contains("最多")), errors.toString());
    }

    @Test
    @DisplayName("功能开放：功能码/页签/关卡非法、功能重复被拦；主线任务要求一个还没开放的功能也被拦")
    void guideRulesAreEnforced() {
        SharedConfig real = load();
        assertEquals(GuideDef.GACHA, real.guideOf(GuideDef.GACHA).feature());
        Map<Integer, GuideDef> guides = new LinkedHashMap<>(real.guides());
        GuideDef gacha = real.guideOf(GuideDef.GACHA);
        // 招募改到第 4 章才开放：主线第 4 个任务"招募 1 次"就成了做不了的任务
        guides.put(gacha.id(), new GuideDef(gacha.id(), gacha.order(), gacha.feature(), 403,
                gacha.nameTerm(), gacha.descTerm(), gacha.tab()));
        guides.put(91, new GuideDef(91, 91, "PVP", 999, 17001, 13001, "arena"));
        guides.put(92, new GuideDef(92, 92, GuideDef.SWEEP, 0, 17005, 17105, "stage"));
        SharedConfig c = new SharedConfig(real.version(), real.persons(), real.roles(), real.skills(),
                real.buffs(), real.terms(), real.consts(), real.camps(), real.chapters(), real.stages(),
                real.drops(), real.gachas(), real.tasks(), guides);
        List<String> errors = new ConfigValidator().validate(c, null);
        assertTrue(errors.stream().anyMatch(m -> m.contains("需要功能 GACHA")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("guide id=91") && m.contains("PVP")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("guide id=91") && m.contains("arena")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("guide id=91") && m.contains("999")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("guide id=91") && m.contains("GUIDE_DESC")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("guide id=92") && m.contains("重复")), errors.toString());
        assertTrue(new ConfigValidator().validate(real, null).isEmpty(), "现有配置必须通过");
    }

    @Test
    @DisplayName("剧情对白：不是「说话人：台词」、说话人过长、句子过多，全部被拦；现有对白全部合规")
    void plotFormatIsEnforced() {
        SharedConfig real = load();
        assertTrue(real.terms().values().stream().filter(t -> "PLOT".equals(t.type())).count() >= 10);
        Map<Integer, TermDef> terms = new LinkedHashMap<>(real.terms());
        terms.put(15901, new TermDef(15901, "没有说话人的一句话", "", "PLOT"));
        terms.put(15902, new TermDef(15902, "一个特别特别长的说话人：你好", "", "PLOT"));
        terms.put(15903, new TermDef(15903, "甲：一\n甲：二\n甲：三\n甲：四\n甲：五\n甲：六\n甲：七\n甲：八\n甲：九", "", "PLOT"));
        SharedConfig c = new SharedConfig(real.version(), real.persons(), real.roles(), real.skills(),
                real.buffs(), terms, real.consts(), real.camps(), real.chapters(), real.stages(),
                real.drops(), real.gachas(), real.tasks());
        List<String> errors = new ConfigValidator().validate(c, null);
        assertTrue(errors.stream().anyMatch(m -> m.contains("term id=15901") && m.contains("格式")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("term id=15902") && m.contains("说话人")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("term id=15903") && m.contains("最多")), errors.toString());
        assertTrue(errors.stream().noneMatch(m -> m.contains("term id=150")), "现有对白必须合规: " + errors);
    }

    @Test
    @DisplayName("卡池：权重合计不是 10000、混进小兵、保底稀有度不在池里，全部被拦")
    void gachaRulesAreEnforced() {
        SharedConfig real = load();
        GachaDef g = real.gachas().get(1);
        List<GachaDef.Item> items = new ArrayList<>(g.items());
        items.set(0, new GachaDef.Item(items.get(0).roleId(), items.get(0).weight() + 1));
        items.add(new GachaDef.Item(80001, 1));
        GachaDef bad = new GachaDef(9, g.nameTerm(), g.costKey(), g.costSingle(), g.costTen(),
                7, g.pityCount(), g.tenRarity(), items);
        SharedConfig c = new SharedConfig(real.version(), real.persons(), real.roles(), real.skills(),
                real.buffs(), real.terms(), real.consts(), real.camps(), real.chapters(), real.stages(),
                real.drops(), Map.of(9, bad));
        List<String> errors = new ConfigValidator().validate(c, real.version());
        assertTrue(errors.stream().anyMatch(m -> m.contains("gacha id=9") && m.contains("10000")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("gacha id=9") && m.contains("80001")), errors.toString());
        assertTrue(errors.stream().anyMatch(m -> m.contains("gacha id=9") && m.contains("硬保底")), errors.toString());
    }

    @Test
    @DisplayName("推关顺序按 章节 order → 章内 order，前一关查得到、第一关没有前一关")
    void stageOrder() {
        SharedConfig cfg = load();
        List<StageDef> order = cfg.stagesInOrder();
        List<Integer> ids = order.stream().map(StageDef::id).toList();
        // 不写死全表：波 3b 是 10 章 30 关，波 6 扩到 15 章 45 关。
        // 守的是「顺序按章节 order → 章内 order」这条规律，用首尾与采样点表示。
        assertEquals(45, ids.size(), "15 章 × 3 关 = 45 关");
        assertEquals(List.of(101, 102, 103, 201, 202, 203, 301, 302, 303, 401, 402, 403),
                ids.subList(0, 12), "前 4 章顺序");
        assertEquals(List.of(1301, 1302, 1303, 1401, 1402, 1403), ids.subList(36, 42), "第 13/14 章顺序");
        assertEquals(List.of(1501, 1502, 1503), ids.subList(42, 45), "末章顺序");
        assertEquals(null, cfg.previousStage(101));
        assertEquals(102, cfg.previousStage(103).id());
        assertEquals(103, cfg.previousStage(201).id(), "跨章：第 2 章第 1 关的前一关是第 1 章最后一关");
    }

    private static String label(SharedConfig cfg, RoleDef r) {
        // 卡名走人物表（拆表后姓名在 person.json 上），君主模板行没有人物。
        PersonDef p = cfg.personOf(r);
        if (p == null) {
            return "role#" + r.id();
        }
        TermDef t = cfg.terms().get(p.nameTerm());
        return t == null ? "role#" + r.id() : t.text();
    }
}
