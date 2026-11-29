package com.game.biz;

import com.game.config.GuideDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 验收基线（00 §6：新号跟着引导推到第二道墙，卡得住且可归因）。
 *
 * <p>一个"照着主线任务和引导玩"的机器人，走真实业务服务、真库、真实配置，时间用可拨动的时钟模拟：
 * 每次上线把能做的做完（领挂机、免费快速挂机、领主线奖励、攒够就十连、重新布阵、银两全部升级、推关），
 * 卡住或没体力就下线 {@link #SESSION_GAP}，下次再来。输了按服务端给的归因码调整（NEED_MAGIC → 多上谋士 / 辅助）。
 *
 * <p>机器人刻意"中等认真"：不氪金、不花元宝买快速挂机、只十连不单抽。验收的不是最优解，而是普通玩家能不能走通。
 * 报告写到 {@code target/acceptance.txt}，同时作为断言：两道墙都要先卡住、再能靠养成 / 调阵容打过。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
@Tag("acceptance")
class AcceptanceTest {

    /** 两次上线之间隔多久（放置游戏的典型节奏：一天上线几次）。 */
    static final Duration SESSION_GAP = Duration.ofHours(3);
    static final int MAX_DAYS = 30;

    @TestConfiguration
    static class ClockConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock(Instant.now());
        }
    }

    /** 可拨动的时钟：挂机、体力恢复、每日次数全部按它算。 */
    static final class MutableClock extends Clock {
        private Instant now;

        MutableClock(Instant start) {
            this.now = start;
        }

        void advance(Duration d) {
            now = now.plus(d);
        }

        @Override
        public ZoneId getZone() {
            return ZoneId.systemDefault();
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @Autowired private MutableClock clock;
    @Autowired private BattleService battle;
    @Autowired private IdleService idle;
    @Autowired private TaskService tasks;
    @Autowired private GuideService guide;
    @Autowired private GachaService gacha;
    @Autowired private CardService cards;
    @Autowired private FormationService formation;
    @Autowired private SettleService settle;
    @Autowired private AuthService auth;
    @Autowired private PlayerInitService init;
    @Autowired private SharedConfig config;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private LineupService lineups;

    private static final AtomicLong SEQ = new AtomicLong();

    private long p;
    private Instant start;
    private boolean preferMagic;
    private int battles;
    private int sessions;
    private final StringBuilder log = new StringBuilder();
    /** 号 1 的逐关明细（不随 reset 清空）。 */
    private final StringBuilder runOne = new StringBuilder();
    /** 关卡 id → 首次挑战 / 首次通关时的快照。 */
    private final Map<Integer, String> firstTry = new LinkedHashMap<>();
    private final Map<Integer, String> firstWin = new LinkedHashMap<>();
    private final Map<Integer, String> winDetail = new LinkedHashMap<>();
    private final Map<Integer, Integer> losses = new LinkedHashMap<>();
    private final Map<Integer, Set<String>> hints = new LinkedHashMap<>();

    /** 抽卡是真随机（SecureRandom），一个号的结果不说明问题：跑几个新号看分布。
     *  12 个号是 6 的翻倍——6 个号时"首战赢 ≤1"的判据被约 1/3 的翻面概率抖红
     *  （2a-wave3b §8：种子由自增 playerId 派生，重置库即换种子），样本翻倍才能谈比例。 */
    static final int RUNS = 12;
    /**
     * 墙 = <b>配置显式声明</b>的关卡（stage.json 行上的 {@code wall:true}）；
     * 一行都没声明时才回退旧公式「偶数章的最后一关」。
     *
     * <p>为什么不能一直用公式：内容线的墙位<b>不服从</b>「偶数章」——
     * 第 3 道墙定在 703（第 7 章 = 奇数章）、第 4 道墙定在 1003（第 10 章）。
     * 公式推不出这两道墙，硬推出来的 603/803 是<b>错的关卡</b>；
     * 而且错得静悄悄：墙照样推得出来，只是推出来的不是那一关。
     *
     * <p>为什么保留回退：stage.json 现在还没标 {@code wall:true}。
     * 内容线把 5~10 章进表时会把 203/403/703/1003 四行<b>全部</b>标上；
     * 在那之前验收基线必须还是 203/403，不能因为服务端先改了表结构就漂。
     *
     * <p>注意：显式声明会<b>完全覆盖</b>公式，不是并集——
     * 内容线漏标 {@code wall:true} 的墙会直接退出验收基线（不是报错，是静默少一道墙）。
     */
    private final List<Integer> walls = new ArrayList<>();
    /** 墙的来源（写进报告，便于复核这次验收跑的是哪套口径）。 */
    private String wallSource = "";
    private int wall1;
    private int wall2;
    /** 每道墙允许"首战就赢"的号数比例上限（运气好的抽卡）：最多 1/3 的号首战过墙。
     *  用比例不用固定数：RUNS 从 6 提到 12 后，固定 "≤1 个" 会把正常的运气波动判成红
     *  （12 个号里首战赢 2~4 个在真随机下完全正常）；"墙要卡住大多数新号"的原意是多数，用 1/3 表达。 */
    static final int MAX_FIRST_TRY_WIN_ONE_IN = 3;

    /** 首战就赢的允许上限 = RUNS / {@link #MAX_FIRST_TRY_WIN_ONE_IN}。 */
    static int maxFirstTryWins() {
        return RUNS / MAX_FIRST_TRY_WIN_ONE_IN;
    }
    private final Map<Integer, Integer> firstTryWins = new LinkedHashMap<>();

    /**
     * 验收推到第几道墙（0 = 第一道墙，1 = 第二道墙，默认第二道）。
     *
     * <p>为什么留这个口子：主线加到 5~10 章后墙有 4 道。
     * 默认口径不变（还是第二道墙，跑的时间和以前一样），但内容线进表后可以用
     * {@code -Dgame.acceptance.wall-index=3} 把验收推到 1003，不用改代码就能验新墙。
     */
    private static int wallIndex() {
        return Integer.parseInt(System.getProperty("game.acceptance.wall-index", "1"));
    }

    /**
     * 墙的位置：优先读配置显式声明（{@code wall:true}），没有声明才回退旧公式。
     */
    @BeforeEach
    void resolveWalls() {
        List<StageDef> all = config.stagesInOrder();
        List<Integer> declared = new ArrayList<>();
        for (StageDef s : all) {
            if (s.wall()) {
                declared.add(s.id());
            }
        }
        walls.clear();
        if (!declared.isEmpty()) {
            walls.addAll(declared);
            wallSource = "配置显式声明（wall:true）";
        } else {
            Map<Integer, Integer> lastOfChapter = new LinkedHashMap<>();
            for (StageDef s : all) {
                lastOfChapter.merge(s.chapterId(), s.id(), Math::max);
            }
            lastOfChapter.forEach((chapterId, stageId) -> {
                if (chapterId % 2 == 0) {
                    walls.add(stageId);
                }
            });
            wallSource = "旧公式回退（偶数章末关）";
        }
        walls.sort(Integer::compareTo);
        assertTrue(walls.size() >= 2,
                "至少要能推出两道墙才能验收，stage.json 现在推出 " + walls.size() + " 道");
        int index = wallIndex();
        assertTrue(index >= 0 && index < walls.size(),
                "game.acceptance.wall-index=" + index + " 越界：现在只有 " + walls.size() + " 道墙");
        wall1 = walls.get(0);
        wall2 = walls.get(index);
    }

    /**
     * 墙的结构性检查：墙必须是章末关、每章至多一道。
     *
     * <p>为什么单独一条：墙的位置一旦错了，验收照样能跑完，只是验的不是那一关——
     * 这种错不能靠「跑绿了」兜住，必须有一条只检查结构的断言。
     */
    @Test
    @DisplayName("验收基线：墙是章末关、每章至多一道")
    void wallsAreChapterGates() {
        Map<Integer, Integer> lastOrderOfChapter = new LinkedHashMap<>();
        for (StageDef s : config.stagesInOrder()) {
            lastOrderOfChapter.merge(s.chapterId(), s.order(), Math::max);
        }
        Map<Integer, Integer> wallCountOfChapter = new LinkedHashMap<>();
        for (int wallId : walls) {
            StageDef s = config.requireStage(wallId);
            wallCountOfChapter.merge(s.chapterId(), 1, Integer::sum);
        }
        for (int wallId : walls) {
            StageDef s = config.requireStage(wallId);
            assertTrue(lastOrderOfChapter.get(s.chapterId()).intValue() == s.order(),
                    "墙 " + wallId + " 必须是本章最后一关（来源：" + wallSource + "）");
            assertTrue(wallCountOfChapter.getOrDefault(s.chapterId(), 0) == 1,
                    "每章至多一道墙，第 " + s.chapterId() + " 章有 "
                            + wallCountOfChapter.getOrDefault(s.chapterId(), 0) + " 道");
        }
        assertTrue(walls.size() >= 2, "至少要能推出两道墙才能验收，现在只有 " + walls.size() + " 道");
    }

    @Test
    @DisplayName("验收基线：新号照主线 + 引导推到第二道墙并打过；两道墙都先卡住、再靠养成 / 调阵容打过")
    void newPlayerReachesAndBreaksSecondWall() throws Exception {
        StringBuilder summary = new StringBuilder();
        summary.append("| 号 | 到第一道墙 | 首战 | 打过第一道墙 | 到第二道墙 | 首战 | 打过第二道墙 | 总耗时 |\n");
        summary.append("|---|---|---|---|---|---|---|---|\n");
        List<String> problems = new ArrayList<>();
        for (int run = 1; run <= RUNS; run++) {
            reset();
            p = newPlayer();
            start = clock.instant();
            while (!cleared(wall2) && hours() < MAX_DAYS * 24) {
                sessions++;
                playSession();
                if (!cleared(wall2)) {
                    clock.advance(SESSION_GAP);
                }
            }
            summary.append(String.format("| %d | %s | %s | %s | %s | %s | %s | %.1f 天，%d 场 |\n", run,
                    arrive.getOrDefault(wall1, "-"), firstResult.getOrDefault(wall1, "-"), firstWin.getOrDefault(wall1, "-"),
                    arrive.getOrDefault(wall2, "-"), firstResult.getOrDefault(wall2, "-"), firstWin.getOrDefault(wall2, "-"),
                    hours() / 24.0, battles));
            if (!cleared(wall2)) {
                problems.add("号 " + run + "：" + MAX_DAYS + " 天推不过第二道墙");
            }
            if (!"输".equals(firstResult.get(wall1))) {
                firstTryWins.merge(wall1, 1, Integer::sum);
            }
            if (!"输".equals(firstResult.get(wall2))) {
                firstTryWins.merge(wall2, 1, Integer::sum);
            }
            if (run == 1) {
                detail();
                runOne.append(log);
            }
        }
        // 抽卡是真随机：运气好的号（比如十连出 ★6 + 两个辅助）首战过墙是正常的，但不能成多数（> 1/3）
        for (int wall : new int[] {wall1, wall2}) {
            int wins = firstTryWins.getOrDefault(wall, 0);
            if (wins > maxFirstTryWins()) {
                problems.add(wall + "：" + RUNS + " 个号里 " + wins + " 个首战就赢了（上限 "
                        + maxFirstTryWins() + "），墙卡不住大多数新号");
            }
        }
        String out = "验收基线（机器人照主线 + 引导玩新号，游戏内时间；上线间隔 " + SESSION_GAP.toHours() + " 小时）\n\n"
                + summary + "\n" + (problems.isEmpty() ? "全部通过\n" : "问题：\n- " + String.join("\n- ", problems) + "\n")
                + "\n—— 号 1 逐关明细 ——\n" + runOne;
        System.out.println(out);
        Files.writeString(Path.of("target/acceptance.txt"), out, StandardCharsets.UTF_8);
        assertTrue(problems.isEmpty(), out);
    }

    private final Map<Integer, String> arrive = new LinkedHashMap<>();
    private final Map<Integer, String> firstResult = new LinkedHashMap<>();

    private void reset() {
        preferMagic = false;
        battles = 0;
        sessions = 0;
        log.setLength(0);
        firstTry.clear();
        firstWin.clear();
        winDetail.clear();
        losses.clear();
        hints.clear();
        arrive.clear();
        firstResult.clear();
    }

    // ------------------------------------------------------------ 一次上线

    private void playSession() {
        boolean progressed = true;
        while (progressed) {
            progressed = false;
            housekeeping();
            Map<String, Object> next = nextStage();
            if (next == null) {
                return;
            }
            int stageId = (int) next.get("stageId");
            int cost = ((Number) next.get("stamina")).intValue();
            if (stamina() < cost) {
                return; // 没体力：下线等恢复
            }
            firstTry.putIfAbsent(stageId, snapshot());
            arrive.putIfAbsent(stageId, brief());
            battles++;
            Map<String, Object> r = battle.challenge(p, stageId, rid());
            firstResult.putIfAbsent(stageId, "WIN".equals(r.get("result")) ? "赢" : "输");
            if ("WIN".equals(r.get("result"))) {
                firstWin.putIfAbsent(stageId, brief() + "，输 " + losses.getOrDefault(stageId, 0) + " 次");
                firstTry.computeIfPresent(stageId, (k, v) -> v);
                winDetail.putIfAbsent(stageId, snapshot());
                progressed = true;
            } else {
                losses.merge(stageId, 1, Integer::sum);
                @SuppressWarnings("unchecked")
                List<String> h = (List<String>) r.get("hints");
                hints.computeIfAbsent(stageId, k -> new HashSet<>()).add(String.join("+", h));
                boolean changed = false;
                if (h.contains(BattleService.HINT_NEED_MAGIC) && !preferMagic) {
                    preferMagic = true; // 玩家看到"多带谋士 / 辅助"
                    changed = true;
                }
                if (changed && rebuildFormation()) {
                    progressed = true; // 换了阵容立刻再试
                    continue;
                }
                farmWithLeftoverStamina();
                return; // 打不过：下线攒资源
            }
        }
    }

    /** 每次上线 / 每打完一关都做一遍：领奖、抽卡、布阵、升级。 */
    private void housekeeping() {
        if (open(GuideDef.IDLE)) {
            try {
                idle.claim(p, rid());
            } catch (RuntimeException e) {
                // 没有可领的
            }
        }
        if (open(GuideDef.QUICK_IDLE)) {
            while (((Number) idle.info(p).get("quickFreeLeft")).intValue() > 0) {
                idle.quick(p, rid());
            }
        }
        while (Boolean.TRUE.equals(tasks.main(p).get("completed"))) {
            tasks.claimMain(p, rid());
        }
        if (open(GuideDef.GACHA)) {
            long tenCost = config.gachas().get(1).costTen();
            while (settle.walletOf(p).get("coin") >= tenCost) {
                gacha.draw(p, 1, 10, rid());
            }
        }
        rebuildFormation();
        if (open(GuideDef.UPGRADE)) {
            spendSilver();
        }
        // 升级 / 布阵可能刚好完成任务
        while (Boolean.TRUE.equals(tasks.main(p).get("completed"))) {
            tasks.claimMain(p, rid());
        }
    }

    /** 卡在墙前、体力用不掉：扫荡最远已通关关卡换银两（扫荡开放后）。 */
    private void farmWithLeftoverStamina() {
        if (!open(GuideDef.SWEEP)) {
            return;
        }
        Map<String, Object> best = null;
        for (Map<String, Object> s : battle.stageList(p)) {
            if (Boolean.TRUE.equals(s.get("cleared"))) {
                best = s;
            }
        }
        if (best == null) {
            return;
        }
        int cost = ((Number) best.get("stamina")).intValue();
        int times = (int) Math.min(config.requireConstInt("sweep.max_times"), stamina() / cost);
        if (times > 0) {
            battle.sweep(p, (int) best.get("stageId"), times, rid());
            spendSilver();
        }
    }

    /**
     * 一键布阵（与客户端同口径）：同一人物只留最好的一张，按稀有度 → 等级挑 5 张；
     * 看到 NEED_MAGIC 后优先放谋士 / 辅助（最多 3 张）。护卫 / 武将前排，谋士 / 辅助后排，君主中排中路。
     *
     * @return 阵容是否有变化
     */
    private boolean rebuildFormation() {
        Map<Integer, Map<String, Object>> bestPerPerson = new LinkedHashMap<>();
        for (Map<String, Object> c : jdbc.queryForList(
                "SELECT card_uid, role_id, level FROM player_card WHERE player_id = ?", p)) {
            RoleDef r = config.requireRole(((Number) c.get("role_id")).intValue());
            Map<String, Object> cur = bestPerPerson.get(r.personId());
            if (cur == null || score(c) > score(cur)) {
                bestPerPerson.put(r.personId(), c);
            }
        }
        List<Map<String, Object>> pool = new ArrayList<>(bestPerPerson.values());
        pool.sort(Comparator.comparingLong(this::score).reversed());
        List<Map<String, Object>> pick = new ArrayList<>();
        if (preferMagic) {
            for (Map<String, Object> c : pool) {
                if (magic(c) && pick.size() < 3) {
                    pick.add(c);
                }
            }
        }
        for (Map<String, Object> c : pool) {
            if (pick.size() < 5 && !pick.contains(c)) {
                pick.add(c);
            }
        }
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        slots.set(4, FormationService.LORD_MARK);
        Set<Integer> used = new HashSet<>(List.of(4));
        for (Map<String, Object> c : pick) {
            int[] order = magic(c) ? new int[] {7, 6, 8, 3, 5, 1, 0, 2} : new int[] {1, 0, 2, 3, 5, 7, 6, 8};
            for (int slot : order) {
                if (used.add(slot)) {
                    slots.set(slot, ((Number) c.get("card_uid")).longValue());
                    break;
                }
            }
        }
        List<Object> before = formation.load(p, FormationService.TYPE_MAIN);
        if (before.toString().equals(slots.toString())) {
            return false;
        }
        formation.save(p, FormationService.TYPE_MAIN, slots);
        return true;
    }

    /** 银两全部花在阵上卡牌升级：每次升等级最低的那张（均衡养成，普通玩家的直觉做法）。 */
    private void spendSilver() {
        List<Long> uids = formation.cardUidsOf(p, FormationService.TYPE_MAIN);
        while (true) {
            Map<String, Object> lowest = null;
            for (Long uid : uids) {
                Map<String, Object> c = jdbc.queryForMap("SELECT card_uid, level FROM player_card WHERE card_uid = ?", uid);
                if (lowest == null || level(c) < level(lowest)) {
                    lowest = c;
                }
            }
            if (lowest == null || settle.walletOf(p).get("silver") < cards.upgradeCost(level(lowest))) {
                return;
            }
            try {
                cards.upgrade(p, ((Number) lowest.get("card_uid")).longValue(), rid());
            } catch (RuntimeException e) {
                return; // 满级
            }
        }
    }

    // ------------------------------------------------------------ 报告

    private void detail() {
        for (StageDef s : config.stagesInOrder()) {
            int id = s.id();
            log.append(String.format("%d %s\n", id, config.terms().get(s.nameTerm()).text()));
            log.append("  首次挑战：").append(firstTry.getOrDefault(id, "-")).append('\n');
            log.append("  首次通关：").append(winDetail.getOrDefault(id, "-"))
                    .append("（此前输 ").append(losses.getOrDefault(id, 0)).append(" 次）\n");
            if (hints.containsKey(id)) {
                log.append("  失败归因：").append(hints.get(id)).append('\n');
            }
        }
    }

    /** 表格用的短快照：游戏内时间、君主等级、战力。 */
    private String brief() {
        Long lordLevel = jdbc.queryForObject("SELECT c.level FROM player_lord l JOIN player_card c "
                + "ON c.card_uid = l.linked_card_uid WHERE l.player_id = ?", Long.class, p);
        return String.format("%.1fh 君主%d级 战力%d万", hours(), lordLevel, power() / 10000);
    }

    private long power() {
        return lineups.refreshPlayerPower(p);
    }

    private String snapshot() {
        Long lordLevel = jdbc.queryForObject("SELECT c.level FROM player_lord l JOIN player_card c "
                + "ON c.card_uid = l.linked_card_uid WHERE l.player_id = ?", Long.class, p);
        List<String> team = new ArrayList<>();
        for (Long uid : formation.cardUidsOf(p, FormationService.TYPE_MAIN)) {
            Map<String, Object> c = jdbc.queryForMap("SELECT role_id, level FROM player_card WHERE card_uid = ?", uid);
            RoleDef r = config.requireRole(((Number) c.get("role_id")).intValue());
            team.add(config.terms().get(config.personOf(r).nameTerm()).text() + level(c));
        }
        return String.format("第 %.1f 小时，君主 %d 级，战力 %d，阵容 %s", hours(), lordLevel, power(), team);
    }

    // ------------------------------------------------------------ 辅助

    private Map<String, Object> nextStage() {
        for (Map<String, Object> s : battle.stageList(p)) {
            if (Boolean.TRUE.equals(s.get("unlocked")) && !Boolean.TRUE.equals(s.get("cleared"))) {
                return s;
            }
        }
        return null;
    }

    private boolean cleared(int stageId) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM player_stage WHERE player_id = ? AND stage_id = ? "
                + "AND clear_count > 0", Integer.class, p, stageId);
        return n != null && n > 0;
    }

    private boolean open(String feature) {
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> fs = (List<Map<String, Object>>) guide.state(p).get("features");
        return fs.stream().anyMatch(f -> feature.equals(f.get("feature")) && Boolean.TRUE.equals(f.get("open")));
    }

    private long stamina() {
        return ((Number) idle.regenStamina(p).get("stamina")).longValue();
    }

    private double hours() {
        return Duration.between(start, clock.instant()).toMinutes() / 60.0;
    }

    private long score(Map<String, Object> c) {
        return config.requireRole(((Number) c.get("role_id")).intValue()).rarity() * 1000L + level(c);
    }

    private boolean magic(Map<String, Object> c) {
        String prof = config.requireRole(((Number) c.get("role_id")).intValue()).profession();
        return "STRATEGIST".equals(prof) || "SUPPORT".equals(prof);
    }

    private static int level(Map<String, Object> c) {
        return ((Number) c.get("level")).intValue();
    }

    private long newPlayer() {
        String phone = "16" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer server = jdbc.queryForObject("SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        long playerId = ((Number) auth.login(phone, server, false).get("playerId")).longValue();
        long linked = ((Number) init.init(playerId, "WARRIOR", "SHU").get("linkedCardUid")).longValue();
        // 与客户端建号后一致：初始卡前排中路、君主中排中路
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        slots.set(1, linked);
        slots.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        return playerId;
    }

    private static String rid() {
        return "t-m3-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
