package com.game.biz;

import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 游客账号按**设备号**去重（上线风险清单 #5）。
 *
 * <p>以前游客登录每次都新建账号（随机虚拟手机号），于是「冷启一次 = 一个新号」：
 * 新手福利被反复刷、排行榜被垃圾号刷屏。
 *
 * <p>本类钉住口径：
 * <ol>
 *   <li>同一设备号 → 复用同一个游客账号；</li>
 *   <li>不同设备号 → 不同账号；</li>
 *   <li>没有设备号（老客户端）→ 保持旧行为，每次一个新号；</li>
 *   <li>设备号**不用于手机号账号**（否则拿到别人设备号就能顶号）；</li>
 *   <li>并发冷启 → 靠唯一索引兜底，只落一个账号；</li>
 *   <li>换机 = 换设备号 → 不继承账号。</li>
 * </ol>
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class GuestDeviceDedupIntegrationTest {

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    /**
     * 设备号前缀：每次 JVM 运行都带一个唯一后缀。
     *
     * <p>为什么不能只用自增序号：序号在每次 JVM 启动时都从同一个值开始，
     * 同一个库里跑第二遍时就会复用上一遍的设备号 → 游客账号被复用 →
     * 当日在线时长累加到上限 → 用例被 PlaytimeGuard 拒掉（假红）。
     * 回归要能反复跑，设备号就必须每次运行都换。
     */
    private static final String RUN = Long.toString(System.nanoTime(), 36);
    private static final AtomicLong SEQ = new AtomicLong(9000);

    @Test
    @DisplayName("同一设备号两次游客登录 → 复用同一个账号")
    void sameDeviceReusesAccount() {
        String device = "dev-" + RUN + "-" + SEQ.incrementAndGet();
        Map<String, Object> first = auth.login(null, 1L, true, device);
        Map<String, Object> second = auth.login(null, 1L, true, device);

        assertEquals(first.get("accountId"), second.get("accountId"),
                "同一设备的游客登录必须复用账号");
        assertEquals(first.get("playerId"), second.get("playerId"),
                "同账号同服 → 同一个玩家");
        assertEquals(1, countAccounts(device), "库里只能有一个该设备的游客账号");
    }

    @Test
    @DisplayName("不同设备号 → 不同账号")
    void differentDevicesMakeDifferentAccounts() {
        Map<String, Object> a = auth.login(null, 1L, true, "dev-" + RUN + "-" + SEQ.incrementAndGet());
        Map<String, Object> b = auth.login(null, 1L, true, "dev-" + RUN + "-" + SEQ.incrementAndGet());

        assertNotEquals(a.get("accountId"), b.get("accountId"), "不同设备必须是不同账号");
    }

    @Test
    @DisplayName("没有设备号的老客户端 → 保持旧行为（每次一个新号）")
    void withoutDeviceIdKeepsOldBehaviour() {
        Map<String, Object> first = auth.login(null, 1L, true, null);
        Map<String, Object> second = auth.login(null, 1L, true, null);

        assertNotEquals(first.get("accountId"), second.get("accountId"),
                "没有设备号就没有去重依据，仍是每次一个新号");
    }

    @Test
    @DisplayName("设备号不用于手机号账号：手机号登录照旧按号码归一")
    void deviceIdDoesNotMergePhoneAccounts() {
        String phone = "139" + String.format("%08d", Math.floorMod(
                System.nanoTime() + SEQ.incrementAndGet(), 100_000_000L));
        String device = "dev-" + RUN + "-" + SEQ.incrementAndGet();

        Map<String, Object> first = auth.login(phone, 1L, false, device);
        Map<String, Object> second = auth.login(phone, 1L, false, device);

        assertEquals(first.get("accountId"), second.get("accountId"),
                "手机号登录按号码归一，与设备号无关");
        assertEquals(0, countAccounts(device),
                "手机号账号不写设备号——否则拿到别人设备号就能顶号");
    }

    @Test
    @DisplayName("同一设备并发冷启 → 只落一个账号（唯一索引兜底）")
    void concurrentColdStartCreatesOneAccount() throws Exception {
        String device = "dev-race-" + RUN + "-" + SEQ.incrementAndGet();
        int threads = 6;
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            List<Future<Map<String, Object>>> futures = new java.util.ArrayList<>();
            for (int i = 0; i < threads; i++) {
                futures.add(pool.submit((Callable<Map<String, Object>>) () -> {
                    start.await(5, TimeUnit.SECONDS);
                    return auth.login(null, 1L, true, device);
                }));
            }
            start.countDown();
            java.util.Set<Object> accountIds = new java.util.HashSet<>();
            for (Future<Map<String, Object>> f : futures) {
                accountIds.add(f.get(20, TimeUnit.SECONDS).get("accountId"));
            }
            assertEquals(1, accountIds.size(),
                    "并发冷启必须收敛到同一个账号，实际 " + accountIds);
            assertEquals(1, countAccounts(device), "库里只能有一个该设备的游客账号");
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("换机 = 换设备号 → 不继承账号")
    void newDeviceDoesNotInheritAccount() {
        String deviceA = "dev-" + RUN + "-" + SEQ.incrementAndGet();
        Map<String, Object> onDeviceA = auth.login(null, 1L, true, deviceA);
        Map<String, Object> onDeviceB = auth.login(null, 1L, true, "dev-" + RUN + "-" + SEQ.incrementAndGet());

        assertNotEquals(onDeviceA.get("accountId"), onDeviceB.get("accountId"),
                "设备号是安装级的，换机不继承游客账号");
    }

    /** 该设备号下的游客账号行数。 */
    private int countAccounts(String deviceId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM account WHERE provider = 'GUEST' AND device_id = ?",
                Integer.class, deviceId);
        return n == null ? 0 : n;
    }
}