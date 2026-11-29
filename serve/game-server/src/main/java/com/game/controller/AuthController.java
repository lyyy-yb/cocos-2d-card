package com.game.controller;

import com.game.biz.AuthService;
import com.game.biz.ServerService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 登录相关接口（S0）。
 *
 * <p>{@code @Profile("!local")}：local profile 明确排除了数据源，
 * 这些接口没有 DB 可用，就不该被注册——注册了就会在启动时因为拿不到
 * {@code JdbcTemplate} 而整个应用起不来，把「骨架能独立启动」这条能力废掉。
 *
 * <p>用 profile 而不是 {@code @ConditionalOnBean(JdbcTemplate.class)}：
 * 后者依赖自动配置与组件扫描的先后顺序，组件扫描通常先于自动配置注册 Bean，
 * 条件很可能在 {@code JdbcTemplate} 存在之前就被求值，导致 db profile 下也被跳过。
 * 这个坑本项目已经踩过一次（见 {@code SqlVersionChecker}）。
 *
 * <p>服务器列表与登录都<b>不套统一外壳</b>：它们是客户端启动后的头两个请求，
 * 此时还没有会话可言，统一外壳里的 traceId 与 rid 反而让客户端多一层解析。
 * 从登录成功之后的所有接口才走外壳。
 */
@Profile("!local")
@RestController
@RequestMapping("/api")
public class AuthController {

    private final AuthService auth;
    private final ServerService servers;

    private final com.game.biz.IdleService idle;

    public AuthController(AuthService auth, ServerService servers, com.game.biz.IdleService idle) {
        this.auth = auth;
        this.servers = servers;
        this.idle = idle;
    }

    /** 服务器列表：登录页第一屏。 */
    @GetMapping("/server/list")
    public List<Map<String, Object>> serverList() {
        return servers.list();
    }

    /**
     * 登录。手机号与游客二选一。
     *
     * <p>手机号登录在 S0 <b>不校验验证码</b>：短信通道 S4 才接，
     * 现在直接凭手机号登录，接口与字段先定下来，S4 只换实现。
     */
    @PostMapping("/auth/login")
    public Map<String, Object> login(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> req = body == null ? Map.of() : body;
        boolean guest = Boolean.TRUE.equals(req.get("guest"));
        Object phoneObj = req.get("phone");
        Object serverObj = req.get("serverId");

        if (!guest && phoneObj == null) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "请提供 phone，或把 guest 设为 true 走游客登录");
        }
        long serverId = serverObj instanceof Number n ? n.longValue() : 1L;
        // 安装级设备号：游客登录带上它 → 同一设备复用同一个游客账号（手机号登录忽略它）
        Object deviceObj = req.get("deviceId");

        return auth.login(phoneObj == null ? null : String.valueOf(phoneObj), serverId, guest,
                deviceObj == null ? null : String.valueOf(deviceObj));
    }

    /**
     * 实名认证（S0 mock）。
     *
     * <p>参数走 JSON body 而不是 query string：三个参数里有 {@code birthYm} 这种
     * 带分隔符的值，拼 URL 时极易被 {@code &} 截断——实测就出现过参数错位、
     * 报出"格式不正确"这种指向错误位置的提示。
     *
     * <p>另：{@code @RequestParam} 依赖编译器 {@code -parameters} 才能取到参数名，
     * 本项目没开，所以每个 {@code @RequestParam} 都必须显式写 {@code name}。
     */
    @PostMapping("/auth/realname")
    public ApiResponse<Void> realname(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        // token 只走请求头：放 body 里等于「业务参数里夹着凭据」，
        // 客户端已经在 0a-2 之后统一改成请求头了，这里跟着对齐（0a-7）。
        String realnameId = requireString(body, "realnameId");
        String birthYm = requireString(body, "birthYm");

        AuthService.Session s = requireSession(token);
        auth.submitRealname(s.accountId(), realnameId, birthYm);
        return ApiResponse.ok("", null);
    }

    /** 玩家档案：登录后一次性下发。 */
    @GetMapping("/player/profile")
    public ApiResponse<Map<String, Object>> profile(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = requireSession(token);
        // 先结算体力恢复再出档案：否则大厅显示的体力永远停在上次操作时
        idle.regenStamina(s.playerId());
        return ApiResponse.ok("", auth.profile(s.accountId(), s.playerId()));
    }

    /** 登出。 */
    @PostMapping("/auth/logout")
    public ApiResponse<Void> logout(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        auth.logout(token);
        return ApiResponse.ok("", null);
    }

    private static String requireString(Map<String, Object> body, String key) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + key);
        }
        return String.valueOf(v);
    }

    private AuthService.Session requireSession(String token) {
        return auth.authenticate(token).orElseThrow(() -> new BizException(
                ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }
}
