package com.game.biz;

import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * token 走请求头的集成测试（缺陷③：token 走 URL）。
 *
 * <p>token 放在 URL query 里会进浏览器历史、网关访问日志、反向代理日志、
 * 以及任何一份「把 URL 贴出来问客服」的问题描述。拿到 token 就等于拿到账号。
 * 所以它必须走 {@code X-Auth-Token} 请求头。
 *
 * <p>这组是<b>负向</b>为主：URL 里带 token 必须被拒——
 * 只要它还能通过，这个缺陷就还在。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
@AutoConfigureMockMvc
class TokenHeaderIntegrationTest {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    @DisplayName("token 走 X-Auth-Token 请求头可以正常调通")
    void headerTokenWorks() throws Exception {
        String token = newToken();

        mvc.perform(get("/api/player/profile").header("X-Auth-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0));
    }

    @Test
    @DisplayName("token 放在 URL query 里必须被拒（token 不进 URL）")
    void urlTokenIsRejected() throws Exception {
        String token = newToken();

        mvc.perform(get("/api/player/profile").param("token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(40100));
    }

    @Test
    @DisplayName("不带 token 必须被拒")
    void missingTokenIsRejected() throws Exception {
        mvc.perform(get("/api/player/profile"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(40100));
    }

    // ------------------------------------------------------------ 辅助

    private String newToken() {
        Map<String, Object> r = auth.login(null, seedServer(), true);
        return (String) r.get("token");
    }

    private long seedServer() {
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        if (one == null) {
            throw new IllegalStateException("V1__init.sql 应已插入首个区服");
        }
        return one;
    }
}
