package com.game.biz;

import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Config;
import com.game.wave1.worldboss.WorldBossClock;
import com.game.wave1.worldboss.WorldBossDef;
import com.game.wave1.worldboss.WorldBossRankSettler;
import com.game.wave1.worldboss.WorldBossService;
import com.game.wave1.worldboss.WorldBossSettleMode;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * 世界 Boss <b>伤害分档口径</b>的集成测试（连真库、真实配置 {@code shared-config/world-boss.json}）。
 *
 * <p><b>本轮裁决</b>：默认口径仍是<b>名次</b>（{@code rankDropIds[rank-1]}），
 * 伤害分档（{@code damageTierThresholds}）是<b>可切换的备选口径</b>，
 * 两者<b>二选一、绝不叠加</b>。本类把这三条钉死：
 *
 * <ol>
 *   <li><b>默认（开关关）</b>：发奖与既有行为逐条相同——不能回归；</li>
 *   <li><b>开关开</b>：按伤害占比（累计伤害 ÷ boss.hp）分档，
 *       且与名次口径<b>互斥</b>（同一个玩家同一周期只发一份）；</li>
 *   <li><b>占比低于最低阈值</b>：只拿参战奖（参战奖是挑战时当场发的），结算不补发；</li>
 *   <li><b>幂等</b>：同一赛季结算过一次不再发。</li>
 * </ol>
 *
 * <p><b>档位与名次故意错开</b>（这是断言能证明「互斥」的关键）：
 * 表里 {@code hp=120000000}、阈值 {@code [5000,2000,1000,500,100]}，
 * 于是 5% 伤害 = 600 万 = <b>第 4 档</b>，而同样的 5% 伤害按名次只排到<b>第 3 名</b>。
 * 名次口径发 {@code rankDropIds[2]}(9503)，分档口径发 {@code rankDropIds[3]}(9504)——
 * 两份奖励的数额不同，才能断言「发的到底是哪一份、且只有一份」。
 *
 * <p><b>时间</b>：结算查的是「上一周期」的明细，所以时钟要拨到本周的开放日（周三），
 * 断言里的周期标签跟着 {@link WorldBossClock#weekPeriodOf} 走，
 * 不依赖机器当前的墙上时间。改的是注入的时钟，不改系统时间，也不 sleep。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class WorldBossDamageTierIntegrationTest {

    /** 运营时区（与 Wave1Time 一致）。 */
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    /** 内容线权威表里 Boss 1 的 id（world-boss.json id=1）。 */
    private static final int BOSS_ID = 1;

    /** 名次奖 drop（world-boss.json rankDropIds = 9501~9505）。 */
    private static final int RANK_DROP_1 = 9501;
    private static final int RANK_DROP_2 = 9502;
    private static final int RANK_DROP_3 = 9503;
    private static final int RANK_DROP_4 = 9504;

    /** 参战奖 drop（world-boss.json participateDropId）。 */
    private static final int PARTICIPATE_DROP = 9506;

    /**
     * 伤害档位对应的血条占比（{@code damageTierThresholds = [5000,2000,1000,500,100]}）。
     *
     * <p>刻意选成「档位 ≠ 名次」：5% 的伤害在分档口径下是第 4 档，
     * 在名次口径下只排到第 3 名，两份奖励的数额不同，断言才分得清。
     */
    private static final long DMG_TIER_1 = 60000000L;   // 50%  → 第 1 档
    private static final long DMG_TIER_2 = 25000000L;   // 20.8% → 第 2 档
    private static final long DMG_TIER_4 = 6000000L;    // 5%   → 第 4 档（名次是第 3）
    private static final long DMG_BELOW_ALL = 600000L;  // 0.5% → 低于最低阈值（1%）

    /** 测试服 id：每个用例一个，互不干扰（共享血条按服各一条）。 */
    private static final int SRV_RANK = 9301;
    private static final int SRV_TIER = 9302;
    private static final int SRV_PARTICIPATE = 9303;
    private static final int SRV_IDEMPOTENT = 9304;
    private static final int SRV_SWITCH = 9305;
    private static final int SRV_NO_THRESHOLD = 9306;

    private static final AtomicLong SEQ = new AtomicLong();

    /** 可拨动的时钟：结算查的是「上一周期」，周期标签跟着时钟走。 */
    @TestConfiguration
    static class ClockConfig {

        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock(Instant.now());
        }
    }

    /** 可拨动的时钟（与项目里挂机 / 体力恢复走同一个 {@link Clock} 的做法一致）。 */
    static final class MutableClock extends Clock {

        private Instant now;

        MutableClock(Instant start) {
            this.now = start;
        }

        void setTo(Instant instant) {
            this.now = instant;
        }

        @Override
        public ZoneId getZone() {
            return ZONE;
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

    @Autowired
    private MutableClock clock;
    @Autowired
    private WorldBossRankSettler settler;
    @Autowired
    private WorldBossSettleMode settleMode;
    @Autowired
    private WorldBossService worldBoss;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private FormationService formation;
    @Autowired
    private SharedConfig sharedConfig;
    @Autowired
    private Wave1Config wave1Config;
    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    void resetClockToOpenDay() {
        clock.setTo(openDay().atTime(12, 0).atZone(ZONE).toInstant());
    }

    /** 用例结束后把口径拨回配置值，别影响同一 JVM 里的其它用例。 */
    @AfterEach
    void restoreSettleMode() {
        settleMode.reset();
    }

    // ------------------------------------------------------------ 默认口径

    @Test
    @DisplayName("默认口径（开关关）：仍按全服累计伤害排名发 rankDropIds[rank-1]，与既有行为逐条相同")
    void defaultModeIsRank() {
        prepare(SRV_RANK);
        long p1 = newInitializedPlayer(SRV_RANK);
        long p2 = newInitializedPlayer(SRV_RANK);
        long p3 = newInitializedPlayer(SRV_RANK);
        insertBattle(p1, SRV_RANK, previousPeriod(), DMG_TIER_1);
        insertBattle(p2, SRV_RANK, previousPeriod(), DMG_TIER_2);
        insertBattle(p3, SRV_RANK, previousPeriod(), DMG_TIER_4);

        long c1 = coinOf(p1);
        long c2 = coinOf(p2);
        long c3 = coinOf(p3);

        WorldBossRankSettler.SettleResult r = settle(SRV_RANK);
        assertEquals(3, r.grantedPlayers(), "三个打了的人都该拿到名次奖");

        assertEquals(c1 + amount("coin", RANK_DROP_1), coinOf(p1), "第 1 名拿 rankDropIds[0]");
        assertEquals(c2 + amount("coin", RANK_DROP_2), coinOf(p2), "第 2 名拿 rankDropIds[1]");
        assertEquals(c3 + amount("coin", RANK_DROP_3), coinOf(p3), "第 3 名拿 rankDropIds[2]");

        // 结算来源是名次口径
        assertEquals(2, settleRows(p3, WorldBossRankSettler.REASON_WORLD_BOSS_RANK),
                "名次口径发了 2 行流水（coin + silver 各一行）");
        assertEquals(1, settleRewardCount(p3), "只发了一份奖励");
        assertEquals(0, settleRows(p3, WorldBossRankSettler.REASON_WORLD_BOSS_DAMAGE_TIER), "分档口径不该有流水");
    }

    // ------------------------------------------------------------ 分档口径

    @Test
    @DisplayName("开关打开：按累计伤害占 boss.hp 的万分比分档，且与名次口径互斥（只发一份）")
    void damageTierModeGrantsByDamageRatio() {
        prepare(SRV_TIER);
        long p1 = newInitializedPlayer(SRV_TIER);
        long p2 = newInitializedPlayer(SRV_TIER);
        long p3 = newInitializedPlayer(SRV_TIER);
        long p4 = newInitializedPlayer(SRV_TIER);
        insertBattle(p1, SRV_TIER, previousPeriod(), DMG_TIER_1);
        insertBattle(p2, SRV_TIER, previousPeriod(), DMG_TIER_2);
        insertBattle(p3, SRV_TIER, previousPeriod(), DMG_TIER_4);
        insertBattle(p4, SRV_TIER, previousPeriod(), DMG_BELOW_ALL);

        long c1 = coinOf(p1);
        long c2 = coinOf(p2);
        long c3 = coinOf(p3);
        long c4 = coinOf(p4);

        settleMode.use(WorldBossSettleMode.Mode.DAMAGE_TIER);
        WorldBossRankSettler.SettleResult r = settle(SRV_TIER);
        assertEquals(3, r.grantedPlayers(), "只有前三个人达到最低阈值");

        assertEquals(c1 + amount("coin", RANK_DROP_1), coinOf(p1), "50% → 第 1 档");
        assertEquals(c2 + amount("coin", RANK_DROP_2), coinOf(p2), "20.8% → 第 2 档");
        // 关键断言：5% 的伤害在分档口径下是第 4 档（9504），
        // 而不是名次口径的第 3 名（9503）——发的是哪一份一目了然。
        assertEquals(c3 + amount("coin", RANK_DROP_4), coinOf(p3),
                "5% → 第 4 档（名次口径下它只排第 3 名，发的必须是 9504 而不是 9503）");
        assertEquals(c4, coinOf(p4), "0.5% 低于最低阈值 → 结算不发任何东西");

        // 互斥：只有一份奖励（一个 drop 两个资源 = 2 行流水；两份奖励会是 4 行 / 2 个 rid）
        assertEquals(2, settleRows(p3, WorldBossRankSettler.REASON_WORLD_BOSS_DAMAGE_TIER),
                "分档口径发一份奖励（coin + silver 两行流水）");
        assertEquals(1, settleRewardCount(p3), "只发了一份奖励（rid 只有一个）");
        assertEquals(0, settleRows(p3, WorldBossRankSettler.REASON_WORLD_BOSS_RANK),
                "名次口径的奖励不能同时发出去（不可叠加）");
    }

    @Test
    @DisplayName("口径中途切换不双发：名次口径发过之后切到分档口径，不会再发一份")
    void switchingModeMidSeasonDoesNotDoubleGrant() {
        prepare(SRV_SWITCH);
        long p = newInitializedPlayer(SRV_SWITCH);
        // 5% 伤害：名次口径第 1 名（9501），分档口径第 4 档（9504）——两份奖励数额不同
        insertBattle(p, SRV_SWITCH, previousPeriod(), DMG_TIER_4);
        long coinBefore = coinOf(p);

        assertEquals(1, settle(SRV_SWITCH).grantedPlayers(), "名次口径先结一次");
        long coinAfterRank = coinOf(p);
        assertEquals(coinBefore + amount("coin", RANK_DROP_1), coinAfterRank, "第 1 名拿 9501");

        settleMode.use(WorldBossSettleMode.Mode.DAMAGE_TIER);
        assertEquals(0, settle(SRV_SWITCH).grantedPlayers(), "本周期已经发过，不能再发");
        assertEquals(coinAfterRank, coinOf(p),
                "两种口径共用同一个幂等凭据：不能双发（也不能补发分档奖 9504）");
        assertEquals(1, settleRewardCount(p), "整个周期只发过一份奖励");
    }

    @Test
    @DisplayName("表里没配 damageTierThresholds 的 Boss：即便开关打开也一律走名次口径（可选字段，不报错）")
    void bossWithoutThresholdsFallsBackToRank() {
        prepare(SRV_NO_THRESHOLD);
        long p = newInitializedPlayer(SRV_NO_THRESHOLD);
        insertBattle(p, SRV_NO_THRESHOLD, previousPeriod(), DMG_TIER_1);
        long coinBefore = coinOf(p);

        settleMode.use(WorldBossSettleMode.Mode.DAMAGE_TIER);
        WorldBossRankSettler.SettleResult r = settler.settle(SRV_NO_THRESHOLD, defWithoutThresholds());
        assertEquals(1, r.grantedPlayers(), "没配阈值就走名次口径，照样发奖");
        assertEquals(coinBefore + amount("coin", RANK_DROP_1), coinOf(p), "第 1 名拿 rankDropIds[0]");
    }

    // ------------------------------------------------------------ 参与奖边界

    @Test
    @DisplayName("占比低于最低阈值：只拿参战奖（挑战时当场发），结算不补发名次/分档奖")
    void belowLowestThresholdOnlyGetsParticipationReward() {
        prepare(SRV_PARTICIPATE);
        long p = newInitializedPlayer(SRV_PARTICIPATE);
        saveMainFormation(p);

        settleMode.use(WorldBossSettleMode.Mode.DAMAGE_TIER);

        // 真实挑战一次：参战奖不论胜负当场发
        long coinBefore = coinOf(p);
        worldBoss.challenge(p, newRid(), BOSS_ID);
        long coinAfterChallenge = coinOf(p);
        assertEquals(coinBefore + amount("coin", PARTICIPATE_DROP), coinAfterChallenge, "参战奖当场到账");

        // 上一周期里这个玩家只打出 0.5% 的血条（低于最低阈值 1%）
        insertBattle(p, SRV_PARTICIPATE, previousPeriod(), DMG_BELOW_ALL);

        WorldBossRankSettler.SettleResult r = settle(SRV_PARTICIPATE);
        assertEquals(0, r.grantedPlayers(), "低于最低阈值 → 结算不发");
        assertEquals(coinAfterChallenge, coinOf(p), "只拿参战奖，结算不许再补一份");
    }

    // ------------------------------------------------------------ 幂等

    @Test
    @DisplayName("幂等：同一赛季第二次结算不再发")
    void settlementIsIdempotent() {
        prepare(SRV_IDEMPOTENT);
        long p = newInitializedPlayer(SRV_IDEMPOTENT);
        insertBattle(p, SRV_IDEMPOTENT, previousPeriod(), DMG_TIER_1);
        long coinBefore = coinOf(p);

        WorldBossRankSettler.SettleResult first = settle(SRV_IDEMPOTENT);
        assertEquals(1, first.grantedPlayers(), "第一次结算发出去了");
        long coinAfterFirst = coinOf(p);
        assertEquals(coinBefore + amount("coin", RANK_DROP_1), coinAfterFirst);

        WorldBossRankSettler.SettleResult second = settle(SRV_IDEMPOTENT);
        assertEquals(0, second.grantedPlayers(), "同一赛季第二次结算不该再发");
        assertEquals(coinAfterFirst, coinOf(p), "余额不该变");
    }

    // ------------------------------------------------------------ 辅助

    /** 用权威表配置结算某个区服（结算器自己保证幂等）。 */
    private WorldBossRankSettler.SettleResult settle(int serverId) {
        return settler.settle(serverId, wave1Config.read("world-boss", WorldBossDef.class));
    }

    /** 造一个「没配 damageTierThresholds」的 Boss 配置（其它字段与权威表一致）。 */
    private WorldBossDef defWithoutThresholds() {
        WorldBossDef def = wave1Config.read("world-boss", WorldBossDef.class);
        List<WorldBossDef.Boss> rows = new ArrayList<>();
        for (WorldBossDef.Boss b : def.rows()) {
            if (b.id() == BOSS_ID) {
                rows.add(new WorldBossDef.Boss(b.id(), b.nameTerm(), b.descTerm(), b.roleId(), b.level(),
                        b.hp(), b.atk(), b.def(), b.weeklyAttempts(), b.openDays(), b.modeId(),
                        b.maxRounds(), b.bossPhases(), b.rankDropIds(), List.of(), b.participateDropId()));
            } else {
                rows.add(b);
            }
        }
        return new WorldBossDef(rows);
    }

    /** 准备好测试服：清掉本服本周期 / 上一周期的明细与血条，让用例从干净状态开始。 */
    private void prepare(int serverId) {
        ensureServer(serverId);
        jdbc.update("DELETE FROM world_boss_battle WHERE server_id = ? AND period = ?",
                serverId, previousPeriod());
        jdbc.update("DELETE FROM world_boss_battle WHERE server_id = ? AND period = ?",
                serverId, currentPeriod());
        jdbc.update("DELETE FROM world_boss_hp WHERE boss_id = ? AND server_id = ? AND period = ?",
                BOSS_ID, serverId, currentPeriod());
    }

    /** 走完登录 + 初始化的新玩家（落在指定测试服上）。 */
    private long newInitializedPlayer(int serverId) {
        ensureServer(serverId);
        String phone = "19" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Map<String, Object> r = auth.login(phone, serverId, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    /** 测试服：不存在就建一条（seq 拉大，别被别的测试当成首选服）。 */
    private void ensureServer(int serverId) {
        jdbc.update("INSERT IGNORE INTO server (id, name, status, recommend, open_at, seq) "
                        + "VALUES (?, ?, 0, 0, NOW(), ?)",
                serverId, "世界Boss分档测试服", 9000 + serverId);
    }

    /** 存一套合法阵容：君主 + 初始那张卡（挑战需要阵容）。 */
    private void saveMainFormation(long playerId) {
        List<Long> uids = jdbc.queryForList(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid",
                Long.class, playerId);
        assertEquals(1, uids.size(), "初始化后应只有 1 张卡");
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, uids.get(0));
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", 40, playerId);
    }

    /** 插一行上一周期的挑战明细（构造排名 / 占比用）。 */
    private void insertBattle(long playerId, int serverId, String period, long damage) {
        jdbc.update("INSERT INTO world_boss_battle (battle_id, player_id, server_id, boss_id, "
                        + "period, damage, result) VALUES (?, ?, ?, ?, ?, ?, ?)",
                "TIER-" + UUID.randomUUID(), playerId, serverId, BOSS_ID, period, damage, "LOSE");
    }

    /** 某个玩家在某来源下的结算流水行数（一个 drop 两个资源 = 2 行）。 */
    private int settleRows(long playerId, String reason) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND reason = ? AND rid LIKE 'worldboss-rank:%'",
                Integer.class, playerId, reason);
        return n == null ? 0 : n;
    }

    /**
     * 某个玩家这一周期拿到过几<b>份</b>结算奖励（按 rid 去重）。
     *
     * <p>一个 rid = 一份奖励（一个 drop、两个资源、两条流水）。
     * 「只发一份」看的就是这个数：两份奖励会是 2 个 rid、4 条流水。
     */
    private int settleRewardCount(long playerId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(DISTINCT rid) FROM asset_log WHERE player_id = ? AND rid LIKE 'worldboss-rank:%'",
                Integer.class, playerId);
        return n == null ? 0 : n;
    }

    /** 某个 drop 里某个资源的数量。 */
    private long amount(String key, int dropId) {
        long sum = 0;
        for (DropDef.Item it : sharedConfig.dropItems(dropId)) {
            if (key.equals(it.key())) {
                sum += it.count();
            }
        }
        return sum;
    }

    /** 钱包里的元宝。 */
    private long coinOf(long playerId) {
        Long v = jdbc.queryForObject("SELECT coin FROM wallet WHERE player_id = ?", Long.class, playerId);
        return v == null ? 0L : v;
    }

    private static String newRid() {
        return UUID.randomUUID().toString();
    }

    /** 当前周期（ISO 周），跟着可拨动的时钟走。 */
    private String currentPeriod() {
        return WorldBossClock.weekPeriodOf(mondayOfCurrentIsoWeek().plusDays(2));
    }

    /** 上一周期（结算用）。 */
    private String previousPeriod() {
        return WorldBossClock.weekPeriodOf(mondayOfCurrentIsoWeek().minusWeeks(1));
    }

    /** 真实「今天」所在 ISO 周的周一。 */
    private LocalDate mondayOfCurrentIsoWeek() {
        LocalDate real = LocalDate.now(ZONE);
        return real.minusDays(real.getDayOfWeek().getValue() - 1L);
    }

    /** 开放日：本周周三（openDays = 1/3/5）。 */
    private LocalDate openDay() {
        return mondayOfCurrentIsoWeek().plusDays(2);
    }

}
