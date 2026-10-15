package com.game.biz;

import com.game.common.BizException;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 挂机 / 快速挂机 / 体力恢复 / 扫荡（连真库、真实配置）。
 *
 * <p>时间相关的规则不靠真等：把 {@code player_timer} 里的"上次结算时间"往前拨，等价于过了那么久。
 * 数值断言直接引用配置（第 1 关挂机 600 银两/时、5 元宝/时，扫荡掉落 drop 1002 = 300 银两）。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class IdleIntegrationTest {

    @Autowired
    private IdleService idle;
    @Autowired
    private BattleService battle;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private SettleService settle;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    @Test
    @DisplayName("体力恢复：每 6 分钟 +1，走 settle 留流水；恢复到上限为止")
    void staminaRegen() {
        long p = newPlayer();
        idle.info(p);
        jdbc.update("UPDATE wallet SET stamina = 100 WHERE player_id = ?", p);
        shift(p, "stamina_regen_at", 60);

        assertEquals(110L, idle.regenStamina(p).get("stamina"), "60 分钟 / 6 = 10 点");
        assertEquals(1, (int) jdbc.queryForObject("SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND reason = ?",
                Integer.class, p, SettleService.REASON_STAMINA_REGEN), "体力恢复必须留流水");

        jdbc.update("UPDATE wallet SET stamina = 235 WHERE player_id = ?", p);
        shift(p, "stamina_regen_at", 600);
        assertEquals(240L, idle.regenStamina(p).get("stamina"), "恢复不能超过 player.max_stamina");
    }

    @Test
    @DisplayName("离线收益：按时长 × 每小时产出发放，封顶 12 小时；一关没过不能挂机")
    void offlineIdle() {
        long p = newPlayer();
        idle.info(p);
        assertThrows(BizException.class, () -> idle.claim(p, rid()), "没通关不该有挂机收益");

        clear(p, 101);
        shift(p, "idle_claim_at", 120);
        long silver = settle.walletOf(p).get("silver");
        idle.claim(p, rid());
        assertEquals(silver + 1200, (long) settle.walletOf(p).get("silver"), "2 小时 × 600 银两");

        shift(p, "idle_claim_at", 30 * 60);
        silver = settle.walletOf(p).get("silver");
        Map<String, Object> r = idle.claim(p, rid());
        assertEquals(12 * 3600L, r.get("seconds"), "离线 30 小时只算 12 小时");
        assertEquals(silver + 12 * 600, (long) settle.walletOf(p).get("silver"));
    }

    @Test
    @DisplayName("快速挂机：每日 3 次免费，之后每次 100 元宝、最多 5 次；换日重置")
    void quickIdle() {
        long p = newPlayer();
        clear(p, 101);
        assertThrows(BizException.class, () -> idle.quick(p, rid()), "快速挂机通关第一道墙后才开放");
        clear(p, 203); // 挂机产出按最远通关关卡：203 = 每小时 10 元宝，4 小时 40
        long coin = settle.walletOf(p).get("coin");
        for (int i = 0; i < 3; i++) {
            assertEquals(true, idle.quick(p, rid()).get("free"));
        }
        long afterFree = settle.walletOf(p).get("coin");
        assertEquals(coin + 3 * 40, afterFree, "免费 3 次只拿收益（4 小时 × 10 元宝），不扣元宝");
        for (int i = 0; i < 5; i++) {
            assertEquals(false, idle.quick(p, rid()).get("free"));
        }
        assertEquals(afterFree + 5 * (40 - 100), (long) settle.walletOf(p).get("coin"));
        assertThrows(BizException.class, () -> idle.quick(p, rid()), "超过每日上限必须拒绝");

        jdbc.update("UPDATE player_timer SET quick_date = DATE_SUB(quick_date, INTERVAL 1 DAY) WHERE player_id = ?", p);
        assertEquals(true, idle.quick(p, rid()).get("free"), "换日后免费次数重置");
    }

    @Test
    @DisplayName("扫荡：未通关拒绝；通关后扣体力 × 次数、发常规掉落 × 次数，不计入通关次数")
    void sweep() {
        long p = newPlayer();
        clear(p, 101);
        assertThrows(BizException.class, () -> battle.sweep(p, 101, 1, rid()), "扫荡通关第 4 关才开放");
        clear(p, 201);
        assertThrows(BizException.class, () -> battle.sweep(p, 102, 1, rid()), "没通关的关不能扫");
        long stamina = settle.walletOf(p).get("stamina");
        long silver = settle.walletOf(p).get("silver");

        Map<String, Object> r = battle.sweep(p, 101, 3, rid());

        assertEquals(stamina - 18, (long) settle.walletOf(p).get("stamina"), "3 次 × 6 体力");
        assertEquals(silver + 900, (long) settle.walletOf(p).get("silver"), "3 次 × 300 银两");
        assertEquals(1, (int) jdbc.queryForObject(
                "SELECT clear_count FROM player_stage WHERE player_id = ? AND stage_id = 101", Integer.class, p));
        assertEquals(3, r.get("times"));

        jdbc.update("UPDATE wallet SET stamina = 5 WHERE player_id = ?", p);
        jdbc.update("UPDATE player_timer SET stamina_regen_at = ? WHERE player_id = ?",
                Timestamp.valueOf(LocalDateTime.now()), p);
        assertThrows(BizException.class, () -> battle.sweep(p, 101, 1, rid()), "体力不够不能扫");
        assertThrows(BizException.class, () -> battle.sweep(p, 101, 11, rid()), "超过 sweep.max_times");
    }

    // ------------------------------------------------------------ 辅助

    /** 把某个时间点往前拨 minutes 分钟，等价于"过去了这么久"。 */
    private void shift(long p, String column, long minutes) {
        jdbc.update("UPDATE player_timer SET " + column + " = ? WHERE player_id = ?",
                Timestamp.valueOf(LocalDateTime.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS).minusMinutes(minutes)), p);
    }

    private void clear(long p, int stageId) {
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                + "SELECT id, server_id, ?, 1 FROM player WHERE id = ?", stageId, p);
    }

    private long newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer server = jdbc.queryForObject("SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        long playerId = ((Number) auth.login(phone, server, false).get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    private static String rid() {
        return "t-idle-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
