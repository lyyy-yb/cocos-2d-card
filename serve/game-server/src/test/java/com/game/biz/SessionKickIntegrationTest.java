package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 顶号（新登录踢旧，2026-10-14 拍板）集成测试。
 *
 * <p>顶号这类功能最怕"看起来能用"：旧令牌没真的失效，或者失效了但客户端
 * 分不清是过期还是被顶。所以这里既测行为，也测<b>可区分性</b>。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class SessionKickIntegrationTest {

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    @Test
    @DisplayName("新登录踢掉旧会话：旧令牌立刻失效")
    void newLoginKicksOldSession() {
        String phone = newPhone();
        long serverId = seedServer();

        String oldToken = (String) auth.login(phone, serverId, false).get("token");
        assertTrue(auth.authenticate(oldToken).isPresent(), "第一次登录的令牌应当可用");

        String newToken = (String) auth.login(phone, serverId, false).get("token");

        BizException e = assertThrows(BizException.class, () -> auth.authenticate(oldToken),
                "新登录后旧令牌必须失效——不失效就等于两个设备同时操作同一个号");
        assertEquals(ErrorCode.SESSION_KICKED, e.code(),
                "旧令牌应报「被顶号」而不是笼统的会话失效，客户端要靠这个区分处理方式");
        assertTrue(auth.authenticate(newToken).isPresent(), "新令牌应当可用");
    }

    @Test
    @DisplayName("连登三次，只有最后一个令牌有效")
    void onlyLastTokenSurvives() {
        String phone = newPhone();
        long serverId = seedServer();

        String t1 = (String) auth.login(phone, serverId, false).get("token");
        String t2 = (String) auth.login(phone, serverId, false).get("token");
        String t3 = (String) auth.login(phone, serverId, false).get("token");

        assertThrows(BizException.class, () -> auth.authenticate(t1));
        assertThrows(BizException.class, () -> auth.authenticate(t2));
        assertTrue(auth.authenticate(t3).isPresent());
    }

    @Test
    @DisplayName("被顶号与过期是两回事：过期的会话报 40100，被顶的报 40101")
    void kickedAndExpiredAreDistinguishable() {
        String phone = newPhone();
        long serverId = seedServer();

        // 造一个"从未登录过"的随机令牌 = 查不到 = 40100 语义
        assertFalse(auth.authenticate("does-not-exist-token-0000000000000000000000").isPresent());

        // 被顶号的会话留在库里（不删），带 kicked_at
        String old = (String) auth.login(phone, serverId, false).get("token");
        auth.login(phone, serverId, false);
        Integer kicked = jdbc.queryForObject(
                "SELECT COUNT(*) FROM session WHERE token = ? AND kicked_at IS NOT NULL",
                Integer.class, old);
        assertEquals(1, kicked, "被顶的会话应保留行并标记 kicked_at，而不是被删掉——"
                + "删掉的话客户端只分不清是过期还是被顶，客诉也无从查起");

        BizException e = assertThrows(BizException.class, () -> auth.authenticate(old));
        assertEquals(ErrorCode.SESSION_KICKED, e.code());
        assertEquals(40101, e.code().code(), "错误码要稳定，客户端按码做分支");
    }

    @Test
    @DisplayName("登出对被顶号的会话照样成功（幂等清理不该报错）")
    void logoutWorksOnKickedSession() {
        String phone = newPhone();
        long serverId = seedServer();

        String old = (String) auth.login(phone, serverId, false).get("token");
        String cur = (String) auth.login(phone, serverId, false).get("token");
        assertThrows(BizException.class, () -> auth.authenticate(old));

        // 旧设备点"退出"不该弹错误——登出是幂等清理
        auth.logout(old);
        assertTrue(auth.authenticate(cur).isPresent(), "新会话不该被旧设备的登出影响");

        Integer rows = jdbc.queryForObject(
                "SELECT COUNT(*) FROM session WHERE token = ?", Integer.class, old);
        assertEquals(0, rows, "登出后被顶的会话行应被清掉");
    }

    @Test
    @DisplayName("登出后旧令牌是「查不到」（40100 语义），不是「被顶」")
    void logoutLeavesNoTrace() {
        String phone = newPhone();
        long serverId = seedServer();
        String token = (String) auth.login(phone, serverId, false).get("token");

        auth.logout(token);

        assertFalse(auth.authenticate(token).isPresent(),
                "正常登出后查不到会话即可；不该抛 SESSION_KICKED");
    }

    @Test
    @DisplayName("顶号不影响别的玩家")
    void kickIsScopedToPlayer() {
        long serverId = seedServer();
        String phoneA = newPhone();
        String phoneB = newPhone();

        String a1 = (String) auth.login(phoneA, serverId, false).get("token");
        String b1 = (String) auth.login(phoneB, serverId, false).get("token");
        String a2 = (String) auth.login(phoneA, serverId, false).get("token");

        assertThrows(BizException.class, () -> auth.authenticate(a1));
        assertTrue(auth.authenticate(a2).isPresent());
        assertTrue(auth.authenticate(b1).isPresent(),
                "顶号必须按玩家隔离：别人登录不能把不相干的账号踢下线");
    }

    // ------------------------------------------------------------ 辅助

    private static String newPhone() {
        return "13" + String.format("%09d",
                Math.floorMod(SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
    }

    private long seedServer() {
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        assertNotNull(one, "V1__init.sql 应已插入首个区服");
        return one;
    }
}