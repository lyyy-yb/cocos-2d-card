package com.game.biz;

import com.game.wave1.dungeon.DungeonService;
import com.game.wave1.exp.ExpCurve;
import com.game.wave1.exp.PlayerExpService;
import com.game.wave2.rank.RankService;
import com.game.wave2.rank.RankType;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link PlayerExpService} 集成测试（连真库、真配置 {@code shared-config/const.json}）。
 *
 * <p><b>断言打在「库里真的变了」上</b>：只断言接口返回值，证明不了
 * {@code player.level} 被推进了、经验被扣对了、等级榜上能查到人。
 *
 * <p><b>曲线锚点直接对着内容线给的数断言</b>（1→2 = 200、40→41 = 1415、1→40 累计 = 30582、
 * 1→100 累计 = 174841、99→100 = 3428），<b>不重算一遍当预言</b>——
 * 用实现算出来的值当期望值，这测试就只是在验证「代码等于代码」，配置改错了它一样绿。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class PlayerExpServiceIntegrationTest {

    @Autowired
    private PlayerExpService expService;

    @Autowired
    private ExpCurve curve;

    @Autowired
    private RankService ranks;

    @Autowired
    private DungeonService dungeon;

    @Autowired
    private FormationService formation;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    /** 经验副本 modeId（dungeon.json type=EXP）。 */
    private static final int MODE_EXP = 11;

    /** 经验副本第 1 档的经验（dungeon.json id=101 的 exp 列）。 */
    private static final long DUNGEON_101_EXP = 300L;

    /** 阵容卡等级：抬到 10 让第 1 档大概率打赢，断言打在流程上而不是数值曲线上。 */
    private static final int CARD_LEVEL = 10;

    // ------------------------------------------------------------ 曲线锚点

    @Test
    @DisplayName("曲线锚点：1→2 = 200、40→41 = 1415、1→40 累计 = 30582、1→100 累计 = 174841、99→100 = 3428")
    void curveAnchorsMatchContentContract() {
        assertEquals(200L, curve.expToNext(1), "1→2 所需经验");
        assertEquals(1415L, curve.expToNext(40), "40→41 所需经验");
        assertEquals(30582L, curve.totalExpTo(40), "1→40 累计经验");
        assertEquals(174841L, curve.totalExpTo(100), "1→100 累计经验");
        assertEquals(3428L, curve.expToNext(99), "99→100 所需经验（次档差）");
        assertEquals(0L, curve.totalExpTo(1), "1 级是起点，累计为 0");
        assertEquals(0L, curve.expToNext(100), "满级没有下一档");
        assertEquals(100, curve.maxLevel(), "玩家等级上限来自 const.player.max_level");
    }

    // ------------------------------------------------------------ 升级

    @Test
    @DisplayName("一次给够跨多级的经验：连升到 40 级、经验刚好扣完、等级与经验都落库")
    void grantEnoughForManyLevelsLevelsUp() {
        long playerId = newInitializedPlayer();

        PlayerExpService.GrantResult r = expService.grantExp(playerId, 30582L);

        assertEquals(40, r.levelAfter(), "1→40 累计 30582，正好升到 40 级");
        assertEquals(1, r.levelBefore());
        assertEquals(39, r.levelsGained(), "本次升了 39 级（1→40）");
        assertEquals(30582L, r.expGained(), "本次实际入账的经验就是发放量");
        assertEquals(0L, r.expRemaining(), "刚好用完，经验条不剩");
        assertEquals(40, dbLevel(playerId), "player.level 必须落库");
        assertEquals(0L, dbExp(playerId), "player.exp 必须落库");
    }

    @Test
    @DisplayName("差一点不够升级：经验保留、等级不变（不能顺手把经验吞了）")
    void grantNotEnoughKeepsExpAndLevel() {
        long playerId = newInitializedPlayer();

        PlayerExpService.GrantResult r = expService.grantExp(playerId, 199L);

        assertEquals(1, r.levelAfter(), "差 1 点经验不能升级");
        assertEquals(0, r.levelsGained());
        assertEquals(199L, r.expGained());
        assertEquals(199L, r.expRemaining(), "经验要留在经验条上");
        assertEquals(1, dbLevel(playerId), "等级不变");
        assertEquals(199L, dbExp(playerId), "经验保留");
    }

    @Test
    @DisplayName("攒到临门一脚再给一次：跨级升级、剩余经验正确")
    void grantAcrossLevelBoundaryKeepsRemainder() {
        long playerId = newInitializedPlayer();

        expService.grantExp(playerId, 199L);
        PlayerExpService.GrantResult r = expService.grantExp(playerId, 201L);

        assertEquals(2, r.levelAfter(), "199 + 201 跨过 200 这档，应升到 2 级");
        assertEquals(1, r.levelsGained());
        assertEquals(200L, r.expRemaining(), "扣掉 200 这档后应剩 200");
        assertEquals(2, dbLevel(playerId));
        assertEquals(200L, dbExp(playerId));
    }

    @Test
    @DisplayName("发 0 或负数经验：什么都不写（不写库、不写榜）")
    void nonPositiveExpIsIgnored() {
        long playerId = newInitializedPlayer();

        PlayerExpService.GrantResult r = expService.grantExp(playerId, 0L);
        assertEquals(0L, r.expGained());
        assertEquals(1, r.levelAfter());
        assertEquals(0L, dbExp(playerId));

        PlayerExpService.GrantResult neg = expService.grantExp(playerId, -100L);
        assertEquals(0L, neg.expGained());
        assertEquals(0L, dbExp(playerId));
        assertEquals(1, dbLevel(playerId));
    }

    // ------------------------------------------------------------ 满级

    @Test
    @DisplayName("满级（100 级）后再发经验：等级不变、经验不再增长，多余经验丢弃")
    void expAfterMaxLevelIsDiscarded() {
        long playerId = newInitializedPlayer();
        jdbc.update("UPDATE player SET level = 100, exp = 0 WHERE id = ?", playerId);

        PlayerExpService.GrantResult r = expService.grantExp(playerId, 999_999L);

        assertEquals(100, r.levelAfter(), "满级后等级不变");
        assertEquals(0, r.levelsGained());
        assertEquals(0L, r.expGained(), "满级不再吃经验：实际入账 0");
        assertEquals(999_999L, r.expDiscarded(), "多余的经验被丢弃，要能报出来");
        assertEquals(true, r.maxLevel());
        assertEquals(100, dbLevel(playerId), "库里的等级不变");
        assertEquals(0L, dbExp(playerId), "库里的经验不再增长");
    }

    @Test
    @DisplayName("一次给够升到满级：正好到 100 级、经验条清零；之后再发仍然不涨")
    void grantExactlyToMaxLevel() {
        long playerId = newInitializedPlayer();

        PlayerExpService.GrantResult r = expService.grantExp(playerId, 174_841L);

        assertEquals(100, r.levelAfter(), "1→100 累计 174841，正好满级");
        assertEquals(99, r.levelsGained());
        assertEquals(0L, r.expRemaining(), "满级后经验条清零");
        assertEquals(true, r.maxLevel());
        assertEquals(100, dbLevel(playerId));
        assertEquals(0L, dbExp(playerId));

        PlayerExpService.GrantResult after = expService.grantExp(playerId, 5000L);
        assertEquals(0L, after.expGained(), "满级后再发不入账");
        assertEquals(100, after.levelAfter());
        assertEquals(0L, dbExp(playerId), "满级后经验不再增长");
    }

    // ------------------------------------------------------------ 等级榜

    @Test
    @DisplayName("升级后等级榜能查到我的新名次与分数（分数 = player.level）")
    void levelBoardShowsUpgradedLevel() {
        long playerId = newInitializedPlayer();

        expService.grantExp(playerId, 30582L);
        assertEquals(40, dbLevel(playerId), "前置条件：玩家已经 40 级");

        Map<String, Object> board = ranks.list(RankType.LEVEL, serverIdOf(playerId), null, playerId);

        assertEquals(40L, ((Number) board.get("myScore")).longValue(), "等级榜的分数就是玩家等级");
        assertEquals(true, board.get("ranked"), "我在榜上");
        assertTrue(((Number) board.get("myRank")).longValue() >= 1L,
                "名次必须是个正数（实际 " + board.get("myRank") + "）");
    }

    // ------------------------------------------------------------ 副本口径

    @Test
    @DisplayName("副本打一次：响应里的 expGained 与 playerLevel 和库里的值一致")
    void dungeonResponseMatchesDatabase() {
        long playerId = readyDungeonPlayer();
        // 先把玩家等级推到 40（君主只有 10 级），这样响应的 playerLevel 就是玩家等级本身，
        // 不会被「max(player.level, 君主等级)」的过渡口径盖住。
        expService.grantExp(playerId, 30582L);
        assertEquals(40, dbLevel(playerId), "前置条件：玩家 40 级");

        long expBefore = dbExp(playerId);
        Map<String, Object> resp = dungeon.challenge(playerId, MODE_EXP, 1, rid());
        boolean won = "WIN".equals(resp.get("result"));

        long expGained = ((Number) resp.get("expGained")).longValue();
        assertEquals(won ? DUNGEON_101_EXP : 0L, expGained,
                "经验副本第 1 档的经验按表是 300（打赢才发）");
        assertEquals(dbExp(playerId) - expBefore, expGained, "响应里的 expGained 必须等于库里的经验增量");
        assertEquals(dbLevel(playerId), ((Number) resp.get("playerLevel")).intValue(),
                "响应里的 playerLevel 必须等于库里的玩家等级");

        if (won) {
            assertEquals(DUNGEON_101_EXP, dbExp(playerId), "打赢后经验入账");
            assertEquals(40, dbLevel(playerId), "300 点经验不够 40→41 这档（1415），等级不变");
        }
    }

    // ------------------------------------------------------------ 辅助

    /** 走完登录 + 初始化的新玩家。 */
    private long newInitializedPlayer() {
        long playerId = newPlayer();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    /** 能打副本的新号：合法阵容（君主 + 1 张卡），卡等级抬到大概率赢线。 */
    private long readyDungeonPlayer() {
        long playerId = newInitializedPlayer();
        long cardUid = jdbc.queryForObject(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid LIMIT 1",
                Long.class, playerId);
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", CARD_LEVEL, playerId);
        List<Object> slots = empty();
        slots.set(1, cardUid);
        slots.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        return playerId;
    }

    /**
     * 走完登录的新玩家。
     *
     * <p><b>登录要重试</b>：登录会往 {@code session} 表插一行并顶掉旧会话，
     * 本仓库有别的 worker 在同一台机、同一个 MySQL 上并行跑测试，
     * 两个 JVM 同时插 session 会撞 MySQL 死锁（{@code Deadlock found when trying to get lock}）。
     * 那是共享测试库的并发摩擦，不是本用例要验的东西——撞上了重试一次即可。
     */
    private long newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        ConcurrencyFailureException last = null;
        for (int attempt = 0; attempt < 5; attempt++) {
            try {
                Map<String, Object> r = auth.login(phone, one, false);
                return ((Number) r.get("playerId")).longValue();
            } catch (ConcurrencyFailureException e) {
                last = e;
                sleep(200L * (attempt + 1));
            }
        }
        throw last == null ? new IllegalStateException("登录失败") : last;
    }

    /** 睡一会儿（重试用；测试里不引入线程池）。 */
    private static void sleep(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private int dbLevel(long playerId) {
        Integer v = jdbc.queryForObject("SELECT level FROM player WHERE id = ?", Integer.class, playerId);
        return v == null ? 0 : v;
    }

    private long dbExp(long playerId) {
        Long v = jdbc.queryForObject("SELECT exp FROM player WHERE id = ?", Long.class, playerId);
        return v == null ? 0L : v;
    }

    private int serverIdOf(long playerId) {
        Integer v = jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?", Integer.class, playerId);
        return v == null ? 0 : v;
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        return slots;
    }

    private static String rid() {
        return "RID_EXP_" + System.nanoTime();
    }
}
